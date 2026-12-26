// Working in the 3D view: selecting (also with a rectangle), moving and resizing boxes there, what the mouse buttons do, catching and
// the fit check, and the cutaway. Selecting parts of the model is in parts.mjs.
// The camera is worked out again here, so that every click and drag has an exact answer to compare with.
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, looks, shapesRead, shown, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, RIBBED } from './stepfixture.mjs';

const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol, r2 = v => Math.round(v * 100) / 100, say = b => b && `x ${r2(b.x)}, y ${r2(b.y)}, ${r2(b.w)}" × ${r2(b.d)}", ${r2(b.z0)} to ${r2(b.z1)}`;
const BOX = (id, x, y, w, d, z0, z1, more) => ({ id, x, y, w, d, z0, z1, ...more });
// The camera after Fit, as in view3d.js. b: what the plan covers (x0, x1, y0, y1) and how high it is (h).
export function camera([W, H], b, theta = Math.PI * 0.62, phi = 0.95) {
  const ext = Math.max(b.x1 - b.x0, b.y1 - b.y0, 48), t = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.h * 0.35], far = ext * 1.25 / Math.tan(Math.PI / 9) * 0.75 + b.h;
  const eye = [t[0] + far * Math.sin(phi) * Math.cos(theta), t[1] + far * Math.sin(phi) * Math.sin(theta), t[2] + far * Math.cos(phi)], f = [0, 1, 2].map(i => (t[i] - eye[i]) / far);
  const n = Math.hypot(f[0], f[1]), right = [-f[1] / n, f[0] / n, 0], up = [-f[2] * f[0] / n, -f[2] * f[1] / n, n], k = H / 2 / Math.tan(Math.PI / 9);
  return p => { const q = p.map((v, i) => v - eye[i]), dot = u => u[0] * q[0] + u[1] * q[1] + u[2] * q[2], z = dot(f); return [W / 2 + dot(right) * k / z, H / 2 - dot(up) * k / z]; };
}

