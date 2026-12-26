// Top and Bottom, the views from straight above and straight below: which way round they are, what shows there and what is dashed, the
// plan's tools in them, where new boxes land, what things catch on, and the wiring, the water and the weight. Three suites: levels (a plan
// without a model), levelsmodel (an imported model: its cuts, its outside, the fit check, the floor) and levelslines (wires, pipes and areas).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, shapesRead, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { readPdf } from './pdfread.mjs';
import { FRAMED, makeStep } from './stepfixture.mjs';
import { kit } from './views.mjs';
import { pictureScale, sidePictures } from '../src/render/sidePics.js';

const near = (a, b, tol = 0.15) => Math.abs(a - b) <= tol, exact = (a, b) => Math.abs(a - b) < 1e-3, r2 = v => Math.round(v * 100) / 100, last = a => a[a.length - 1];
const say = b => b && `x ${r2(b.x)}, y ${r2(b.y)}, ${r2(b.w)}" × ${r2(b.d)}", ${r2(b.z0)} to ${r2(b.z1)}`;
const is = (b, x, y, w, d, z0, z1, tol) => !!b && [[b.x, x], [b.y, y], [b.w, w], [b.d, d], [b.z0, z0], [b.z1, z1]].every(([p, q]) => (tol ? near(p, q, tol) : exact(p, q)));
const W = (id, ax, ay, bx, by, t = 6) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t, flip: false, hide: false });
const B = (id, x, y, w, d, z0, z1, o = {}) => ({ id, x, y, w, d, z0, z1, ...o });
const LIME = [190, 242, 100];   // a 12 V wire
const HOUSE = { x0: 0, x1: 240, y0: 0, y1: 160 }, BODY = { x0: 0, x1: 100, y0: 0, y1: 60 };

// A slab with a tower on one corner of the plan (small x, small y) and a leg under another one (large x, small y).
function pictures() {
  const block = (x0, y0, z0, x1, y1, z1) => ({ pos: [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1], idx: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7] });
  const w = 220, h = 140, bb = [0, 0, -20, 100, 60, 50], pic = sidePictures([block(0, 0, 0, 100, 60, 10), block(0, 0, 10, 12, 12, 50), block(88, 0, -20, 100, 12, 0)], bb, 'z', w, h), k = pictureScale(bb, 'z', w, h);
  const light = (view, x, y) => pic[view][(Math.round(h / 2 + (view === 'top' ? 1 : -1) * k * (y - 30)) * w + Math.round(w / 2 + k * (x - 50))) * 4];
  check(light('top', 6, 6) > light('top', 50, 30) + 15 && Math.abs(light('top', 94, 6) - light('top', 50, 30)) < 6, 'the picture from above has the tower where it is in the plan, and nothing of the leg', [[6, 6], [94, 6], [50, 30]].map(p => light('top', ...p)).join());
  check(light('bottom', 94, 6) > light('bottom', 50, 30) + 15 && Math.abs(light('bottom', 6, 6) - light('bottom', 50, 30)) < 6, 'the one from below has the leg, with the bottom edge of the plan at the top', [[94, 6], [6, 6], [50, 30]].map(p => light('bottom', ...p)).join());
}

// What the three suites share: opening plans, points of the plan on the drawing of Top or Bottom, and reading what is written there.
async function start(dir, opts = {}) {
  const { app, page, errors } = await launch(opts), k = kit(page); let mode = 'plan', count = 0;
  const at = ([x, y]) => [x, mode === 'bottom' ? y : -y], get = async (type, id) => ((await k.plan())[type] || []).find(o => o.id === id);
  await page.evaluate(() => { const C = CanvasRenderingContext2D.prototype, write = C.fillText; window.__said = null; C.fillText = function (t, x, y, ...a) { if (window.__said) { const m = this.getTransform(), r = devicePixelRatio || 1; window.__said.push([t, (m.a * x + m.c * y + m.e) / r, (m.b * x + m.d * y + m.f) / r, this.canvas.id || 'image']); } return write.call(this, t, x, y, ...a); }; });
  const h = {
    app, page, errors, k, plan: k.plan, key: k.key, tool: k.tool, n: k.n, panel: k.panel, toast: k.toast, hint: k.hint, at, get, box: id => get('boxes', id),
    open: async o => { const f = path.join(dir, `P${++count}.fplan`); fs.writeFileSync(f, JSON.stringify({ format: 'floorplan-sketcher', v: 1, walls: [], openings: [], boxes: [], dims: [], labels: [], fills: [], ...o, settings: { grid: 6, snap: false, wallHeight: 96, ...o.settings } })); await stubDialogs(app, { open: f, save: f, ask: 'discard' }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(t => document.title.startsWith(t), `P${count}.fplan`, { timeout: 15000 }); await shapesRead(page); await sleep(60); await k.tool('select'); return f; },
    // Open a view and fit it. q: the part of the plan that Fit shows there.
    look: async (m, q) => { mode = m; await k.view(m, m === 'bottom' ? { x0: q.x0, x1: q.x1, z0: q.y0, z1: q.y1 } : { x0: q.x0, x1: q.x1, z0: -q.y1, z1: -q.y0 }); },
    // Points are points of the plan. shape: as k.click and k.drag take them.
    click: (p, o) => k.click(at(p), o), drag: (l, o) => k.drag(l.map(at), o), has: (p, rgb) => k.has(at(p), rgb), px: p => k.px(at(p)),
    hover: p => page.evaluate(([x, y]) => { const c = document.querySelector('#cv'), r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: r.left + x, clientY: r.top + y })); }, k.px(at(p))),
    field: (s, v) => page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [s, v]),
    // What is written on the drawing now: [text, x, y] (a wheel turn of nothing draws it again).
    said: async () => (await page.evaluate(() => { window.__said = []; document.querySelector('#cv').dispatchEvent(new WheelEvent('wheel', { deltaY: 0, bubbles: true, cancelable: true })); const l = window.__said; window.__said = null; return l; })).filter(l => l[3] === 'cv'),
    // The average color in a square of 7 px around a point.
    color: p => page.evaluate(([x, y]) => { const c = document.querySelector('#cv'), k = devicePixelRatio, d = c.getContext('2d').getImageData((x - 3) * k, (y - 3) * k, 7 * k, 7 * k).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) s[j] += d[i + j]; return s.map(v => Math.round(v / (d.length / 4))); }, k.px(at(p))),
    // How much of the way from p to q is drawn in this color: about 1 for a line, about half for a dashed one.
    drawn: (p, q, rgb) => page.evaluate(([[x0, y0], [x1, y1], rgb]) => { const c = document.querySelector('#cv').getContext('2d'), k = devicePixelRatio, n = Math.round(Math.hypot(x1 - x0, y1 - y0)), flat = Math.abs(x1 - x0) > Math.abs(y1 - y0), a = flat ? [0, 2, 1, 5] : [2, 0, 5, 1]; let hit = 0; for (let i = 0; i < n; i++) { const d = c.getImageData(Math.round((x0 + (x1 - x0) * i / n - a[0]) * k), Math.round((y0 + (y1 - y0) * i / n - a[1]) * k), a[2] * k, a[3] * k).data; for (let j = 0; j < d.length; j += 4) if (rgb.every((v, m) => Math.abs(d[j + m] - v) < 40)) { hit++; break; } } return Math.round(hit / n * 100) / 100; }, [h.px(p), h.px(q), rgb]),
    importModel: async stp => { await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, stp); await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 }); await k.click1('#stGo'); await page.waitForSelector('.sideGrid', { timeout: 60000 }); await k.click1('#mClose'); },
    stop: async () => { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); try { execSync(`taskkill /T /F /PID ${app.process().pid}`, { stdio: 'ignore' }); } catch { /* gone */ } },
  };
  return h;
}

