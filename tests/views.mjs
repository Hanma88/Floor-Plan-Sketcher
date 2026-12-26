// The plan's tools in the side views: Measure, Text, drawing boxes, catching on the model, the floor and other
// boxes, selecting several items and moving them, and the slice through the model that follows the selected box.
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, shapesRead, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, RIBBED } from './stepfixture.mjs';

const near = (a, b, tol = 0.15) => Math.abs(a - b) <= tol, exact = (a, b) => Math.abs(a - b) < 1e-3, r2 = v => Math.round(v * 100) / 100;
const last = a => a[a.length - 1];
const say = b => b && `x ${r2(b.x)}, y ${r2(b.y)}, ${r2(b.w)}" × ${r2(b.d)}", ${r2(b.z0)} to ${r2(b.z1)}`;

export function kit(page) {
  let size = null, box = null;
  const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher')));
  const click1 = s => page.evaluate(s => document.querySelector(s).click(), s);
  // Point the test at a view: b is what Fit shows (x0, x1 across; z0, z1 up; in the plan y down).
  const view = async (m, b) => {
    await page.waitForFunction(() => { const c = document.querySelector('#cv'); return Math.abs(c.height / devicePixelRatio - c.getBoundingClientRect().height) < 1; }, null, { polling: 50, timeout: 15000 });
    await click1(`#views button[data-mode="${m}"]`); await click1('#fitBtn'); box = b;
    size = await page.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(); return [r.width, r.height]; });
  };
  const scale = () => Math.min((size[0] - 180) / (box.x1 - box.x0), (size[1] - 180) / (box.z1 - box.z0));
  const px = ([h, z]) => [size[0] / 2 + (h - (box.x0 + box.x1) / 2) * scale(), size[1] / 2 - (z - (box.z0 + box.z1) / 2) * scale()];
  const send = (list, o = {}) => page.evaluate(([list, o]) => {
    const cv = document.querySelector('#cv'), r = cv.getBoundingClientRect();
    for (const [type, x, y] of list) cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + x, clientY: r.top + y, shiftKey: !!o.shift }));
  }, [list, o]);
  const click = (p, o) => { const q = px(p); return send([['pointermove', ...q], ['pointerdown', ...q], ['pointerup', ...q]], o); };
  const drag = (pts, o) => { const q = pts.map(px); return send([['pointermove', ...q[0]], ['pointerdown', ...q[0]], ...q.slice(1).map(p => ['pointermove', ...p]), ['pointerup', ...last(q)]], o); };
  const hold = async (p, to) => { const q = px(p); await send([['pointermove', ...q], ['pointerdown', ...q]]); await sleep(650); const e = to ? px(to) : q; await send([...(to ? [['pointermove', ...e]] : []), ['pointerup', ...e]]); };
  return { plan, click1, view, click, drag, hold, tool: t => click1(`[data-tool="${t}"]`), n: v => v / scale(), key: k => page.keyboard.press(k), px,
    panel: () => page.evaluate(() => document.querySelector('#selPanel').textContent.replace(/\s+/g, ' ')), toast: () => page.evaluate(() => document.querySelector('#toast').textContent),
    hint: () => page.evaluate(() => document.querySelector('#hint').textContent),
    // Is something drawn in this color within 5 px of a point?
    has: (p, rgb) => page.evaluate(([[x, y], rgb]) => { const c = document.querySelector('#cv'), k = devicePixelRatio, d = c.getContext('2d').getImageData((x - 5) * k, (y - 5) * k, 11 * k, 11 * k).data; for (let i = 0; i < d.length; i += 4) if (rgb.every((v, j) => Math.abs(d[i + j] - v) < 30)) return true; return false; }, [px(p), rgb]) };
}
const BLUE = [147, 197, 253];   // measurements drawn by hand
const FRONT = { x0: 0, x1: 100, z0: 0, z1: 76 };