export async function edit3d() {
  console.log('\nWorking in the 3D view');
  const dir = tempDir('fps-3d-'), van = path.join(dir, 'ribbed.stp'), base = path.join(dir, 'Base.fplan');
  fs.writeFileSync(van, makeStep(RIBBED));
  const { app, page, errors } = await launch();
  try {
    const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher'))), box = async id => (await plan()).boxes.find(b => b.id === id), click1 = s => page.evaluate(s => document.querySelector(s).click(), s), key = k => page.keyboard.press(k);
    const panel = () => page.evaluate(() => document.querySelector('#selPanel').textContent.replace(/\s+/g, ' ')), { take, changed } = looks(page);
    const field = (s, v) => page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [s, v]);
    const send = (list, o = {}) => page.evaluate(([list, o]) => { const cv = document.querySelector('#cv3'), r = cv.getBoundingClientRect(); for (const [type, x, y, id = 1] of list) cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: o.touch ? 'touch' : 'mouse', isPrimary: id === 1, button: o.button || 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + x, clientY: r.top + y, shiftKey: !!o.shift, ctrlKey: !!o.ctrl })); return cv.style.cursor; }, [list, o]);
    let size, px; const free = () => page.evaluate(() => { document.querySelector('#cv3').setPointerCapture = () => {}; });   // made-up fingers can't be captured
    const see = async b => { if (await page.evaluate(() => document.querySelector('#views .active').dataset.mode) !== '3d') { await click1('#views button[data-mode="3d"]'); await page.waitForFunction(() => { const c = document.querySelector('#cv3'); return c && c.style.display === 'block'; }, null, { timeout: 15000, polling: 50 }); } await click1('#fitBtn'); size = await page.evaluate(() => { const r = document.querySelector('#cv3').getBoundingClientRect(); return [r.width, r.height]; }); px = camera(size, b); };
    const click = (p, o) => { const q = px(p); return send([['pointermove', ...q], ['pointerdown', ...q], ['pointerup', ...q]], o); };
    const dragPx = (a, b, o) => send([['pointermove', ...a], ['pointerdown', ...a], ...[.25, .5, .75, 1].map(t => ['pointermove', a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]), ['pointerup', ...b]], o);
    const turnPx = (a, b) => dragPx(a, b, { button: 2 });   // the right button turns the view
    const drag = (a, b, o) => dragPx(px(a), px(b), o), at = (p, y = 0) => { const q = px(p); return [q[0], q[1] + y]; }, hover = p => { const q = px(p); return send([['pointermove', ...q]]); };
    // The same, once the view stands still: after a key like Ctrl it waits for the next frame, and a hidden window gets one a second.
    const rests = async (p, want) => { let c = await hover(p); for (let i = 0; i < 50 && c !== want; i++) { await sleep(100); c = await hover(p); } return c; };
    const has = (p, rgb, s = '#cv3over') => page.evaluate(([[x, y], rgb, s]) => { const c = document.querySelector(s), t = document.createElement('canvas'), k = c.width / c.getBoundingClientRect().width; t.width = c.width; t.height = c.height; const g = t.getContext('2d'); g.drawImage(c, 0, 0); const d = g.getImageData((x - 5) * k, (y - 5) * k, 11 * k, 11 * k).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && rgb.every((v, j) => Math.abs(d[i + j] - v) < 30)) return true; return false; }, [px(p), rgb, s]);
    let count = 0; const open = async (data, wait) => { const name = `T${++count}`, f = path.join(dir, name + '.fplan'); fs.writeFileSync(f, JSON.stringify({ format: 'floorplan-sketcher', v: 1, settings: {}, walls: [], openings: [], boxes: [], dims: [], labels: [], fills: [], ...data })); await stubDialogs(app, { open: f, ask: 'discard' }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(([t, w]) => document.title.startsWith(t + '.fplan —') && (!w || document.querySelector(w)), [name, wait], { timeout: 8000 }); await shapesRead(page); };
    const wall = (id, x0, y0, x1, y1) => ({ id, a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, t: 6 });
    const HOUSE = { walls: [wall('N', 0, 0, 240, 0), wall('E', 240, 0, 240, 180), wall('S', 240, 180, 0, 180), wall('W', 0, 180, 0, 0)], openings: [{ id: 'D', wallId: 'S', kind: 'door', pos: 40, width: 36, sill: 0, head: 80 }, { id: 'G', wallId: 'S', kind: 'window', pos: 140, width: 40, sill: 36, head: 72 }] };
    const ROOM = { x0: 0, x1: 240, y0: 0, y1: 180, h: 96 }, FREE = { settings: { snap: false } }, BLUE = [96, 165, 250], PINK = [244, 114, 182], GREEN = [74, 222, 128];

    // ---- selecting ----
    // Seen from the bottom edge of the plan, a little from the left, and from above
    await open({ ...HOUSE, ...FREE, boxes: [BOX('A', 100, 20, 30, 24, 0, 36), BOX('B', 180, 20, 30, 24, 0, 36)] }); await see(ROOM);
    await click([115, 32, 36]); check(/Side to side/.test(await panel()) && await page.evaluate(() => !!document.querySelector('#bZ1')), 'a click on a box selects it, and the panel shows its sizes');
    check(await has([115, 32, 36], BLUE) && await has([115, 44, 18], BLUE), 'the selected box has handles on the sides you can see');
    await click([300, 300, 0]); check(!(await page.evaluate(() => !!document.querySelector('#bZ1'))) && !(await has([115, 44, 18], BLUE)), 'a click on nothing deselects it');
    await click([20, 180, 60]); const w1 = await panel(); await click([220, 180, 60]); await click([80, 180, 60]); const w2 = await panel(); await click([182, 180, 40]); const w3 = await panel();
    check(/Thickness/i.test(w1) && /Window/i.test(w2) && /Door/i.test(w3), 'walls, windows and the opening of a door can be selected too', `${w1.slice(0, 24)} | ${w2.slice(0, 24)} | ${w3.slice(0, 24)}`);
    await click([115, 32, 36]); await click([195, 32, 36], { ctrl: true }); check(/2 (items )?selected|2 boxes/i.test(await panel() + await page.evaluate(() => document.querySelector('#hint').textContent)), 'Ctrl+click adds to the selection');
    const q0 = px([195, 32, 36]); await send([['pointermove', ...q0], ['pointerdown', ...q0]]); await sleep(600); await send([['pointerup', ...q0]]); check(await page.evaluate(() => !!document.querySelector('#bZ1')), 'press and hold takes one out again');
    const cur = [await hover([102, 42, 36]), await hover([20, 180, 60]), await hover([300, 300, 0])].join(); check(cur === 'move,pointer,default', 'the pointer shows what a click or a drag would do', cur);
    await key('Escape');

    await key('Control+a'); check(await has([115, 42, 36], [135, 220, 255], '#cv3') && await has([195, 42, 36], [135, 220, 255], '#cv3'), 'Ctrl+A colors everything selected'); await key('Escape'); check(!(await has([115, 42, 36], [135, 220, 255], '#cv3')), 'Esc takes the color away');

    // ---- the mouse buttons ----
    const p0 = JSON.stringify(await plan()), h0 = await take(); await turnPx(px([300, 300, 0]), px([340, 300, 0])); const h1 = await take(); await click1('#fitBtn');
    check(await changed(h0, h1) && JSON.stringify(await plan()) === p0, 'the right button turns the view');
    await open({ ...HOUSE, ...FREE, boxes: [BOX('A', 100, 20, 30, 24, 0, 36), BOX('B', 180, 20, 30, 24, 0, 36)] });
    // back to the usual angle: undo the turn just made
    const turned = (() => { const c = camera(size, ROOM), a = c([300, 300, 0]), b = c([340, 300, 0]); return [b[0] - a[0], b[1] - a[1]]; })(); await see(ROOM); await turnPx([20, 700], [20 - turned[0], 700 - turned[1]]); await see(ROOM); await key('Escape');
    check(await rests([115, 32, 36], 'move') === 'move', 'and turning back gives the same view');
    const a0 = await box('A'), hint = () => page.evaluate(() => document.querySelector('#hint').textContent), h2 = await take(); await drag([20, 180, 60], [40, 180, 60]);
    check(JSON.stringify(await plan()) === p0 && !(await changed(h2, await take())) && await rests([115, 32, 36], 'move') === 'move', 'with the left one a drag on a wall moves neither the wall nor the view');
    const press2 = q => send([['pointermove', ...q], ['pointerdown', ...q], ['pointerup', ...q]], { button: 2 }), which = async () => { await key('Alt+Shift+ArrowRight'); const p = await plan(), q = JSON.parse(p0); await key('Control+z'); return p.boxes.filter(b => { const a = q.boxes.find(a => a.id === b.id); return a.x !== b.x || a.y !== b.y; }).map(b => b.id).join(); };
    await click([115, 32, 36]); await press2([12, 12]); check(await shown(page) === '' && await which() === 'A', 'a click with the right one on nothing leaves the selection as it is'); await press2(px([195, 32, 36])); check(await shown(page) === 'Place at a distance… (not in 3D) | Duplicate (not in 3D) | Delete', 'on a box it shows what you can do with it', await shown(page)); await key('Escape'); check(await shown(page) === '' && await which() === 'B', 'and selects it; Esc closes only the menu'); await key('Escape');
    const menu = s => page.evaluate(s => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector(s).dispatchEvent(e); return e.defaultPrevented; }, s); await turnPx([20, 700], [40, 700]); const menus = [await menu('#cv3'), await menu('#selPanel')]; await turnPx([40, 700], [20, 700]); await sleep(600); check(menus.join() === 'true,true' && !(await menu('#selPanel')), 'no menu of the browser comes up after it, also when it is let go beside the picture', menus.join());

    // ---- a rectangle around things ----
    const round = (list, m = 6) => { const q = list.flatMap(b => [0, 1, 2, 3, 4, 5, 6, 7].map(i => px([b.x + (i & 1 ? b.w : 0), b.y + (i & 2 ? b.d : 0), i & 4 ? b.z1 : b.z0]))); return [[Math.min(...q.map(p => p[0])) - m, Math.min(...q.map(p => p[1])) - m], [Math.max(...q.map(p => p[0])) + m, Math.max(...q.map(p => p[1])) + m]]; }, many = async () => +(/^(\d+) selected/.exec(await hint()) || [0, await page.evaluate(() => document.querySelector('#bZ1') ? 1 : 0)])[1];
    const BA = BOX('A', 100, 20, 30, 24, 0, 36), BB = BOX('B', 180, 20, 30, 24, 0, 36), BC = BOX('C', 195, 8, 8, 8, 0, 8); await open({ ...HOUSE, ...FREE, boxes: [BA, BB, BC] }); await see(ROOM);
    let [r0, r1] = round([BA, BB]); await dragPx(r0, r1); check(await many() === 2 && !/8"[^0-9]*8"/.test(await panel()), 'a rectangle around two boxes selects them, but not the one that is hidden behind one of them', `${await many()}`);
    await key('Delete'); check((await plan()).boxes.map(q => q.id).join() === 'C', '(those two)', (await plan()).boxes.map(q => q.id).join()); await key('Control+z'); await key('Escape');
    [r0, r1] = round([BA]); await dragPx(r1, r0); check(await many() === 1, 'drawn from any corner'); await click([115, 32, 36], { shift: true }); check(await many() === 0, '(the first one)'); const [s0, s1] = round([BA, BB]); await dragPx(s0, [s1[0] - 40, s1[1]]); check(await many() === 1, 'one that is only partly in it isn\'t taken');
    [r0, r1] = round([BB]); await dragPx(r0, r1, { shift: true }); check(await many() === 2, 'with Shift it adds to the selection'); await dragPx([20, 700], [40, 720]); check(await many() === 0, 'around nothing it deselects');
    await dragPx([4, 4], [size[0] - 4, size[1] - 4]); check(await many() === 8, 'around everything: the walls, the door, the window and the boxes that can be seen', `${await many()}`); await key('Escape');
    const [mx, my] = round([BA, BB])[0]; await send([['pointermove', mx, my], ['pointerdown', mx, my], ['pointermove', mx + 60, my + 50]]); const seen = await page.evaluate(([x, y]) => { const c = document.querySelector('#cv3over'), k = c.width / c.getBoundingClientRect().width, d = c.getContext('2d').getImageData((x - 8) * k, (y - 3) * k, 16 * k, 6 * k).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++; return n; }, [mx + 30, my]); await send([['pointerup', mx + 60, my + 50]]); check(seen > 4, 'it shows while you draw it', String(seen)); await key('Escape');
    await open({ ...HOUSE, ...FREE, boxes: [BOX('A', 100, 20, 30, 24, 0, 36), BOX('B', 180, 20, 30, 24, 0, 36)] }); await see(ROOM);

    // ---- moving ----
    await drag([110, 30, 36], [90.3, 71.7, 36]); let b = await box('A'); check(near(b.x, 80.3) && near(b.y, 61.7) && b.z0 === 0 && b.z1 === 36, 'a box follows the pointer along the floor, exactly', say(b));
    check(await page.evaluate(() => !!document.querySelector('#bZ1')), 'and is selected afterwards'); await key('Control+z'); b = await box('A'); check(b.x === a0.x && b.y === a0.y, 'one undo puts it back', say(b));
    await click([115, 32, 36]); await dragPx(at([115, 32, 36], -34), at([115, 32, 56], -34)); b = await box('A'); check(b.x === 100 && b.y === 20 && near(b.z0, 20) && near(b.z1 - b.z0, 36, 1e-9), 'the arrow moves it straight up', say(b));
    await dragPx(at([115, 32, 36 + b.z0], -34), at([115, 32, 0], 60)); b = await box('A'); check(b.z0 === 0 && b.z1 === 36, 'and down no further than the floor', say(b));
    await drag([115, 44, 18], [115, 74.5, 18]); b = await box('A'); check(b.y === 20 && near(b.d, 54.5) && b.x === 100 && b.w === 30, 'a dot pulls out one side; the others stay', say(b));
    await drag([115, 47.25, 36], [115, 47.25, 50.2]); b = await box('A'); check(near(b.z1, 50.2) && b.z0 === 0, 'the top dot makes it taller', say(b));
    await drag([115, 74.5, 25.1], [115, 0, 25.1]); b = await box('A'); check(b.y === 20 && near(b.d, 0.25, 1e-9), 'a side stops before the opposite side', say(b)); for (let i = 0; i < 5; i++) await key('Control+z'); b = await box('A'); check(b.d === 24 && b.z1 === 36, 'every drag was one undo step', say(b));
    await key('Escape'); await click([115, 32, 36]); await click([195, 32, 36], { shift: true }); await drag([110, 30, 36], [100, 60, 36]); b = await box('A'); let c = await box('B'); check(near(b.x, 90) && near(b.y, 50) && near(c.x, 170) && near(c.y, 50), 'several selected boxes move together', `${say(b)} | ${say(c)}`); await key('Control+z');
    await key('Escape'); await click([115, 32, 36]); await key('Alt+ArrowRight'); b = await box('A'); const right = [b.x - 100, b.y - 20]; await key('Alt+ArrowUp'); b = await box('A'); check(right.join() === '0.5,0' && b.x === 100.5 && b.y === 19.5, 'Alt with the arrow keys follows the screen: right, and away from you', say(b)); await key('Control+z');
    const q1 = px([110, 30, 36]), q2 = px([90, 60, 36]); await free(); await send([['pointerdown', ...q1], ['pointermove', ...q2], ['pointerdown', 700, 400, 2], ['pointerup', 700, 400, 2], ['pointerup', ...q2]], { touch: true }); b = await box('A'); check(b.x === 100 && b.y === 20, 'a second finger moves the view instead: the box goes back', say(b)); await see(ROOM);
    await key('Escape'); await drag([110, 30, 36], [110, 60, 36], { shift: true }); b = await box('A'); check(b.y === 20, 'with Shift a drag from a box draws a rectangle: the box stays', say(b)); await click([115, 32, 36]);
    const t0 = await take(); await field('#bZ1', '60"'); check(await changed(t0, await take()) && (await box('A')).z1 === 60, 'a size typed in the panel shows in the picture at once'); await key('Control+z');
    // Almost level with the floor (no walls: they would be in the way)
    const PAIR = { x0: 100, x1: 210, y0: 20, y1: 44, h: 36 }, up = 60; await open({ ...FREE, boxes: [BOX('A', 100, 20, 30, 24, 0, 36), BOX('B', 180, 20, 30, 24, 0, 36)] }); await see(PAIR);
    await turnPx([20, 700], [20, 700 - up]); px = camera(size, PAIR, Math.PI * 0.62, 0.95 + up * 0.008); await drag([104, 44, 8], [124, 44, 9]); b = await box('A'); check(near(b.x, 120, 0.6) && b.y === 20, 'seen from the side it only moves across the view, and doesn\'t fly off', say(b)); await turnPx([20, 700 - up], [20, 700]);

    // ---- catching ----
    await open({ ...HOUSE, boxes: [BOX('A', 100, 40.3, 30, 24, 0, 36), BOX('B', 180.3, 20, 30, 24, 0, 36.4)] }); await see(ROOM);
    await drag([110, 50, 36], [110, 17.5, 36]); b = await box('A'); check(near(b.y, 6, 1e-6) && b.x === 100, 'a box stops against a wall', say(b));
    await key('Escape'); await drag([110, 15, 36], [159.2, 15, 36]); b = await box('A'); check(near(b.x + b.w, 180.3, 1e-6) && b.y === 6, 'and against another box', say(b));
    await dragPx(at([b.x + 15, 18, 36], -34), at([b.x + 15, 18, 73.5], -34)); b = await box('A'); check(near(b.z0, 36.4, 1e-6), 'going up, its bottom catches on the other box\'s top', say(b));
    await dragPx(at([b.x + 15, 18, b.z1], -34), at([b.x + 15, 18, 36.1], -34)); b = await box('A'); check(b.z0 === 0, 'going down, it catches on the floor', say(b));
    await drag([b.x + 15, 18, 36], [b.x + 15, 18, 37]); b = await box('A'); check(near(b.z1, 36.4, 1e-6) || b.z1 === 36, 'a side that is pulled catches too', say(b));
    const mid = [b.x + 15, b.y + 24, 18], m0 = px(mid), m1 = px([mid[0], 173.5, 18]); await send([['pointermove', ...m0], ['pointerdown', ...m0], ['pointermove', (m0[0] + m1[0]) / 2, (m0[1] + m1[1]) / 2], ['pointermove', ...m1]]); check(await has([b.x + 30, 174, b.z0], PINK), 'pink shows the side that caught'); await send([['pointerup', ...m1]]); b = await box('A'); check(near(b.y + b.d, 174, 1e-6), 'pulled to the wall across the room', say(b));

    // ---- cutaway without a model ----
    const rows = () => page.evaluate(() => [...document.querySelectorAll('#cutBox .cutRow label')].map(l => l.textContent.trim()).join()), depth = k => page.evaluate(k => document.querySelector(`[data-in="${k}"]`)?.textContent, k);
    await open({ ...HOUSE, boxes: [BOX('A', 20, 140, 30, 24, 0, 36)] }); await see(ROOM); check(await rows() === 'Top of the walls,Front,Back,Left,Right', 'the cutaway lists the sides', await rows());
    const p1 = JSON.stringify(await plan()), behind = [35, 164, 14]; await click(behind); const first = await panel(); await key('Escape'); await click1('[data-cut="front"]'); await click(behind); check(/Thickness/i.test(first) && await page.evaluate(() => !!document.querySelector('#bZ1')), 'with the front wall cut away, the box behind it can be clicked');
    await key('Escape'); const c1 = await take(); await click1('[data-cut="top"]'); const c2 = await take(); check(await changed(c1, c2) && await depth('top') === '4\'-0"', 'cutting the top lowers the walls to 4\'', await depth('top'));
    await page.evaluate(() => { const r = document.querySelector('[data-deep="top"]'); r.value = 750; r.dispatchEvent(new Event('input', { bubbles: true })); }); check(await depth('top') === '6\'-0"' && await changed(c2, await take()), 'the slider sets how deep', await depth('top'));
    await click1('[data-cut="top"]'); await click1('[data-cut="top"]'); check(await depth('top') === '6\'-0"', 'and it is remembered when turned off and on'); check(JSON.stringify(await plan()) === p1 && !/\*/.test(await page.title()), 'the plan itself doesn\'t change', await page.title());
    await click1('#views button[data-mode="plan"]'); check(await page.evaluate(() => ['#cv3', '#cv3over', '#cutBox'].every(s => document.querySelector(s).style.display === 'none')), 'the plan view shows none of it');
    await open({ ...HOUSE }); await see(ROOM); check(await page.evaluate(() => !document.querySelector('[data-cut]:checked')), 'another plan starts with nothing cut away');

    // ---- with an imported model: inside faces of its walls at y 1 and 59, roof at 60" ----
    await click1('#views button[data-mode="plan"]'); await open({}); await stubDialogs(app, { open: van, save: base }); await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 });
    await click1('#stGo'); await page.waitForSelector('.sideGrid', { timeout: 60000 }); await click1('#mClose'); await field('#uFloor', '15"'); await menuClick(app, 'File', 'Save as…'); await page.waitForFunction(() => /^Base\.fplan —/.test(document.title), null, { timeout: 8000 });
    const model = JSON.parse(fs.readFileSync(base, 'utf8')), VAN = { x0: 0, x1: 100, y0: 0, y1: 60, h: 61 };
    await open({ ...model, boxes: [BOX('A', 30, 20.3, 30, 20, 0, 36)] }, '#uFy'); await see(VAN); const v0 = await take(); check((await rows()).startsWith('Roof,'), 'with a model it says Roof', await rows());
    await click1('[data-cut="top"]'); const v1 = await take(), d1 = await depth('top'); await click1('[data-cut="front"]'); const v2 = await take(), d2 = await depth('front'); check(await changed(v0, v1) && await changed(v1, v2) && parseFloat(d1) >= 2 && parseFloat(d1) <= 8 && parseFloat(d2) >= 2 && parseFloat(d2) <= 4, 'it cuts just past the inside of the roof and of the wall', `${d1}, ${d2}`);
    // (the rib from y 45 to 55 is still there: it hides the back of the box)
    await click([45, 38, 36]); const green = () => page.evaluate(() => { const c = document.querySelector('#cv3over'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - 74) < 20 && Math.abs(d[i + 1] - 222) < 20 && Math.abs(d[i + 2] - 128) < 20) n++; return n; });
    const g1 = await green(); await key('Escape'); const g2 = await green(); await click([45, 38, 36]); check(g1 > 200 && g2 === 0 && /to the model/.test(await panel()), 'the selected box shows its distances, and only while it is selected', `${g1}, ${g2}`);
    await drag([40, 38, 36], [40, 56.3, 36]); b = await box('A'); check(near(b.y + b.d, 59, 0.13), 'a wall that is cut away still stops the box', say(b));
    await click1('#sSnap'); await drag([40, b.y + 5, 36], [40, b.y + 9, 36]); b = await box('A'); check(b.y + b.d > 61 && /Doesn’t fit/.test(await panel()), 'without catching it can go into the model: the panel says so', say(b)); await key('Escape'); check(await has([45, b.y + 6, 36], [255, 115, 115], '#cv3') || await has([45, b.y + 6, 36], [240, 95, 95], '#cv3'), 'and it is red');
    await click1('#sSnap'); await key('Control+z'); await click([40, 45, 36]); await dragPx(at([45, 49, 36], -34), at([45, 49, 56], -34)); b = await box('A'); check(near(b.z1, 55, 0.13), 'going up it stops at the rib over it, not at the roof', say(b));
    // Renamed sides, and a saved picture
    await open({ ...model, boxes: [BOX('A', 30, 20.3, 30, 20, 0, 36)], sides: { front: 'left', back: 'right', left: 'front', right: 'back' } }, '#uFy'); await see(VAN); check(await page.evaluate(() => document.querySelector('[data-cut="left"]').parentNode.textContent.trim()) === 'Front', 'the cutaway uses the names given to the sides');
    await click1('[data-cut="top"]'); await click1('[data-cut="front"]'); await click([45, 38, 36]); check(await page.evaluate(() => !!document.querySelector('#bZ1')) && await page.evaluate(() => { document.querySelector('#imgBtn').click(); return document.querySelector('#expImg').src === document.querySelector('#cv3').toDataURL('image/png'); }), 'a saved image has no handles or distances'); await click1('#mClose');
    check(!errors.length, 'no errors in the page', errors.join(' | '));
  } finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