export async function levels() {
  console.log('\nTop and Bottom'); pictures();
  const dir = tempDir('fps-levels-'), h = await start(dir), { app, page, errors, k, plan, key, tool, n, click, drag, look, box, said, color, at } = h;
  const walls = [W('n', 0, 0, 240, 0), W('e', 240, 0, 240, 160), W('s', 240, 160, 0, 160), W('w', 0, 160, 0, 0), W('q', 90, 60, 150, 120, 4)];
  const boxes = [B('A', 10, 10, 60, 24, 0, 36, { label: 'Counter' }), B('U', 10, 10, 40, 12, 54, 84, { label: 'Upper' }), B('T', 200, 100, 24, 30, 0, 80, { label: 'Fridge' })];
  const PLAN = { walls, boxes, openings: [{ id: 'o', wallId: 'n', kind: 'window', pos: 120, width: 36, sill: 36, head: 80 }] };
  try {
    // ---- buttons, menu, tools ----
    await h.open(PLAN); const names = await page.evaluate(() => [...document.querySelectorAll('#views button')].map(b => b.textContent).join(' ')); check(names === 'Plan Front Back Left Right Top Bottom 3D', 'Top and Bottom are next to the side views', names);
    const active = () => page.evaluate(() => `${document.querySelector('#views .active').dataset.mode} · ${document.querySelector('#scaleTag').textContent.split(' ·')[0]}`);
    await menuClick(app, 'View', 'Top'); const a1 = await active(); await menuClick(app, 'View', 'Bottom'); const a2 = await active(); check(a1 === 'top · Top view' && a2 === 'bottom · Bottom view', 'and in the View menu', `${a1}; ${a2}`);
    await look('front', { x0: 0, x1: 240, y0: -96, y1: 0 }); await tool('door'); await look('top', HOUSE);
    const off = await page.evaluate(() => [[...document.querySelectorAll('#tools button')].filter(b => b.disabled).map(b => b.dataset.tool).join(' '), document.querySelector('#tools .active').dataset.tool]); check(off[0] === 'wall door window fill' && off[1] === 'select', 'walls, doors, windows and fills stay in the other views', off.join('; ')); await key('w'); check(/Switch to Plan/.test(await h.toast()), 'and their keys say so', await h.toast());
    check(/^Top view: drag a box to move it/.test(await h.hint()) && !/wall's top|door/.test(await h.hint()), 'the hint says what works here', await h.hint());

    // ---- which way round ----
    const where = async () => { const l = await said(), q = t => l.find(x => x[0] === t), [cx, cy] = h.px([120, 80]); return ['Front', 'Back', 'Left', 'Right'].map(t => { const [, x, y] = q(t) || [0, NaN, NaN]; return `${t} ${Math.abs(y - cy) > Math.abs(x - cx) ? (y < cy ? 'up' : 'down') : x < cx ? 'left' : 'right'}`; }).join(', '); };
    const t1 = await where(); await look('bottom', HOUSE); const t2 = await where();
    check(t1 === 'Front down, Back up, Left left, Right right' && t2 === 'Front up, Back down, Left left, Right right', 'the names of the sides are around the drawing: Top is turned like the plan, Bottom has the front at the top', `${t1}; ${t2}`);
    await look('top', HOUSE); const lit = async () => { const o = {}; for (const [n, p] of [['fridge', [212, 110]], ['floor', [180, 40]], ['wall', [120, 2.5]], ['counter', [60, 30]]]) { const c = await color(p); o[n] = c[0] + c[1] + c[2]; } return o; }, l1 = await lit(); await look('bottom', HOUSE); const l2 = await lit();
    check([l1, l2].every(l => l.fridge > 300 && l.counter > 300 && l.wall > 300 && l.floor < 120), 'boxes and walls are drawn where they stand', JSON.stringify([l1, l2]));
    const words = (await said()).map(l => l[0]); check(['Counter', 'Fridge', '0" – 3\'-0"', '0" – 6\'-8"'].every(t => words.includes(t)), 'with their names, and their heights under them', words.filter(t => /–|[a-z]/.test(t)).join(', '));
    await look('top', HOUSE); await key('Escape'); await click([30, 16]); const u = await h.panel(); await look('bottom', HOUSE); await key('Escape'); await click([30, 16]); const a = await h.panel(), nm = () => page.evaluate(() => document.querySelector('#bName')?.value);
    check(/Also here \(Tab\)Counter/.test(u) && /Also here \(Tab\)Upper/.test(a), 'where two boxes are on top of each other, the panel offers the other one', `${u.slice(-160)} | ${a.slice(-160)}`); const low = await nm(); await look('top', HOUSE); await key('Escape'); await click([30, 16]); const high = await nm(); check(high === 'Upper' && low === 'Counter', 'Top takes the upper one, Bottom the lower one', `${high}, ${low}`);
    await h.hover([30, 16]); await key('Tab'); check(await nm() === 'Counter', 'Tab takes the next one'); await key('Escape');

    await h.open({ ...PLAN, sides: { front: 'left', back: 'right', left: 'front', right: 'back' } }); await look('top', HOUSE); const n1 = await where(); await look('bottom', HOUSE); const n2 = await where();
    check(n1 === 'Front left, Back right, Left down, Right up' && n2 === 'Front left, Back right, Left up, Right down', 'they follow when the sides are renamed', `${n1}; ${n2}`);

    // ---- moving and resizing ----
    for (const m of ['top', 'bottom']) {
      await h.open(PLAN); await look(m, HOUSE); await drag([[212, 115], [205, 112], [192, 103]]); let t = await box('T'); const moved = is(t, 180, 88, 24, 30, 0, 80, 0.01); await key('Control+z'); const back = is(await box('T'), 200, 100, 24, 30, 0, 80);
      check(moved && back, `${m}: a box is dragged over the floor and keeps its heights; one step to undo`, say(t));
      await drag([[212, 100], [212, 96], [212, 91]]); t = await box('T'); const n1 = is(t, 200, 91, 24, 39, 0, 80, 0.01); await drag([[212, 130], [212, 135], [212, 141]]); t = await box('T'); const n2 = is(t, 200, 91, 24, 50, 0, 80, 0.01);
      await drag([[200, 115], [195, 115], [187, 115]]); t = await box('T'); const n3 = is(t, 187, 91, 37, 50, 0, 80, 0.01); await drag([[224, 115], [226, 115], [231, 115]]); t = await box('T'); check(n1 && n2 && n3 && is(t, 187, 91, 44, 50, 0, 80, 0.01), `${m}: all four edges resize it`, say(t));
      await drag([[187, 115], [200, 115], [260, 115]]); t = await box('T'); check(exact(t.x + t.w, 231) && exact(t.w, 0.25), `${m}: an edge stops before the other one`, say(t));
    }
    await h.open({ ...PLAN, settings: { snap: true } }); await look('top', HOUSE); await key('Escape'); await drag([[212, 125], [205, 100], [212 + 10 - n(4), 40]]); let t = await box('T'); check(exact(t.x + t.w, 234), 'a box catches on the inside of a wall', say(t));
    await drag([[222, 40], [150, 30], [82 - n(5), 25]]); t = await box('T'); check(exact(t.x, 70), 'and on another box', say(t));
    await key('Escape'); await click([20, 28]); await click([80, 25], { shift: true }); check(/2 items selected/.test(await h.panel()), 'Shift+click selects several'); await drag([[30, 30], [50, 60], [66, 90]]); const [m1, m2] = [await box('A'), await box('T')]; check(exact(m2.x - m1.x, 60) && m1.y > 60 && m1.z0 === 0, 'they move together', `${say(m1)}; ${say(m2)}`);
    await key('Escape'); await key('Control+z');

    // ---- walls, also one at an angle ----
    await h.open(PLAN); await look('top', HOUSE); await click([120, 90]); const w1 = await h.panel(); await key('Escape'); await click([140, 70]); const w2 = await h.panel(); check(/^Wall|Length/.test(w1) && /Nothing selected/.test(w2), 'a wall at an angle is drawn that way: beside it there is nothing', `${w1.slice(0, 40)}; ${w2.slice(0, 40)}`);
    const wall0 = JSON.stringify((await plan()).walls); await drag([[120, 2.5], [150, 60], [235, 140]]); check(JSON.stringify((await plan()).walls) === wall0 && /Fridge|Side to side/.test(await h.panel()), 'dragging on a wall draws a box around things', (await h.panel()).slice(0, 40));
    await key('Escape'); await drag([[-10, -10], [100, 100], [250, 170]]); check(/8 items selected/.test(await h.panel()), 'around everything it takes the walls too', (await h.panel()).slice(0, 40)); await key('Escape');

    // ---- new boxes ----
    const draw = async (p, q) => { await tool('box'); await drag([p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], q]); return last((await plan()).boxes); };
    for (const m of ['top', 'bottom']) {
      await h.open(PLAN); await look(m, HOUSE); await tool('box'); const hint = await h.hint(); let b = await draw([90, 20], [118, 47]);
      check(is(b, 90, 20, 28, 27, 0, 36, 0.01) && /on the floor, 3'-0" tall/.test(await h.toast()) && (m === 'top' ? /on top of what is there/ : /on the floor/).test(hint), `${m}: a new box stands on the floor`, `${say(b)}; ${await h.toast()}`);
      b = await draw([150, 20], [170, 30]); check(is(b, 150, 20, 20, 10, 0, 36, 0.01), `${m}: with a box selected it gets the same heights`); await h.field('#bZ1', '20"'); b = await draw([150, 40], [160, 50]); check(is(b, 150, 40, 10, 10, 0, 20, 0.01) && /as high and as tall as the selected box/.test(hint + await (async () => { await tool('box'); return h.hint(); })()), `${m}: also other ones, and the hint says so`, say(b)); await key('Escape'); await key('Escape');
    }
    await h.open(PLAN); await look('top', HOUSE); let b = await draw([204, 104], [220, 126]); check(is(b, 204, 104, 16, 22, 80, 84, 0.01) && /on top of what is there, 4" tall/.test(await h.toast()), 'in Top it lands on what is there', `${say(b)}; ${await h.toast()}`); await key('Escape'); await tool('select'); await key('Escape');
    b = await draw([100, 124], [198, 150]); check(exact(b.z0, 0), 'beside things it stays on the floor', say(b));

    // ---- measurements and text ----
    await h.open({ ...PLAN, settings: { snap: true } }); await look('top', HOUSE); await tool('dim'); await click([70 + n(4), 28]); await click([200 - n(4), 28 + n(3)]); await click([140, 50]); let d = last((await plan()).dims); check(d.view === 'top' && exact(Math.abs(d.a.x - d.b.x), 130) && exact(d.a.y, d.b.y), 'Measure catches on the edges of boxes: from the counter to the fridge\'s side it is 10\'-10"', `${r2(d.a.x)} to ${r2(d.b.x)}`);
    await tool('label'); await click([170, 60]); await sleep(60); await page.keyboard.type('Vent'); await key('Enter'); const l = last((await plan()).labels), mine = (await said()).map(q => q[0]); check(l.view === 'top' && near(l.x, 170) && near(l.y, 60) && ['Vent', "10'-10\""].every(t => mine.includes(t)), 'both show in the view they were made in'); await look('bottom', HOUSE); const nb = (await said()).some(q => q[0] === 'Vent' || q[0] === "10'-10\""); await look('plan', HOUSE); check(!nb && !(await said()).some(q => q[0] === 'Vent'), 'and nowhere else');
    await look('top', HOUSE); await tool('select'); await key('Escape'); await click([110, 50]); check(/Measures\s*10'-10"/.test(await h.panel()), 'a measurement can be selected', (await h.panel()).slice(0, 60)); await key('Delete'); check(!(await plan()).dims.length, 'and deleted');

    // ---- copies, arrow keys, exact positions ----
    for (const m of ['top', 'bottom']) {
      await h.open(PLAN); await look(m, HOUSE); await click([212, 115]); await key('Control+c'); await h.hover([100, 130]); await key('Control+v'); let c = last((await plan()).boxes); check(is(c, 88, 115, 24, 30, 0, 80, 0.01), `${m}: a pasted box lands at the pointer, at the same heights`, say(c));
      await key('Control+d'); c = last((await plan()).boxes); check(is(c, 112, 115, 24, 30, 0, 80, 0.01), `${m}: a duplicate goes right beside it`, say(c));
      await key('ArrowUp'); await key('ArrowUp'); await key('ArrowRight'); c = last((await plan()).boxes); check(is(c, 113, m === 'top' ? 113 : 117, 24, 30, 0, 80, 0.01), `${m}: the arrow keys move it the way they point`, say(c)); await key('Escape');
      await click([212, 115]); await key('m'); await click([237, 60]); await page.waitForFunction(() => document.activeElement.id === 'distBox', null, { timeout: 3000 }); await page.fill('#distBox', '12 1/2'); await key('Enter'); let f = await box('T'); check(exact(f.x + f.w, 234 - 12.5) && exact(f.y, 100), `${m}: "Place at a distance" measures from the face of a wall`, say(f));
      await key('m'); const hint = await h.hint(); await click([120, 90]); await page.waitForFunction(() => document.activeElement.id === 'distBox', null, { timeout: 3000 }); await page.fill('#distBox', '40'); await key('Enter'); f = await box('T'); const gap = Math.min(...[[f.x, f.y], [f.x + f.w, f.y], [f.x, f.y + f.d], [f.x + f.w, f.y + f.d]].map(([x, y]) => Math.abs((x - 90) - (y - 60)) / Math.SQRT2)); check(exact(gap, 42) && !/the floor/.test(hint), `${m}: also from a wall at an angle, and there is no floor to pick`, `${r2(gap)}" from its line`); await key('Escape');
    }
    await h.open(PLAN); await look('plan', HOUSE); await click([60, 2.5]); await key('Control+c'); await look('top', HOUSE); await h.hover([100, 130]); await key('Control+v'); const s1 = await h.toast(); await look('plan', HOUSE); await key('Escape'); await click([200, 0]); await click([138, 3]); await key('Control+c'); await look('top', HOUSE); await key('Control+v'); const s2 = await h.toast(), p = await plan(); check(/Switch to Plan to paste walls/.test(s1) && /Doors and windows don’t show here/.test(s2) && p.walls.length === 5 && p.openings.length === 1, 'walls and windows are pasted somewhere else', `${s1}; ${s2}`);
    await key('Control+a'); check(/8 items selected/.test(await h.panel()), 'Select all', (await h.panel()).slice(0, 30)); await key('Escape');

    // ---- hidden walls, an empty plan, a picture ----
    await h.open({ ...PLAN, walls: walls.map(w => (w.id === 'q' ? { ...w, invis: true } : w)) }); await look('top', HOUSE); const gone = await color([120, 90]); check(gone[0] + gone[1] + gone[2] < 120, 'a hidden wall doesn\'t show', gone.join());
    await page.evaluate(() => { window.__said = []; document.querySelector('#imgBtn').click(); }); await sleep(150); const im = await page.evaluate(() => { const l = window.__said.filter(q => q[3] === 'image'); window.__said = null; const i = document.querySelector('#expImg'); return { l, w: i.naturalWidth, h: i.naturalHeight }; });
    const inside = im.l.filter(q => ['Front', 'Back', 'Left', 'Right'].includes(q[0])); check(im.w > 200 && inside.length === 4 && inside.every(q => q[1] > 0 && q[2] > 6 && q[1] < im.w && q[2] < im.h - 6) && im.l.some(q => q[0] === 'Fridge'), 'a saved image has the names of the sides too', inside.map(q => `${q[0]} ${Math.round(q[1])},${Math.round(q[2])}`).join('; ')); await k.click1('#mClose');
    await h.open({}); for (const m of ['top', 'bottom']) { await k.click1(`#views button[data-mode="${m}"]`); await k.click1('#fitBtn'); await key('Control+a'); } check(!(await said()).some(q => q[0] === 'Front'), 'an empty plan is empty from above and below too');
    check(!errors.length, 'no page errors', errors.join(' | '));
  } catch (e) { check(false, 'the test ran to its end', String(e.stack || e)); } finally { await h.stop(); }
}

export async function levelsmodel() {
  console.log('\nTop and Bottom with an imported model');
  const dir = tempDir('fps-levelsmodel-'), stp = path.join(dir, 'framed.stp'), saved = path.join(dir, 'Framed.fplan'); fs.writeFileSync(stp, makeStep(FRAMED));
  const h = await start(dir), { app, page, errors, k, plan, key, tool, n, click, drag, look, box, said, color } = h;
  // How much brighter than the ground around it a line at p is, with the picture of the outside turned off.
  const ink = p => page.evaluate(([x, y]) => { const c = document.querySelector('#cv'), k = devicePixelRatio, r = 5, d = c.getContext('2d').getImageData((x - r) * k, (y - r) * k, (2 * r + 1) * k, (2 * r + 1) * k).data, l = []; for (let i = 0; i < d.length; i += 4) l.push(d[i] + d[i + 1] + d[i + 2]); l.sort((a, b) => a - b); return l[l.length - 1] - l[l.length >> 2]; }, h.px(p));
  const val = s => page.evaluate(s => document.querySelector(s)?.value, s), caption = async () => (await said()).map(q => q[0]).find(t => /Lines: /.test(t)) || '', tick = s => k.click1(s), sum = c => c[0] + c[1] + c[2];
  const lined = async spots => { const o = {}; for (const [n, p] of Object.entries(spots)) o[n] = (await ink(p)) > 90; return Object.entries(o).filter(e => e[1]).map(e => e[0]).join(' '); };
  try {
    await h.importModel(stp); await look('top', BODY); const first = await val('#uTz') + ' ' + await val('#uBz'); check(first === `6'-2½" 1'-½"`, 'the cuts are found by themselves: just under the roof sheet, and just under the floor', first);
    const names = () => page.evaluate(() => ['#uCut', '#uTz', '#uBz'].map(s => document.querySelector(s).closest('.row').querySelector('label')).map(l => `${l.firstChild.textContent} ${l.querySelector('small').textContent}`).join(' | ')), n0 = await names();
    await h.field('#uFloor', `15"`); check(await val('#uTz') === `4'-11½"` && await val('#uBz') === '−2½"', 'they stay there when the floor is set', `${await val('#uTz')} ${await val('#uBz')}`);
    check(n0 === 'Plan view above the floor | Top view above the floor | Bottom view above the floor' && await names() === 'Plan view above the floor | Top view above the floor | Bottom view below the floor, with a minus', 'the panel says what each height is measured from', await names());
    await page.evaluate(() => { document.querySelector('#sShowGrid').click(); }); await tick('#uPic');
    const spots = { edge: [35, 0], bow: [20, 50], rail: [65, 14], battery: [40, 30], wheel: [17, 6], wheel2: [83, 54] };
    const t0 = await lined(spots); await look('bottom', BODY); const b0 = await lined(spots); check(t0 === 'edge bow' && b0 === 'rail battery wheel wheel2', 'Top shows the bows and the walls, Bottom the rails, the battery and the wheels', `${t0} | ${b0}`);
    check(/^Lines: a slice through the model, 2½" below the floor$/.test(await caption()), 'the drawing says where it is sliced', await caption()); await tick('#uPic'); await sleep(250);
    const dark = await color([104, 15]), batt = sum(await color([40, 24])), floor = sum(await color([40, 36])), wheel = sum(await color([17, 3])); check(batt > floor + 4 && wheel > batt + 3 && floor > sum(dark) + 60, 'behind the lines is the outside, seen from below: what is nearer is lighter', [sum(dark), floor, batt, wheel].join());
    await look('top', BODY); check(sum(await color([40, 24])) > sum(dark) + 60 && Math.abs(sum(await color([40, 24])) - sum(await color([40, 36]))) < 6 && /^Faint: the outside, seen from above\.  Lines: /.test(await caption()), 'and in Top the roof', await caption());

    // ---- new boxes ----
    const draw = async (p, q) => { await tool('box'); await drag([p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], q]); return last((await plan()).boxes); }, done = async () => { await tool('select'); await key('Escape'); };
    await page.evaluate(() => { const e = document.querySelector('#sSnap'); if (e.checked) e.click(); });
    let b = await draw([28, 12], [48, 40]); const roof = b.id; check(is(b, 28, 12, 20, 28, 61, 65, 0.01) && /on top of what is there, 4" tall/.test(await h.toast()), 'in Top a new box lands on the roof', `${say(b)}; ${await h.toast()}`); await done();
    await look('bottom', BODY); b = await draw([60, 20], [75, 40]); const tank = b.id; check(is(b, 60, 20, 15, 20, -13, -1, 0.01) && /under what is there, 1'-0" tall/.test(await h.toast()), 'in Bottom it hangs under the floor', `${say(b)}; ${await h.toast()}`);
    const fit = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#fitBox .fitRow')].map(r => [r.querySelector('span').textContent, r.querySelector('b').textContent]))), f = await fit(), shown = (await said()).map(q => q[0]);
    check(f['Toward Front'] === '2" to the model' && f['Toward Back'] === '2" to the model' && f['Toward Left'] === `10" to the model` && f['Toward Right'] === 'open' && /touching/.test(f.Above), 'the room around it: to both rails, to the battery', JSON.stringify(f));
    check(shown.filter(t => t === '2"').length === 2 && shown.includes('10"'), 'the drawing has the same distances', shown.join(' | ')); check(/^Faint.*at the selected box, 7" below the floor\.  Dashed: hidden by the model$/.test(await caption()), 'the model is cut in the middle of the selected box', await caption()); await done();
    b = await draw([12, 1.6], [22, 4.4]); check(is(b, 12, 1.6, 10, 2.8, -15, -3, 0.01) && /no room under it here/.test(await h.toast()), 'under a wheel there is no room, and it says so', `${say(b)}; ${await h.toast()}`); await key('Control+z'); await done();
    b = await draw([78, 21], [97, 49]); check(is(b, 78, 21, 19, 28, -15, -11, 0.01), 'where it meets a rail it goes under that', say(b)); await key('Control+z'); await done();

    // ---- catching, and what doesn't fit ----
    await page.evaluate(() => document.querySelector('#sSnap').click()); await drag([[67, 30], [67, 29], [67, 28 + n(5)]]); b = await box(tank); check(exact(b.y, 18), 'dragged toward the rail it stops there', say(b)); await drag([[67, 28], [64, 28], [57 + n(4), 28]]); b = await box(tank); check(exact(b.x, 50), 'and at the battery', say(b));
    await drag([[52, 38], [52, 40], [52, 42 - n(6)]]); b = await box(tank); check(exact(b.y + b.d, 42), 'and so does an edge that is dragged', say(b)); for (let i = 0; i < 3; i++) await key('Control+z');
    const clear = await color([67, 24]); await drag([[67, 30], [67, 25], [67, 22]]); await key('Escape'); await sleep(60); const bad = await color([66, 16.5]), good = await color([72, 28]); check(bad[0] > bad[1] + 60 && /1 box/.test(await page.evaluate(() => document.querySelector('#uBad')?.textContent)) && good[0] > good[2], 'over the rail it turns red', `${bad.join()} | ${good.join()} | before ${clear.join()}`); await key('Control+z');

    // ---- what the model hides ----
    await look('plan', BODY); await tool('box'); await drag([[56, 22], [70, 30], [86, 46]]); b = last((await plan()).boxes); const cab = b.id; check(is(b, 56, 22, 30, 24, 0, 36, 1.5), 'a cabinet inside, drawn in the plan', say(b)); await page.fill('#bName', 'Cabinet'); await page.evaluate(() => document.activeElement.blur()); await done();
    const words = async () => (await said()).map(q => q[0]), width = '2\'-6"', near0 = [84, 26];
    for (const m of ['bottom', 'top']) {
      await look(m, BODY); await key('Escape'); const c1 = sum(await color(near0)), w1 = await words(), cap = await caption(); await click(near0); const sel = await page.evaluate(() => document.querySelector('#bName')?.value), c2 = sum(await color(near0)), w2 = await words(); await key('Escape'); await tick('#sSee'); const c3 = sum(await color(near0)), w3 = await words(), cap3 = await caption(); await tick('#sSee');
      check(c1 < c2 - 90 && c1 < c3 - 20 && w1.includes('Cabinet') && cap.endsWith('.  Dashed: hidden by the model') && !/Dashed/.test(cap3), `${m}: the cabinet inside is only an outline, with its name`, `${c1}, selected ${c2}, see-through ${c3} · ${cap}`);
      check(sel === 'Cabinet' && !w1.includes(width) && w2.includes(width) && w3.includes(width), `${m}: a click still selects it, and then it is drawn like any other, with its size`);
    }
    await look('bottom', BODY); const frameOf = [[53, 12], [70, 48], [97, 50]]; await drag(frameOf); const only = await h.panel(), one = await val('#bZ0'); await key('Escape'); await tick('#sSee'); await drag(frameOf); const both = await h.panel(); await key('Escape'); await tick('#sSee');
    check(!/items selected/.test(only) && one === `−1'-1"` && /2 items selected/.test(both), 'a box select takes only what isn\'t hidden, unless side views are see-through', `${only.slice(0, 50)} | ${both.slice(0, 40)}`);
    await look('top', BODY); await drag([[20, 8], [60, 40], [97, 52]]); const up = await h.panel(); await key('Escape'); check(!/items selected/.test(up) && /Side to side/.test(up), 'in Top only what is on the roof', up.slice(0, 60));

    // ---- without the roof, cut heights, saving ----
    const roofBox = () => page.evaluate(() => { const tri = document.querySelector('[data-out][aria-expanded="false"]'); if (tri) tri.click(); [...document.querySelectorAll('[data-g]')].find(e => /ROOF/i.test(e.closest('label').textContent)).click(); }); await roofBox(); await sleep(80); const open = sum(await color(near0)), cut = await val('#uTz'); check(cut === `4'-0"` && open > 300, 'with the roof hidden, you see what is inside, and the cut is the plan\'s', `${cut}, ${open}`); await roofBox();
    await tick('#uPic'); await h.field('#uTz', `30"`); const c30 = await lined(spots); check(c30 === 'edge' && / 2'-6" above the floor/.test(await caption()) && (await plan()).underlay.tz === 30, 'a typed height cuts there', `${c30} ${await caption()}`);
    await h.field('#uTz', 'abc'); check(/Could not read that/.test(await h.toast()) && await val('#uTz') === `2'-6"`, 'nonsense is refused', await h.toast()); await h.field('#uTz', ''); check((await plan()).underlay.tz === undefined && await val('#uTz') === `4'-11½"`, 'empty goes back to where the app puts it'); await key('Control+z'); check((await plan()).underlay.tz === 30, 'and Undo works');
    await h.field('#uBz', `-10"`); await look('bottom', BODY); const c10 = await lined({ rail: [65, 14], battery: [40, 30], wheel: [17, 6] }); check(c10 === 'rail wheel' && / 10" below the floor/.test(await caption()), 'also below the floor', `${c10} ${await caption()}`);
    await h.field('#uFloor', `16"`); await k.click1('#flPlace'); const u = (await plan()).underlay; check(exact(u.tz, 29) && exact(u.bz, -11), 'setting the floor keeps both where they are in the model', `${u.tz} ${u.bz}`); await key('Control+z');
    await h.field('#uBz', `0`); check(/at the height of the floor/.test(await caption()), 'a cut right at the floor says so', await caption()); await h.field('#uBz', '');

    // ---- wires on the roof and under the frame ----
    await tool('select'); await key('Escape'); await key('e'); const pick = (what, v) => k.click1(`#wireBox [data-${what}="${v}"]`), way = w => w.pts.map(p => [p.x, p.y, p.z].map(r2).join()).join(' > '), wire = async (...l) => { for (const p of [...l, last(l)]) await click(p); return last((await plan()).wires); };
    await look('bottom', BODY); await pick('sys', '12'); const u1 = await wire([4, 36], [26, 36]), u2 = await wire([4, 34], [4, 50]); check(way(u1) === '4,36,-1.5 > 26,36,-1.5' && way(u2) === '4,34,-1.5 > 4,34,-11.5 > 4,50,-11.5', 'under the floor a wire lies against it, and across a rail it goes under that; the same spot twice ends it there too', `${way(u1)} | ${way(u2)}`);
    await look('top', BODY); const o1 = await wire([4, 8], [26, 8]); check(way(o1) === '4,8,61.5 > 26,8,61.5', 'on the roof it lies on the roof', way(o1)); const o2 = await wire([70, 50], [98, 50], [98, 10]); check(way(o2) === '70,50,61.5 > 70,50,66.5 > 98,50,66.5 > 98,10,66.5', 'and goes over a vent there, not through it', way(o2)); await key('Escape'); await tool('select'); await key('Escape');
    const share = async () => [await h.drawn([6, 36], [24, 36], LIME), await h.drawn([6, 8], [24, 8], LIME)], st = await share(); await look('bottom', BODY); const sb = await share(), dashes = v => v > 0.3 && v < 0.85; check(dashes(st[0]) && st[1] > 0.88 && sb[0] > 0.88 && dashes(sb[1]), 'what the model hides of them is dashed', `above ${st}, below ${sb}`);

    // ---- on paper ----
    await tick('#uPic'); const strokes = pdf => { const s = pdf.strokes.filter(q => near(q.w, 0.825, 0.01)), xs = s.flatMap(q => [q.a[0], q.b[0]]), ys = s.flatMap(q => [q.a[1], q.b[1]]); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)].map(v => v * 24 / 72); };   // at ½" = 1'-0"
    for (const m of ['top', 'bottom']) {
      await look(m, BODY); await menuClick(app, 'File', 'Export PDF…'); await page.waitForSelector('#pPrev svg', { timeout: 10000 }); await page.evaluate(() => { for (const [id, v] of [['#pPaper', 'letter'], ['#pOrient', 'land'], ['#pScale', '1/2']]) { const e = document.querySelector(id); e.value = v; e.dispatchEvent(new Event('change')); } });
      const svg = await page.evaluate(() => { const d = document.querySelector('#pPrev'); return { t: d.textContent, dash: (d.innerHTML.match(/stroke-dasharray="6[ ,]4"/g) || []).length }; }), out = path.join(dir, m + '.pdf'); await stubDialogs(app, { save: out }); await k.click1('#pSave'); await page.waitForFunction(() => getComputedStyle(document.querySelector('#modal')).display === 'none', null, { timeout: 15000 });
      const e = strokes(readPdf(fs.readFileSync(out))); check(near(e[0], 100, 0.05) && near(e[1], 60, 0.05) && /Cabinet/.test(svg.t) && svg.dash > 0 && !/Lines: |Faint/.test(svg.t) && svg.t.includes(m === 'top' ? 'Top view' : 'Bottom view'), `${m}: on paper the model is exactly to scale, and what it hides is dashed there too`, `${e.map(v => v.toFixed(2)).join(' × ')}, ${svg.dash} dashed, ${svg.t.slice(0, 160)}`);
    }
    await stubDialogs(app, { save: saved, open: saved, ask: 'discard' }); await menuClick(app, 'File', 'Save as…'); await page.waitForFunction(() => document.title.startsWith('Framed.fplan —'), null, { timeout: 10000 }); const file = JSON.parse(fs.readFileSync(saved, 'utf8')); check(file.underlay.tz === 30 && file.underlay.bz === undefined, 'a typed cut is saved with the plan', `${file.underlay.tz} ${file.underlay.bz}`);
    fs.writeFileSync(saved, JSON.stringify({ ...file, underlay: { ...file.underlay, tz: '<img src=x onerror="window.pwned=1">', bz: 'x' } })); await menuClick(app, 'File', 'New'); await page.waitForFunction(() => /^Untitled/.test(document.title), null, { timeout: 8000 }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(() => document.title.startsWith('Framed.fplan'), null, { timeout: 15000 }); await shapesRead(page); await look('top', BODY); check(await val('#uTz') === `4'-11½"` && await val('#uBz') === '−2½"' && await page.evaluate(() => !window.pwned), 'a damaged one is ignored', `${await val('#uTz')} ${await val('#uBz')}`);
    // Hidden model: the two views go on without it.
    await tick('#uShow'); await look('bottom', { x0: 4, x1: 98, y0: 8, y1: 50 }); check(!/Lines: /.test(await caption()) && sum(await color(near0)) > 300, 'with the model hidden there is nothing in front of what is inside', `${await caption()} ${sum(await color(near0))}`); await tick('#uShow');
    check(!errors.length, 'no page errors', errors.join(' | '));
  } catch (e) { check(false, 'the test ran to its end', String(e.stack || e)); } finally { await h.stop(); }
}

export async function levelslines() {
  console.log('\nWiring, water and weight in Top and Bottom');
  const dir = tempDir('fps-levelslines-'), h = await start(dir), { page, errors, k, plan, key, tool, click, drag, drawn, look, said } = h;
  const pick = (what, v) => k.click1(`#wireBox [data-${what}="${v}"]`), text = s => page.evaluate(s => document.querySelector(s)?.textContent.replace(/\s+/g, ' ') ?? '', s), r1 = v => Math.round(v * 100) / 100 + 0, way = w => (w ? w.pts.map(p => [p.x, p.y, p.z].map(r1).join()).join(' > ') : 'none'), goes = (w, s) => way(w) === s;
  const wires = async () => (await plan()).wires || [], pipes = async () => (await plan()).pipes || [], devs = async kind => ((await plan()).devices || []).filter(d => d.kind === kind);
  const walls = [W('n', 0, 0, 240, 0), W('e', 240, 0, 240, 160), W('s', 240, 160, 0, 160), W('w', 0, 160, 0, 0)], N = (id, x, y, w, d, z0, z1, label) => B(id, x, y, w, d, z0, z1, { label });
  const ROOM = { walls, settings: { showGrid: false }, boxes: [N('p1', 20, 20, 40, 60, 98, 100, 'Solar panel 1'), N('p2', 90, 20, 40, 60, 98, 100, 'Solar panel 2'), N('ct', 150, 30, 12, 8, 24, 40, 'Solar controller'), N('bat', 200, 100, 20, 20, 0, 12, 'Batteries'), N('fr', 20, 114, 24, 24, 0, 60, 'Fridge'), N('gr', 100, 100, 30, 30, -14, -4, 'Gray water tank'), N('sh', 156, 114, 32, 32, 0, 78, 'Shower')] };
  try {
    // ---- wires: on the roof, and under the floor ----
    await h.open(ROOM); await look('top', HOUSE); await key('e'); check(/Runs along.*Roof.*Height/.test(await text('#wireBox')) && !/Ceiling/.test(await text('#wireBox')), 'in Top a wire runs on the roof', (await text('#wireBox')).slice(0, 200));
    await pick('sys', 'pv'); await click([40, 50]); await click([110, 50]); let w = last(await wires()); check(goes(w, '40,50,98 > 110,50,98') && w.a.id === 'p1' && w.b.id === 'p2', 'from panel to panel it stays up there', way(w));
    await click([110, 50]); await click([156, 34]); w = last(await wires()); check(w.a.id === 'p2' && w.b.id === 'ct' && way(w).startsWith('110,50,98 > 110,50,96 >') && way(w).endsWith('156,34,96 > 156,34,40') && w.pts.slice(1, -1).every(p => exact(p.z, 96)), 'and to the controller under the roof it runs over the walls', way(w));
    await pick('sys', '12'); await click([30, 90]); await click([90, 90]); await click([90, 90]); w = last(await wires()); check(goes(w, '30,90,96 > 90,90,96'), 'a loose one too', way(w));
    await look('bottom', HOUSE); check(/Runs along.*Under floor.*Height/.test(await text('#wireBox')), 'in Bottom it runs under the floor'); await click([140, 150]); await click([60, 150]); await click([60, 150]); w = last(await wires()); check(goes(w, '140,150,-0.5 > 60,150,-0.5'), 'right under it', way(w));
    await click([210, 110]); await click([32, 126]); w = last(await wires()); check(w.a.id === 'bat' && w.b.id === 'fr' && way(w).startsWith('210,110,0 > 210,110,-0.5 >') && way(w).endsWith('32,126,-0.5 > 32,126,0') && w.pts.slice(1, -1).every(p => exact(p.z, -0.5)), 'between two things inside it goes down through the floor, along under it, and up again', way(w)); const long = w.id;
    await pick('run', 'at'); await h.field('#wrAt', '-6"'); await click([140, 90]); await click([190, 90]); await click([190, 90]); w = last(await wires()); check(goes(w, '140,90,-6 > 190,90,-6'), 'or at a height that was typed', way(w)); await key('Escape'); await tool('select'); await key('Escape');
    const under = [[136, 150], [64, 150]], over = [[34, 90], [86, 90]], b1 = await drawn(...under, LIME), b2 = await drawn(...over, LIME); await look('top', HOUSE); const t1 = await drawn(...under, LIME), t2 = await drawn(...over, LIME);
    check(b1 > 0.93 && t2 > 0.93 && b2 > 0.3 && b2 < 0.85 && t1 > 0.3 && t1 < 0.85, 'what is on the other side is dashed: from below what is over the floor, from above what is under it', `below ${b1} ${b2}, above ${t1} ${t2}`);

    // ---- changing them ----
    await look('bottom', HOUSE); await click([100, 150]); check(/Nothing is connected|From|Length/.test(await h.panel()) && !/Nothing selected/.test(await h.panel()), 'a click selects a wire', (await h.panel()).slice(0, 80)); await drag([[120, 150], [120, 146], [120, 142]]); w = (await wires()).find(x => x.n === 4); check(goes(w, '140,142,-0.5 > 60,142,-0.5'), 'dragging it moves it under the floor', way(w));
    await drag([[60, 142], [64, 142], [72, 142]]); w = (await wires()).find(x => x.n === 4); check(goes(w, '140,142,-0.5 > 72,142,-0.5'), 'so does its end', way(w)); await key('ArrowUp'); w = (await wires()).find(x => x.n === 4); check(goes(w, '140,143,-0.5 > 72,143,-0.5'), 'and the arrow keys, the way they point', way(w)); await key('Escape');
    await click([32, 118]); check(await page.evaluate(() => document.querySelector('#bName').value) === 'Fridge', 'a click on a box takes that'); await drag([[28, 118], [40, 100], [58, 98]]); w = (await wires()).find(x => x.id === long); check(w.b.id === 'fr' && exact(last(w.pts).x, 62) && exact(last(w.pts).y, 106) && (await h.box('fr')).z0 === 0, 'and a box that is moved takes its wire along', way(w)); await key('Control+z');

    // ---- devices land where they do in the plan ----
    const at = {}; for (const m of ['plan', 'top', 'bottom']) { await h.open(ROOM); await look(m, HOUSE); await key('e'); for (const [kind, p] of [['outlet', [140, 3]], ['light', [70, 90]], ['switch', [236, 60]], ['outlet', [20, 126]]]) { await pick('kind', kind); await click(p); } at[m] = (await plan()).devices.map(d => [d.kind, r1(d.x), r1(d.y), r1(d.z), d.on || ''].join()).join(' '); await key('Escape'); await key('Escape'); }
    check(at.plan.split(' ').length === 4 && at.top === at.plan && at.bottom === at.plan, 'outlets, lights and switches land where they do in the plan', JSON.stringify(at));

    // ---- pipes ----
    await h.open(ROOM); await look('bottom', HOUSE); await key('p'); await pick('sys', 'drain'); await click([172, 130]); await click([115, 115]); let p = last(await pipes()); const looks = () => page.evaluate(() => [...document.querySelectorAll('#waterBox [data-look]')].map(b => b.textContent.replace(/\s+/g, ' ')).join(' | '));
    check(p && p.a.id === 'sh' && p.b.id === 'gr' && p.pts[0].z === 0 && p.pts.slice(1).every(q => q.z < 0) && !/Drain/.test(await looks()), 'a drain goes from the shower through the floor, and under it to the tank, with enough slope', `${way(p)} · ${await looks()}`);
    await pick('sys', 'duct'); await look('top', HOUSE); await click([30, 90]); await click([90, 90]); await click([90, 90]); p = last(await pipes()); check(p.sys === 'duct' && p.pts.every(q => q.z > 97 && q.z < 102), 'a duct in Top lies on the roof with its outside', way(p)); await key('Escape'); await tool('select'); await key('Escape');

    // ---- where nobody may drill, seen from below ----
    await h.open(ROOM); await look('bottom', HOUSE); await key('e'); await pick('kind', 'zone'); check(/drag a rectangle over the part of the floor/.test(await h.hint()), 'areas can be marked in Bottom', await h.hint()); const area = async () => { const z = (await plan()).zones || []; return z.map(q => [q.x, q.y, q.w, q.d].map(r1).join()).join(' '); };
    await drag([[190, 90], [200, 100], [230, 130]]); check(await area() === '190,90,40,40', 'they land where they are drawn', await area()); await pick('kind', 'wire'); await click([210, 110]); await click([32, 126]); check(/Don’t drill|drill/.test(await text('#elecBox')), 'a wire that goes through the floor there is mentioned', (await text('#elecBox')).slice(0, 220)); await key('Escape'); await tool('select'); await key('Escape');
    check(await drawn([190, 126], [60, 126], [248, 113, 113]) > 0.8 || await drawn([200, 110], [60, 110], [248, 113, 113]) > 0.8, 'and red'); await click([210, 90]); check(/drilling is dangerous/.test(await h.panel()), 'its outline selects an area', (await h.panel()).slice(0, 80));
    await drag([[210, 90], [205, 85], [180, 70]]); check(await area() === '160,70,40,40', 'it can be dragged', await area()); await drag([[160, 70], [164, 72], [170, 85]]); check(await area() === '170,85,30,25', 'and its corners too', await area()); await key('ArrowUp'); await key('ArrowLeft'); check(await area() === '169,86,30,25', 'the arrow keys move it the way they point', await area());
    await key('Control+c'); await h.hover([60, 60]); await key('Control+v'); check(await area() === '169,86,30,25 45,47.5,30,25', 'a copy lands at the pointer', await area()); await key('Delete'); check(await area() === '169,86,30,25', 'and can be deleted'); await sleep(900);
    await look('top', HOUSE); await key('Escape'); await click([184, 86]); check(/Nothing selected/.test(await h.panel()), 'they aren\'t in Top'); await key('e'); await pick('kind', 'zone'); check(/switch to Plan or Bottom/.test(await h.hint()), 'where the hint says so', await h.hint()); await key('Escape'); await tool('select');

    // ---- weight ----
    const CAR = { sides: { front: 'left', back: 'right', left: 'front', right: 'back' }, load: { front: 4000, rear: 3000, gross: 9000, maxFront: 4400, maxRear: 4000, track: 64, axles: { a: 'x', p: [40, 200], z: -10 } } };
    await h.open({ ...ROOM, ...CAR, boxes: [B('f', 68, 94, 24, 24, 0, 40, { label: 'Fridge', lbs: 200 })] }); const labels = async () => { const l = await said(), y = t => l.find(q => q[0].startsWith(t))?.[2], x = t => l.find(q => q[0].startsWith(t))?.[1]; return { l: l.map(q => q[0]), y, x }; };
    await look('top', HOUSE); const tp = await labels(); await look('bottom', HOUSE); const bt = await labels();
    check([tp, bt].every(q => q.l.some(t => /^Front axle 4,150 lb of 4,400 lb/.test(t)) && q.l.some(t => /^Rear axle 3,050 lb of 4,000 lb/.test(t)) && q.l.includes('Balance point')), 'the axles show what stands on them, also from above and below', tp.l.filter(t => /axle|wheel|Balance/.test(t)).join(' | '));
    check(tp.x('Front') < tp.x('Back') && tp.y('Left wheel') > tp.y('Right wheel') && bt.y('Left wheel') < bt.y('Right wheel') && tp.y('Left') > tp.y('Right') && bt.y('Left') < bt.y('Right'), 'the front is on the left, and the vehicle\'s left side is at the bottom from above and at the top from below');
    await k.click1('#ldAdd'); let m1 = last(await devs('load')); await look('bottom', HOUSE); await drag([[m1.x, m1.y], [m1.x + 5, m1.y + 5], [m1.x + 20, m1.y - 30]]); let m2 = last(await devs('load')); check(near(m2.x - m1.x, 20) && near(m2.y - m1.y, -30) && exact(m2.z, m1.z), 'a weight can be dragged there', `${r1(m1.x)},${r1(m1.y)},${r1(m1.z)} > ${r1(m2.x)},${r1(m2.y)},${r1(m2.z)}`);
    await k.click1('#ldAxles'); check(await page.evaluate(() => ['front', 'back', 'left', 'right'].includes(document.querySelector('#views .active').dataset.mode)), 'setting the axles goes to a side view, where the wheels show'); await key('Escape');
    check(!errors.length, 'no page errors', errors.join(' | '));
  } catch (e) { check(false, 'the test ran to its end', String(e.stack || e)); } finally { await h.stop(); }
}