export async function views() {
  console.log('\nThe plan\'s tools in the side views');
  const dir = tempDir('fps-views-'), van = path.join(dir, 'ribbed.stp'), saved = path.join(dir, 'Views.fplan'), house = path.join(dir, 'House.fplan');
  fs.writeFileSync(van, makeStep(RIBBED));
  const { app, page, errors } = await launch();
  try {
    const k = kit(page), { plan, click, drag, tool, key, n } = k;
    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, van);
    await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 });
    await k.click1('#stGo'); await page.waitForSelector('.sideGrid', { timeout: 60000 }); await k.click1('#mClose');
    await k.view('front', FRONT);
    const off = await page.evaluate(() => [...document.querySelectorAll('#tools button')].filter(b => b.disabled).map(b => b.dataset.tool).join(' '));
    check(off === 'wall fill', 'every tool except Wall and Fill works in a side view', `off: ${off}`);

    // ---- Measure ---- the floor sheet's top is at 15", the roof's underside at 75"
    await tool('dim'); await click([62, 15 + n(4)]); await click([62 + n(5), 75 - n(5)]); await click([70, 40]);
    let d = last((await plan()).dims);
    check(d && d.view === 'front' && exact(Math.abs(d.a.y - d.b.y), 60) && exact(d.a.x, d.b.x), 'Measure: floor to roof catches both surfaces, straight up: exactly 5\'-0"', d && `${-d.a.y} to ${-d.b.y}`);
    check(await k.has([70, 25], BLUE), 'it shows in the view it was made in');
    await k.view('back', { ...FRONT, x0: -100, x1: 0 }); const inBack = await k.has([-70, 25], BLUE);
    await k.view('plan', { x0: 0, x1: 100, z0: -60, z1: 0 });
    check(!inBack && (await plan()).dims.length === 1 && !(await k.has([62, -15], BLUE)) && !(await k.has([70, -40], BLUE)), 'and in no other view');
    await key('Control+a'); check(/Nothing selected/.test(await k.panel()), 'Select all in the plan leaves it out', await k.panel());
    await k.view('front', FRONT);
    await menuClick(app, 'File', 'Export PDF…'); await page.waitForSelector('#pPrev svg', { timeout: 10000 });
    check(/5'-0"/.test(await page.evaluate(() => document.querySelector('#pPrev').textContent)), 'the PDF of that view has it');
    await page.evaluate(() => { document.querySelector('#modal').style.display = 'none'; });
    await tool('select'); await click([70, 30]); check(/Measures\s*5'-0"/.test(await k.panel()), 'it can be selected', await k.panel());
    await drag([[70, 30], [74, 30], [80, 30]]); d = last((await plan()).dims); check(near(Math.abs(d.off), 18), 'dragging moves its line', r2(d.off));
    await key('f'); const f = last((await plan()).dims).off; check(exact(f, -d.off), 'F flips it'); await key('Control+z');
    await key('Escape'); await click([80, 30]); await k.view('plan', { x0: 0, x1: 100, z0: -60, z1: 0 }); check(/Nothing selected/.test(await k.panel()), 'it doesn\'t stay selected in a view where it can\'t be seen');
    await k.view('front', FRONT); await tool('select'); await click([80, 30]); await key('Delete'); check(!(await plan()).dims.length, 'Delete removes it');

    // ---- Text ----
    await tool('label'); await click([50, 50]); await sleep(60); await page.keyboard.type('Bed'); await key('Enter');
    let l = last((await plan()).labels); check(l && l.view === 'front' && near(l.x, 50) && near(l.y, -50) && l.text === 'Bed', 'Text goes where it was clicked, in this view');
    await tool('select'); await drag([[50, 50], [54, 50], [58.3, 44.2]]); l = last((await plan()).labels); check(near(l.x, 58.3) && near(l.y, -44.2), 'it can be dragged', `${r2(l.x)}, ${r2(-l.y)}`);
    await page.evaluate(([x, y]) => { const c = document.querySelector('#cv'), r = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: r.left + x, clientY: r.top + y })); }, k.px([l.x, -l.y]));
    await sleep(60); await page.keyboard.press('Control+a'); await page.keyboard.type('Upper bed'); await key('Enter');
    check((await plan()).labels.length === 1 && last((await plan()).labels).text === 'Upper bed', 'double-click edits it');
    await key('Escape'); await key('Control+a'); check(/^(?!.*Nothing)/.test(await k.panel()) && /Bed|Text/.test(await k.panel()), 'Select all picks it here'); await key('Delete');

    // ---- Box ---- nothing selected: 24" deep around the section line (y = 30)
    await tool('box'); check(/2 feet deep, where this view slices the model/.test(await k.hint()), 'the hint says how deep a new box will be', await k.hint());
    await drag([[31.3, 15 + n(5)], [40, 30], [45.6, 38.2]]);
    let b = last((await plan()).boxes);
    check(b && near(b.x, 31.3) && near(b.w, 14.3, 0.3) && exact(b.z0, 15) && near(b.z1, 38.2) && exact(b.y, 18) && exact(b.d, 24), 'Box: drawn in place, standing on the floor sheet, 24" deep at the section line', say(b)); check(/^Box added, 2 feet deep, where this view slices the model\. Change that in Plan\.$/.test(await k.toast()), 'and it says so', await k.toast());
    const first = b.id;
    await tool('box'); await page.evaluate(() => { const e = document.querySelector('#bD'); e.value = '10"'; e.dispatchEvent(new Event('change', { bubbles: true })); });
    check(/as deep as the selected box/.test(await k.hint()), 'with a box selected the hint says it copies that one');
    await drag([[60, 50], [66, 60], [80.4, 75 - n(6)]]);
    b = last((await plan()).boxes);
    check(b && exact(b.y, 18) && exact(b.d, 10) && exact(b.z1, 75), 'the next box has the depth and position of the selected one, and its top catches on the roof', say(b));
    const second = b.id, get = async id => (await plan()).boxes.find(q => q.id === id);

    // ---- catching ----
    await tool('select'); await drag([[70, 62], [70, 60], [70, 55]]); b = await get(second); const h = b.z1 - b.z0;
    await drag([[70, 55], [70, 58], [70, 62 + n(5)]]); b = await get(second);
    check(exact(b.z1, 75) && exact(b.z1 - b.z0, h) && exact(b.x, 60), 'moved up, a box stops under the roof', say(b));
    await drag([[70, 75], [70, 70], [70, 63.4]]); b = await get(second); check(near(b.z1, 63.4), 'its top edge drags to any height', say(b));
    await drag([[70, b.z1], [70, 70], [70, 75 + n(6)]]); b = await get(second); check(exact(b.z1, 75), 'and catches on the roof', say(b));
    // The slice goes through the middle of the selected box. At the rib (y 45–55) the ceiling is at 70".
    const GRAY = [141, 151, 166], rib = () => k.has([20, 70], GRAY), low = await rib();
    await k.view('left', { ...FRONT, x1: 60 }); await drag([[23, 60], [30, 60], [48, 60]]); b = await get(second);
    await k.view('front', FRONT); const mid = b.y + b.d / 2;
    check(!low && near(mid, 48, 1) && await rib(), 'the slice goes through the selected box: moved to the rib, it shows the rib\'s underside at 70"', `middle at y ${r2(mid)}`);
    await drag([[70, 60], [70, 55], [70, 50]]); await drag([[70, 50], [70, 53], [70, 50 + (70 - (await get(second)).z1) + n(5)]]);
    b = await get(second); check(exact(b.z1, 70), 'so a box moved up there stops at the rib', say(b));
    await key('Escape'); check(!(await rib()), 'with nothing selected the slice is back at the section line');

    // ---- against another box ----
    let a = await get(first); b = await get(second);
    const c0 = (b.z0 + b.z1) / 2, gap = b.x - (a.x + a.w);
    await drag([[b.x + 5, c0], [b.x, c0], [b.x + 5 - gap + n(6), c0]]); b = await get(second); a = await get(first);
    check(exact(b.x, a.x + a.w), 'a box moved sideways stops flush against the next one', `${r2(b.x)} and ${r2(a.x + a.w)}`);
    await page.evaluate(() => document.querySelector('#sSnap').click());
    const x0 = b.x; await drag([[b.x + 8, c0], [b.x + 12, c0], [b.x + 8 + n(9), c0]]); await drag([[b.x + 8 + n(9), c0], [b.x + 12, c0], [b.x + 8 + n(4), c0]]);
    b = await get(second); check(!exact(b.x, x0) && near(b.x - x0, n(4), n(1)), 'with "Snap to grid" off nothing catches', `${r2((b.x - x0) / n(1))} px away`);
    await page.evaluate(() => document.querySelector('#sSnap').click());

    // ---- two clicks instead of a drag, and leaving halfway ----
    const count = (await plan()).boxes.length; await tool('box'); await click([4, 30]); await click([9.7, 43.4]); b = last((await plan()).boxes);
    check((await plan()).boxes.length === count + 1 && near(b.x, 4) && near(b.w, 5.7) && near(b.z0, 30) && near(b.z1, 43.4), 'two clicks make a box too', say(b)); await key('Control+z');
    await tool('box'); await click([4, 30]); await k.view('back', { ...FRONT, x0: -100, x1: 0 }); await click([-9.7, 43.4]); check((await plan()).boxes.length === count, 'switching views drops a half-drawn box');
    await key('Escape'); await tool('select'); await k.view('front', FRONT);

    // ---- several at once ----
    await key('Escape'); a = await get(first); b = await get(second);
    const ca = [a.x + a.w / 2, (a.z0 + a.z1) / 2], cb = [b.x + b.w / 2 + 3, (b.z0 + b.z1) / 2];
    await click(ca); await click(cb, { shift: true });
    check(/2 items selected.*2 boxes/.test(await k.panel()) && /2 selected/.test(await k.hint()), 'Shift+click selects several', await k.hint());
    await drag([ca, [ca[0] - 5, ca[1]], [ca[0] - 11.3, ca[1] + n(2)]]);
    let a2 = await get(first), b2 = await get(second);
    check(near(a2.x - a.x, -11.3) && exact(a2.x - a.x, b2.x - b.x) && exact(a2.z0, a.z0) && exact(b2.z0, b.z0), 'dragging one moves both by the same amount', `${r2(a2.x - a.x)}, ${r2(b2.x - b.x)}`);
    await drag([[ca[0] - 11.3, ca[1]], [ca[0] - 11.3, ca[1] - 20], [ca[0] - 11.3, ca[1] - 40]]);
    a2 = await get(first); b2 = await get(second); check(exact(a2.z0, 0) && exact(b2.z0 - a2.z0, b.z0 - a.z0), 'moved down together they stop when the lowest one reaches the floor', `${r2(a2.z0)}, ${r2(b2.z0)}`);
    await key('Control+z'); await key('Control+z'); a2 = await get(first); check(exact(a2.x, a.x) && exact(a2.z0, a.z0), 'each move is one undo step');
    await key('Escape'); await drag([[2, 66], [50, 30], [98, 20]], { shift: true }); check(/2 items selected/.test(await k.panel()), 'Shift+drag selects what the rectangle touches', await k.panel());
    await key('Escape'); await drag([[2, 66], [50, 30], [98, 20]]); check(/2 items selected/.test(await k.panel()), 'so does just dragging', await k.panel());
    await k.hold([2, 66], [12, 60]); check(/2 items selected/.test(await k.panel()), 'press and hold, then drag, keeps the selection'); await key('Escape'); await click([ca[0] + 10, ca[1] - 6]);
    check(/Side to side/.test(await k.panel()) && exact((await get(first)).x, a.x), 'and moves the view', await k.panel()); await k.view('front', FRONT);
    await key('Escape'); await click(ca); await k.hold([b.x + b.w, cb[1]]); check(/2 items selected/.test(await k.panel()), 'press and hold on a box adds it, also on its edge', await k.panel());
    await key('Escape');

    // ---- the other views: left-right is mirrored in Back and Right ----
    for (const [m, fr, make] of [['back', { ...FRONT, x0: -100, x1: 0 }, q => [q.x, q.w, -40.2, -25.1]], ['left', { ...FRONT, x1: 60 }, q => [q.y, q.d, 25.1, 40.2]], ['right', { ...FRONT, x0: -60, x1: 0 }, q => [q.y, q.d, -40.2, -25.1]]]) {
      await k.view(m, fr); await key('Escape'); await tool('box'); const lo = m === 'back' ? -40.2 : m === 'left' ? 25.1 : -40.2;
      await drag([[lo, 45.3], [lo + 5, 50], [lo + 15.1, 58.6]]); const q = last((await plan()).boxes), [at, len] = make(q);
      check(near(at, 25.1) && near(len, 15.1, 0.3) && near(q.z0, 45.3) && near(q.z1, 58.6) && exact(m === 'back' ? q.d : q.w, 24), `${m}: a box lands where it was drawn`, say(q));
      await key('Control+z'); await tool('select');
    }

    // ---- below the floor, and setting the floor ----
    await k.view('front', FRONT); await tool('dim'); await click([62, 15 + n(4)]); await click([62, 75 - n(5)]); await click([70, 40]); await tool('select');
    const y0 = last((await plan()).dims).a.y;
    await page.evaluate(() => { const e = document.querySelector('#uFloor'); e.value = '15"'; e.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForSelector('#flPlace', { timeout: 5000 }); await k.click1('#flPlace');
    d = last((await plan()).dims); check(exact(d.a.y - y0, 15) && exact(Math.abs(d.a.y - d.b.y), 60), 'setting the floor keeps a measurement where it is in the model', `${r2(-y0)} to ${r2(-d.a.y)}`);
    const F2 = { ...FRONT, z0: -15, z1: 61 }; await k.view('front', F2); await key('Escape');
    await tool('box'); await drag([[84, 6], [88, 0], [94, -7]]); b = last((await plan()).boxes); check(exact(b.z0, 0), 'a box drawn from above stops at the floor', say(b)); await key('Control+z'); await key('Escape');
    await tool('box'); await drag([[84, -7.5], [88, -6], [94, -3.2]]); b = last((await plan()).boxes); check(near(b.z0, -7.5) && near(b.z1, -3.2), 'one started below the floor stays below it', say(b)); await key('Control+z');

    // ---- saving ----
    await stubDialogs(app, { save: saved, ask: 'discard', open: saved }); await menuClick(app, 'File', 'Save');
    await page.waitForFunction(() => /^Views\.fplan —/.test(document.title), null, { timeout: 8000 });
    const s1 = JSON.stringify((await plan()).dims); await menuClick(app, 'File', 'New'); await page.waitForFunction(() => /^Untitled/.test(document.title), null, { timeout: 8000 });
    await menuClick(app, 'File', 'Open…'); await page.waitForFunction(() => /^Views\.fplan —/.test(document.title), null, { timeout: 8000 }); await shapesRead(page);
    check(JSON.stringify((await plan()).dims) === s1 && /"view":"front"/.test(s1), 'side-view measurements are saved with the plan');

    // ---- without a model: a house seen from the front ----
    const wall = (id, ax, ay, bx, by) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 4, flip: false, hide: false });
    fs.writeFileSync(house, JSON.stringify({ v: 1, settings: { grid: 6, snap: true, wallHeight: 96, seeThrough: false }, walls: [wall('n', 0, 0, 200, 0), wall('e', 200, 0, 200, 120), wall('s', 200, 120, 0, 120), wall('w', 0, 120, 0, 0)],
      openings: [{ id: 'o', wallId: 's', kind: 'window', pos: 100, width: 40, sill: 40, head: 70 }], boxes: [{ id: 'k', x: 20, y: 130, w: 30, d: 20, z0: 0, z1: 36 }], dims: [], labels: [] }));
    await stubDialogs(app, { ask: 'discard', open: house }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(() => /^House/.test(document.title), null, { timeout: 8000 }); await shapesRead(page);
    await k.view('front', { x0: 0, x1: 200, z0: 0, z1: 96 }); await tool('box'); await drag([[70, 10], [75, 20], [90.4, 33]]);
    check(/behind something nearer/.test(await k.toast()) && last((await plan()).boxes).d === 24, 'a box that lands behind a wall says so', await k.toast()); await key('Control+z');
    await tool('select'); await drag([[4, 88], [100, 40], [190, 5]]);   // starts on the wall, which fills the view
    check(/2 items selected.*1 door\/window.*1 box/.test(await k.panel()) && !/wall/.test((await k.panel()).split('Drag any')[0]), 'box select leaves out a wall that is only partly inside', await k.panel());
    // The window (x 60–100 from the front, on a wall that ends at 200) and the box move together, and stop at the wall's end.
    const o0 = (await plan()).openings[0]; await drag([[35, 18], [60, 18], [77.3, 18]]);
    let p = await plan(); const moved = p.boxes[0].x - 20, slid = o0.pos - p.openings[0].pos;
    check(near(moved, 42.3, 0.6) && exact(moved, slid) && p.openings[0].sill === 40, 'a box and a window move together', `${r2(moved)}, ${r2(slid)}`);
    await drag([[77.3, 18], [120, 18], [190, 18]]); p = await plan(); check(exact(p.openings[0].pos, 0) && exact(p.boxes[0].x - 20, 100), 'and stop where the window reaches the end of its wall', `${r2(p.openings[0].pos)}, ${r2(p.boxes[0].x)}`);
    // Measuring between two things without a model: from the box's top to the window's sill.
    await key('Escape'); await tool('dim'); b = p.boxes[0];
    await click([b.x + 15, 36 + n(3)]); await click([b.x + 15, 96 - n(4)]); await click([b.x + 25, 60]); d = last((await plan()).dims);
    check(d && exact(Math.abs(d.a.y - d.b.y), 60) && exact(d.a.x, d.b.x), 'Measure catches on boxes and walls: counter to ceiling is exactly 5\'-0"', d && `${r2(-d.a.y)} to ${r2(-d.b.y)}`);
    check(errors.length === 0, 'no page errors', errors.join(' | '));
    await stubDialogs(app, { ask: 'discard' });
  } finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
