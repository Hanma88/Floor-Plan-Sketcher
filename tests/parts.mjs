// Parts of an imported model in the 3D view, with Select. parts: pointing at them, clicking, whole assemblies, a rectangle, deleting,
// the list that brings them back, and that a removed part is gone everywhere and stays gone. seethrough: making them transparent,
// clicking through them, that nothing but the look changes, and the switch that shows all of the model that way.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { check, launch, looks, shapesRead, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { camera } from './edit3d.mjs';
import { makeStep, SEATED } from './stepfixture.mjs';
import { onLine } from '../src/step/solids.js';

const BOX = (id, x, y, w, d, z0, z1) => ({ id, x, y, w, d, z0, z1 });
// The same model data as before assemblies were kept.
function withoutAssemblies(b64) {
  const u8 = zlib.inflateRawSync(Buffer.from(b64, 'base64')), jl = u8.readUInt32LE(8), pad = n => (n + 3) & ~3, head = JSON.parse(u8.subarray(12, 12 + jl).toString());
  delete head.asm; for (const i of head.inst) delete i.a;
  const j = Buffer.from(JSON.stringify(head)), out = Buffer.alloc(12 + pad(j.length)); u8.copy(out, 0, 0, 8); out.writeUInt32LE(j.length, 8); j.copy(out, 12);
  return zlib.deflateRawSync(Buffer.concat([out, u8.subarray(12 + pad(jl))])).toString('base64');
}
// Lines through random triangles: the quick search against trying every triangle.
function lines() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, items = [];
  for (let n = 0; n < 12; n++) {
    const at = [0, 1, 2].map(() => rnd() * 60), nt = 200, pos = new Float32Array(nt * 9), idx = Uint32Array.from({ length: nt * 3 }, (_, i) => i), bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let t = 0; t < nt; t++) { const c = at.map(v => v + rnd() * 20); for (let k = 0; k < 9; k++) pos[t * 9 + k] = c[k % 3] + rnd() * 12 - 6; }
    pos.forEach((v, i) => { bb[i % 3] = Math.min(bb[i % 3], v); bb[i % 3 + 3] = Math.max(bb[i % 3 + 3], v); }); items.push({ pos, idx, bb });
  }
  const slow = (o, d, ok) => items.map(it => {
    let best = Infinity; const P = it.pos;
    for (let t = 0; t < P.length; t += 9) {   // where the line meets the plane, then: on the same side of all three edges?
      const q = [0, 1, 2].map(k => [P[t + k * 3], P[t + k * 3 + 1], P[t + k * 3 + 2]]), sub = (a, b) => a.map((v, i) => v - b[i]), x = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const n = x(sub(q[1], q[0]), sub(q[2], q[0])), s = dot(sub(q[0], o), n) / dot(d, n); if (!(s > 0)) continue; const p = o.map((v, i) => v + d[i] * s);
      if ([0, 1, 2].every(k => dot(n, x(sub(q[(k + 1) % 3], q[k]), sub(p, q[k]))) >= 0) && ok(p) && s < best) best = s;
    }
    return { it, t: best };
  }).filter(h => h.t < Infinity).sort((a, b) => a.t - b.t);
  let bad = 0, hits = 0;
  for (let n = 0; n < 400; n++) {
    const o = [rnd() * 200 - 60, rnd() * 200 - 60, -50], to = [rnd() * 80, rnd() * 80, rnd() * 80], d = n % 20 ? to.map((v, i) => v - o[i]) : [0, 0, 1], ok = n % 2 ? p => p[0] < 40 : () => true; if (!(n % 20)) { o[0] = to[0]; o[1] = to[1]; }
    const a = onLine(items, o, d, ok), b = slow(o, d, ok); hits += b.length;
    if (a.length !== b.length || a.some((h, i) => h.it !== b[i].it || Math.abs(h.t - b[i].t) > 1e-4)) bad++;
  }
  check(!bad && hits > 300, '400 lines through 2,400 triangles find the same parts, in the same order, as trying each triangle', `${hits} hits, ${bad} different`);
}

// The app with the vehicle in it, and what both suites use. Its walls are at y 0 to 1 and 59 to 60, the seats at x 10 to 30 and 60 to 80 (y 20
// to 40), a bulkhead at x 45 to 47; there is no roof. Heights are from the top of the floor panel. The camera looks from the front and above.
const CUSHION = [20, 30, 16], BACK = [14, 40, 29], LEG = [20, 37, 7], FLOOR = [38, 50, 0], BULK = [46, 59, 24], WALL = [30, 60, 20], SKY = [300, 300, 0], SEAT2 = [70, 30, 16];
const INBOX = [86.5, 44.5, 30], END = [99, 60, 45];   // on top of the box of the tests, beside the dot in its middle; the end of the wall, with nothing behind it
async function rig() {
  const dir = tempDir('fps-parts-'), van = path.join(dir, 'seated.stp'), base = path.join(dir, 'Base.fplan'); fs.writeFileSync(van, makeStep(SEATED));
  const { app, page, errors } = await launch(), end = async () => { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
  try {
    const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher'))), source = async () => (await plan()).underlay.sources[0], click1 = s => page.evaluate(s => document.querySelector(s).click(), s);
    // Hidden windows draw one frame a second, and after a key with Ctrl the view may still be moving: these frames run right away. (So
    // whatever waits in the page has to look every few milliseconds, not every frame.)
    await page.evaluate(() => { let t = performance.now(), q = []; window.requestAnimationFrame = f => q.push(f); window.__frames = () => { for (let i = 0; i < 60 && q.length; i++) { t += 1000 / 60; const l = q; q = []; for (const f of l) f(t); } }; }); const key = async k => { await page.keyboard.press(k); await page.evaluate(() => window.__frames()); };
    const text = s => page.evaluate(s => { const e = document.querySelector(s); return e && e.offsetParent !== null ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }, s), all = s => page.evaluate(s => [...document.querySelectorAll(s)].map(e => e.textContent.replace(/\s+/g, ' ').trim()), s);
    const kept = async s => (await all(s))[0] || '', listed = k => kept(`[data-list="${k}"]`), names = k => all(`[data-list="${k}"] .stName`);   // what the Imported and the Layout panel say, also while they are closed
    const field = (s, v) => page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [s, v]), toast = () => page.evaluate(() => document.querySelector('#toast').textContent);
    const send = (list, o = {}) => page.evaluate(([list, o]) => { const cv = document.querySelector('#cv3'), r = cv.getBoundingClientRect(); cv.setPointerCapture = () => {}; for (const [type, x, y] of list) cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: o.touch ? 'touch' : 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : o.button || 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + x, clientY: r.top + y, shiftKey: !!o.shift, ctrlKey: !!o.ctrl })); return cv.style.cursor; }, [list, o]);
    const VAN = { x0: 0, x1: 100, y0: 0, y1: 60, h: 50 }; let px; const mode = m => click1('#views button[data-mode="' + m + '"]'), in3D = () => page.waitForFunction(() => { const c = document.querySelector('#cv3'); return c && c.style.display === 'block'; }, null, { timeout: 15000, polling: 50 });
    const see = async () => { if (await page.evaluate(() => document.querySelector('#views .active').dataset.mode) !== '3d') await mode('3d'); await in3D(); await click1('#fitBtn'); px = camera(await page.evaluate(() => { const r = document.querySelector('#cv3').getBoundingClientRect(); return [r.width, r.height]; }), VAN); };
    const click = (p, o) => { const q = px(p); return send([['pointermove', ...q], ['pointerdown', ...q], ['pointerup', ...q]], o); }, hover = async p => { const c = await send([['pointermove', ...px(p)]]); return (await text('#partTip')) + '|' + c; }, leave = () => page.evaluate(() => { document.querySelector('#cv3').dispatchEvent(new PointerEvent('pointerleave')); });
    const dragPx = (p, q, o) => send([['pointermove', ...p], ['pointerdown', ...p], ...[.25, .5, .75, 1].map(t => ['pointermove', p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]), ['pointerup', ...q]], o), drag = (a, b, o) => dragPx(px(a), px(b), o);
    // The corners of a rectangle on the picture around a block [x0, y0, z0, x1, y1, z1].
    const round = (b, m = 5) => { const q = [0, 1, 2, 3, 4, 5, 6, 7].map(i => px([b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]])), x = q.map(p => p[0]), y = q.map(p => p[1]); return [[Math.min(...x) - m, Math.min(...y) - m], [Math.max(...x) + m, Math.max(...y) + m]]; };
    const pixel = (p, s = '#cv3') => page.evaluate(([[x, y], s]) => { const c = document.querySelector(s), k = document.querySelector('#cv3').width / document.querySelector('#cv3').getBoundingClientRect().width, t = document.createElement('canvas'); t.width = t.height = 1; const g = t.getContext('2d'); g.drawImage(c, Math.round(x * k), Math.round(y * k), 1, 1, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); }, [px(p), s]);
    const isBlue = async (p, s) => { const [r, , b] = await pixel(p, s); return b - r > 60; }, green = async (p, s) => { const [r, g, b] = await pixel(p, s); return Math.round(g - (r + b) / 2); }, flat = () => page.evaluate(() => document.querySelector('#cv').toDataURL());
    let count = 0; const open = async (o, wait = '#uFy') => { const name = 'P' + ++count, f = path.join(dir, name + '.fplan'); fs.writeFileSync(f, JSON.stringify(o)); await stubDialogs(app, { open: f, ask: 'discard' }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(t => document.title.startsWith(t), name + '.fplan', { timeout: 8000, polling: 50 }); await shapesRead(page); if (wait) await page.waitForSelector(wait, { state: 'attached', timeout: 8000 }); await sleep(60); };
    const name = () => text('#partBox .partName'), up = () => all('#partBox .partUp button'),   // (nothing is left in the panel while it is hidden)
      groups = async () => { await page.evaluate(() => document.querySelector('[data-out][aria-expanded="false"]')?.click()); return (await all('#stepBox .row.sub label.cb')).join(); }, isBox = () => page.evaluate(() => !!document.querySelector('#bZ1'));
    // What more clicks at a spot select, one after the other, until it is the first one again.
    const cycle = async p => { const out = []; for (let i = 0; i < 9; i++) { await click(p); const n = await isBox() ? 'box' : await name(); if (n === out[0]) return out; out.push(n); await sleep(370); } return out; };
    const again = async (file, cur) => { await stubDialogs(app, { open: van, save: file, ask: 'discard' }); await click1('[data-more="0"]'); await click1('#popup [data-do="replace"]'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 }); await click1('#stGo'); await page.waitForFunction(id => JSON.parse(localStorage.getItem('floorplan-sketcher')).underlay.sources[0].id !== id, cur, { timeout: 60000, polling: 50 }); await sleep(200); return (await plan()).underlay; };
    const svg = async () => { await menuClick(app, 'File', 'Export PDF…'); await page.waitForSelector('#pPrev svg', { timeout: 10000 }); return page.evaluate(() => { const t = document.querySelector('#pPrev').innerHTML; document.querySelector('#modal').style.display = 'none'; return t.replace(/\bP\d+\b/g, ''); }); };   // (without the name of the file)
    await stubDialogs(app, { open: van, save: base }); await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 }); await click1('#stGo'); await page.waitForSelector('.sideGrid', { timeout: 60000 }); await click1('#mClose');
    await field('#uFloor', '1"'); await menuClick(app, 'File', 'Save as…'); await page.waitForFunction(() => /^Base\.fplan —/.test(document.title), null, { timeout: 8000, polling: 50 }); const model = JSON.parse(fs.readFileSync(base, 'utf8')), without = (o, more) => { const m = structuredClone(model); Object.assign(m.underlay.sources[0], o); return { ...m, ...more }; };
    return { app, page, errors, end, dir, van, plan, source, click1, key, text, all, kept, listed, names, field, toast, send, mode, see, click, hover, leave, dragPx, drag, round, pixel, isBlue, green, flat, open, name, up, groups, isBox, cycle, again, svg, model, without, px: p => px(p), ...looks(page) };
  } catch (e) { await end(); throw e; }
}
const SEAT = [10, 20, 0, 30, 40, 40], ALL = [0, 0, -1, 100, 60, 50], boxA = BOX('A', 84, 42, 12, 12, 0, 30);

export async function parts() {
  console.log('\nParts of an imported model: selecting and deleting them');
  lines();
  const R = await rig(), { page, errors, end, dir, plan, source, click1, key, text, all, kept, listed, names, field, toast, send, mode, see, click, hover, leave, dragPx, drag, round, pixel, isBlue, flat, open, name, up, groups, isBox, cycle, again, svg, model, without, px, take, changed } = R;
  try {
    // ---- pointing at them, and clicking ----
    const boxed = { ...model, boxes: [boxA] }; await open(boxed); await see(); await leave(); const c0 = await pixel(WALL);
    check(await hover(WALL) === 'WALL RH|pointer' && await hover(SKY) === '|default', 'the part under the pointer is named', await hover(WALL)); await hover(WALL); const c1 = await pixel(WALL); await leave(); const c2 = await pixel(WALL), tint = c => c[2] - c[0]; check(tint(c1) > tint(c0) + 25 && c2.join() === c0.join() && !(await text('#partTip')), 'and lights up, as long as the pointer is on it', c0 + ' → ' + c1);
    check(await hover(CUSHION) === 'WALL RH|pointer', 'the wall in front comes first'); await click(CUSHION); check(await name() === 'WALL RH' && (await up()).join() === 'BODY3' && /WALL RH of the imported model/.test(await text('#selPanel')), 'a click selects it, and offers its group', (await name()) + ' | ' + (await up())); await click(CUSHION); check(await name() === 'WALL RH', 'a double-click does no more than that');
    check(await isBlue(WALL), 'the selected part is blue'); await key('Escape'); await leave(); check(!(await name()) && !(await isBlue(WALL)), 'Esc lets go of it');
    let c = await cycle(CUSHION); check(c.join() === 'WALL RH,CUSHION,LEG LH,FLOOR PANEL', 'more clicks at the same spot go on to what is behind it, and start again', c.join()); await key('Escape'); c = await cycle(INBOX); check(c.join() === 'WALL RH,box', 'also to a box of the plan', c.join()); await key('Escape');
    await click1('[data-cut="front"]'); check(await hover(CUSHION) === 'CUSHION|pointer' && await hover(INBOX) === '|move', 'what is cut away is not in the way', (await hover(CUSHION)) + ' ' + (await hover(INBOX)));
    await click(LEG); check(await name() === 'LEG RH' && (await up()).join() === 'FRAME ASM-SEAT2,SEAT ASM-FRT4,SEATS8', 'it knows the assemblies a part is in, from small to large', (await name()) + ' | ' + (await up()));
    await click1('[data-up="1"]'); check(await name() === 'SEAT ASM-FRT' && /4 parts · 1'-8" × 1'-8" × 3'-4"/.test(await text('#partBox')) && await isBlue(CUSHION) && await isBlue(BACK) && !(await isBlue(SEAT2)), 'the whole seat can be selected, and only that seat', await text('#partBox'));
    await click(FLOOR, { ctrl: true }); check(await name() === '2 selected' && /5 parts/.test(await text('#partBox')), 'Ctrl+click adds a part'); await click(FLOOR, { shift: true }); check(await name() === 'SEAT ASM-FRT', 'and lets go of it, like Shift+click'); const f = px(FLOOR); await send([['pointermove', ...f], ['pointerdown', ...f]]); await sleep(520); await send([['pointerup', ...f]]); check(await name() === '2 selected', 'press and hold adds it too'); await click(FLOOR, { shift: true });
    const before = JSON.stringify(await plan()), h0 = await take(); await dragPx([30, 600], [70, 640], { button: 2 }); check(JSON.stringify(await plan()) === before && await changed(h0, await take()) && await name() === 'SEAT ASM-FRT', 'the view can be turned meanwhile'); await dragPx([70, 640], [30, 600], { button: 2 }); await see();
    await click(INBOX); check(!(await name()) && await isBox(), 'selecting a box lets go of them'); await click(LEG); check(await name() === 'LEG RH' && !(await isBox()), 'and the other way round'); await drag(INBOX, [90, 40, 30]); check((await plan()).boxes[0].y < 41 && !(await name()), 'a drag on a box moves it, as always', String((await plan()).boxes[0].y)); await key('Control+z'); await key('Escape');
    const w = px(WALL); await send([['pointerdown', ...w], ['pointerup', ...w]], { touch: true }); await click1('[data-cut="front"]'); await send([['pointerdown', ...w], ['pointerup', ...w]], { touch: true }); const t0 = await take(); check(await name() === 'WALL RH', 'a tap with a finger selects as well', await name()); await dragPx(w, [w[0] + 40, w[1]], { touch: true }); check(await changed(t0, await take()) && await name() === 'WALL RH', 'and dragging one turns the view'); await dragPx([w[0] + 40, w[1]], w, { touch: true }); await see(); await key('Escape');

    // ---- a rectangle around them ----
    await click1('[data-cut="front"]'); await dragPx(...round(SEAT)); check(/ and 3 more$/.test(await name()) && /4 parts/.test(await text('#partBox')) && await isBlue(CUSHION) && await isBlue(BACK) && !(await isBlue(SEAT2)) && !(await isBlue(FLOOR)), 'a rectangle selects the parts that are all in it', (await name()) + ' | ' + (await text('#partBox')));
    await dragPx(...round([60, 20, 0, 80, 40, 40]), { shift: true }); check(await name() === '2 selected' && /8 parts/.test(await text('#partBox')) && await isBlue(SEAT2), 'with Shift it adds more', await text('#partBox')); await dragPx([20, 20], [60, 60]); check(!(await name()), 'around nothing it lets go of them');
    await dragPx(...round(ALL)); check(await isBox() && !(await name()), 'with a box of the plan in it, it takes only that'); await key('Escape'); await dragPx(...round(SEAT)); await dragPx(...round([84, 42, 0, 96, 54, 30]), { shift: true }); check(/ and 3 more$/.test(await name()) && !(await isBox()), 'but not while you add parts to parts', await name()); await key('Escape');
    await open({ ...model, boxes: [] }); await see(); const taken = async () => { await dragPx(...round(ALL)); await key('Delete'); const i = ((await source()).removed || []).flatMap(r => r.i).sort((a, b) => a - b); await key('Control+z'); return i.join(); }, i0 = await taken(); await click1('[data-cut="front"]'); const i1 = await taken(); check(i0 === '0,1,2,6,10,11', 'around everything: all that can be seen, not what is hidden behind the wall', i0); check(!i1.split(',').includes('2') && i1.split(',').length >= 9, 'nor, without that wall, the wall that is cut away', i1); check(!('removed' in await source()), '(undone)');

    // ---- deleting ----
    await click(LEG); await click1('[data-up="1"]'); const h1 = await take(); await key('Delete'); const s1 = await source(); check(s1.removed.length === 1 && s1.removed[0].n === 'SEAT ASM-FRT' && s1.removed[0].i.length === 4 && /Removed SEAT ASM-FRT \(4 parts\)/.test(await toast()), 'Delete takes it out', JSON.stringify(s1.removed));
    check(await changed(h1, await take()) && await hover(CUSHION) !== 'CUSHION|pointer' && await hover(SEAT2) === 'CUSHION|pointer', 'it is gone from the picture; the other seat is not', await hover(CUSHION)); check(await groups() === 'BODY (3),SEATS (4),BULKHEAD (1)', 'the group counts what is left', await groups());
    await key('Control+z'); check(!('removed' in await source()) && await hover(CUSHION) === 'CUSHION|pointer', 'Undo brings it back'); await key('Control+y'); check((await source()).removed.length === 1 && await hover(CUSHION) !== 'CUSHION|pointer', 'Redo takes it out again');
    await click(BULK); check(await name() === 'PNL BULKHEAD' && !(await up()).length, 'a part that is a group of its own offers nothing more', (await name()) + ' | ' + (await up())); await click(FLOOR, { shift: true }); await click1('#ptDel'); const s2 = await source();
    check(s2.removed.length === 3 && s2.removed.map(r => r.n).join() === 'SEAT ASM-FRT,PNL BULKHEAD,FLOOR PANEL', 'parts selected together are listed one by one', s2.removed.map(r => r.n).join());
    check(/^Removed parts: 6 /.test(await listed('removed')) && (await names('removed')).join() === 'FLOOR PANEL,PNL BULKHEAD,SEAT ASM-FRT (4)', 'the Imported panel lists them, the last one first', `${(await listed('removed')).slice(0, 30)} ${(await names('removed')).join()}`);
    await click1('[data-list="removed"] summary'); await click1('[data-back="0:removed:2"]'); check((await source()).removed.length === 2 && (await groups()).startsWith('BODY (3),') && await page.evaluate(() => document.querySelector('[data-list="removed"]').open) && /FLOOR PANEL is back/.test(await toast()), '"Bring back" returns one of them, and the list stays open', JSON.stringify([(await source()).removed.map(r => r.n), await groups(), await toast()]));
    await click1('[data-back="all:removed"]'); check(!('removed' in await source()) && !(await listed('removed')), '"Bring all back" empties the list'); await key('Control+z'); check((await source()).removed.length === 2, 'and can be undone');

    // ---- other views and tools ----
    await click(SEAT2); await mode('front'); check(!(await text('#partBox')), 'another view lets go of them'); await see(); check(!(await name()) && !(await isBlue(SEAT2)), 'and nothing is still selected'); await click(SEAT2); await key('e'); check(!(await text('#partBox')) && await hover(SEAT2) === '|crosshair', 'so does another tool', await hover(SEAT2)); await key('Escape'); await key('v');

    // ---- gone everywhere ----
    const idx = (await source()).removed.find(r => r.n === 'SEAT ASM-FRT').i, SEATBOX = { boxes: [BOX('B', 12, 22, 16, 16, 0, 30)] }, GONE = { n: 'SEAT ASM-FRT', i: idx };
    await open({ ...model, ...SEATBOX }); check(/^1 box goes into the model/.test(await kept('#uBad')), 'a box where the seat is does not fit'); await mode('front'); await click1('#uPic'); await click1('#fitBtn'); const f0 = await flat();
    await open(without({ removed: [GONE] }, SEATBOX)); check(!(await kept('#uBad')), 'without the seat it fits, also after saving and opening', await kept('#uBad')); await mode('front'); await click1('#uPic'); await click1('#fitBtn'); check(await flat() !== f0, 'the seat is gone from the side view');
    const p1 = await svg(); await click1('[data-back="0:removed:0"]'); const p2 = await svg(); check(p2.length > p1.length, 'and from the PDF', p1.length + ' → ' + p2.length);

    // ---- importing again keeps it ----
    await open(without({ removed: [GONE, { n: 'LEG', i: [99] }] }, SEATBOX)); await groups(); await click1('[data-g="0:2"]'); const u0 = (await plan()).underlay, u1 = await again(path.join(dir, 'Again.fplan'), u0.sources[0].id); check(u1.sources.length === 1 && u1.dz === u0.dz && u1.dx === u0.dx && u1.dy === u0.dy && u0.dz === -1, 'Replace… keeps the floor and the place of the model', u0.dz + ' → ' + u1.dz);
    check(u1.sources[0].removed.length === 1 && u1.sources[0].removed[0].n === 'SEAT ASM-FRT' && u1.sources[0].removed[0].i.length === 4 && !(await kept('#uBad')) && /4 removed parts left out/.test(await toast()), 'and what was taken out stays out', JSON.stringify(u1.sources[0].removed)); check(u1.sources[0].groups[2].hidden === true && !u1.sources[0].groups[0].hidden, 'and a hidden group stays hidden');

    // ---- plans from before, and damaged ones ----
    const older = structuredClone(model); older.underlay.sources[0].geo = 'gOld'; older.stepData = { gOld: withoutAssemblies(Object.values(older.stepData)[0]) }; await open(older); await see(); if (!(await page.evaluate(() => document.querySelector('[data-cut="front"]').checked))) await click1('[data-cut="front"]');
    await click(LEG); check((await up()).join() === 'SEATS8' && /import the file again once/.test(await text('#partBox')), 'a plan from before offers the group, and says how to get assemblies', String(await up())); await key('Delete'); check((await source()).removed[0].i.length === 1 && !!(await listed('removed')), 'and single parts can be removed in it');
    for (const bad of ['x', [null, 5, { n: 'Q' }, { n: 1, i: 'abc' }], [{ n: '<img src=x onerror="window.__hit=1">', i: [2, -1, 'z', 1e9] }]]) await open(without({ removed: bad })); await click1('[data-list="removed"] summary'); await sleep(200);
    check(!(await page.evaluate(() => window.__hit)) && /<img/.test((await names('removed')).join()) && (await groups()).startsWith('BODY (2),'), 'a damaged list does no harm, and names are shown as text', await groups());

    // ---- everything ----
    await open(boxed); await see(); await sleep(400); const N = async () => !/ ?all removed ?⋯$/.test(await kept('#stepBox .file'));
    for (let i = 0; i < 30 && await N(); i++) { for (const p of [WALL, CUSHION, SEAT2, BULK, [50, 0, 40], [5, 30, 0], [20, 30, 5]]) { await click(p); if ((await up()).length) await click1('#partBox .partUp button:last-child'); if (await name()) { await key('Delete'); break; } } }
    check(!(await N()) && !(await text('#partBox')) && /^Removed parts: 12 /.test(await listed('removed')), 'all parts can be removed', (await listed('removed')).slice(0, 60)); await click(WALL); await dragPx(...round(ALL)); check(await isBox(), 'and then there is just the plan to select'); await click1('[data-back="all:removed"]'); check(await groups() === 'BODY (3),SEATS (8),BULKHEAD (1)', 'and brought back');
    check(!errors.length, 'no errors in the page', errors.join(' | '));
  } finally { await end(); }
}

export async function seethrough() {
  console.log('\nParts of an imported model: making them transparent');
  const R = await rig(), { app, page, errors, end, dir, plan, source, click1, key, text, kept, listed: list, names, toast, mode, see, click, hover, leave, dragPx, drag, round, pixel, isBlue, green, flat, open, name, groups, isBox, cycle, again, svg, model, without, px, take, changed } = R;
  const clear = async () => ((await source()).clear || []).map(r => r.n + r.i.length).join(), button = () => text('#ptClear'), GREEN = { ...boxA, color: '#22c55e' };
  try {
    // ---- on and off ----
    await open({ ...model, boxes: [GREEN] }); await see(); await leave(); const g0 = await green(INBOX), seen0 = await take(); await click(WALL); check(await button() === 'Make transparent' && /T makes transparent/.test(await text('#hint')), 'the panel offers it, and the hint has the key', await button());
    await key('t'); check(await clear() === 'WALL RH1' && /^WALL RH is transparent now/.test(await toast()) && await button() === 'Make solid' && await name() === 'WALL RH', 'T makes the selected part transparent; it stays selected', (await clear()) + ' | ' + (await toast())); await key('Escape'); await leave(); const g1 = await green(INBOX); check(g0 < 6 && g1 > 25, 'what is behind it shows', g0 + ' → ' + g1);
    check(/^Transparent parts: 1 /.test(await list('clear')) && (await names('clear')).join() === 'WALL RH', 'the Imported panel lists it', await list('clear')); check(await groups() === 'BODY (3),SEATS (8),BULKHEAD (1)', 'and it still counts as there');
    await click(END); await click1('#ptClear'); check(await clear() === '' && !('clear' in await source()) && await button() === 'Make transparent' && /^WALL RH is solid again/.test(await toast()) && !(await list('clear')), 'the button makes it solid again', await toast()); await key('Escape'); await leave(); check(!(await changed(seen0, await take())), 'and it looks as before');
    await key('Control+z'); check(await clear() === 'WALL RH1', 'undo'); await key('Control+z'); check(await clear() === '', 'and once more'); await key('Control+y'); check(await clear() === 'WALL RH1', 'redo');

    // ---- clicks go through ----
    check(await hover(CUSHION) === 'CUSHION|pointer' && await hover(INBOX) === '|move', 'the pointer is on what is behind it', (await hover(CUSHION)) + ' ' + (await hover(INBOX))); let c = await cycle(CUSHION); check(c.join() === 'CUSHION,LEG LH,FLOOR PANEL,WALL RH', 'it comes last at a spot', c.join()); await key('Escape'); check(await hover(END) === 'WALL RH|pointer', 'where nothing is behind it, it can be selected right away', await hover(END));
    await drag(INBOX, [INBOX[0], INBOX[1] - 4, 30]); let b = (await plan()).boxes[0]; check(Math.abs(b.y - 38) < 0.6 && b.x > 83, 'a box behind it can be moved', b.x + ', ' + b.y); await key('Control+z'); await key('Escape'); await dragPx(...round(SEAT)); check(/ and 3 more$/.test(await name()), 'and a rectangle takes what is behind it', await name()); await key('Escape'); await dragPx(...round(ALL)); check(await isBox(), 'the box as well'); await key('Escape');

    // ---- it is only a look ----
    const THROUGH = { boxes: [BOX('B', 50, 50, 14, 14, 0, 30)] }; const left = async () => { await mode('left'); await page.waitForFunction(() => document.querySelector('#cv').dataset.pic === 'left', null, { timeout: 8000, polling: 50 }); await click1('#fitBtn'); return [await flat(), await svg()]; }; await open({ ...model, ...THROUGH }); const [f0, p0] = await left(); await open(without({ clear: [{ n: 'WALL RH', i: [2] }] }, THROUGH)); check(/^1 box goes into the model/.test(await kept('#uBad')), 'a box that goes into it still doesn\'t fit', await kept('#uBad')); const [f1, p1] = await left(); check(f1 === f0 && p1 === p0, 'the other views and the PDF are the same', [f1 === f0, p1 === p0].join());

    // ---- several, and the list ----
    await open({ ...model, boxes: [GREEN] }); await see(); await click(BULK); await key('t'); await key('Escape'); if (!(await page.evaluate(() => document.querySelector('[data-cut="front"]').checked))) await click1('[data-cut="front"]'); await click(LEG); await click1('[data-up="1"]'); await click(FLOOR, { shift: true }); await click(BULK, { shift: true }); const had = (await clear()); await click1('[data-cut="front"]');
    check(/^(WALL RH|PNL BULKHEAD)1$/.test(had) && await button() === 'Make transparent' || await name() === '3 selected', '(several are selected, one of them transparent already)', had + ' ' + (await name())); await key('t'); const n3 = await clear(); check(n3.split(',').length >= 2 && /SEAT ASM-FRT4/.test(n3) && /FLOOR PANEL1/.test(n3) && /^\d+ parts are transparent now/.test(await toast()), 'T makes all of them transparent', n3 + ' | ' + (await toast()));
    await key('t'); check(!/SEAT|FLOOR/.test(await clear()) && /^\d+ parts are solid again/.test(await toast()), 'and T again all of them solid', (await clear()) + ' | ' + (await toast())); await key('Control+z'); check(await clear() === n3, '(undone)', await clear()); await key('Escape');
    const L = await names('clear'), at = L.findIndex(t => /SEAT/.test(t)); await click1('[data-list="clear"] summary'); await page.evaluate(k => document.querySelectorAll('[data-list="clear"] [data-back]')[k].click(), at); check(!/SEAT/.test(await clear()) && /FLOOR/.test(await clear()) && /^SEAT ASM-FRT \(4 parts\) (is|are) solid again/.test(await toast()), '"Make solid" in the list does one of them', L.join() + ' → ' + (await clear()) + ' | ' + (await toast())); await click1('[data-back="all:clear"]'); check(!('clear' in await source()) && !(await list('clear')), '"Make all solid" the rest');

    // ---- deleting a transparent one ----
    await click(WALL); await key('t'); await key('Delete'); check(!('clear' in await source()) && (await source()).removed.length === 1 && !!(await list('removed')) && !(await list('clear')), 'one that is deleted is no longer listed as transparent', JSON.stringify(await source().then(s => [s.clear, s.removed]))); await click1('[data-back="0:removed:0"]'); await leave(); check(await hover(CUSHION) === 'WALL RH|pointer' && await green(INBOX) < 6, 'and comes back solid', await hover(CUSHION));

    // ---- the saved picture ----
    await key('Escape'); await click(WALL); await key('t'); await key('Escape'); await leave(); const plain = await green(INBOX); await click(END); const blue = await pixel(END); await click1('#imgBtn'); await page.waitForFunction(() => { const i = document.querySelector('#expImg'); return i && i.complete && i.naturalWidth; }, null, { timeout: 5000, polling: 50 }); const inImg = await green(INBOX, '#expImg'), imgWall = await pixel(END, '#expImg'); await click1('#mClose'); check(Math.abs(inImg - plain) < 6 && plain > 25, 'the saved picture shows what is behind it, too', plain + ' ' + inImg); check(blue[2] - blue[0] > imgWall[2] - imgWall[0] + 12 && await name() === 'WALL RH', 'without the color of what is selected, which stays selected', blue + ' | ' + imgWall); await key('Escape');

    // ---- saving, opening and importing again ----
    const file = path.join(dir, 'Clear.fplan'); await stubDialogs(app, { save: file }); await menuClick(app, 'File', 'Save as…'); await page.waitForFunction(() => /^Clear\.fplan —/.test(document.title), null, { timeout: 8000, polling: 50 }); const saved = JSON.parse(fs.readFileSync(file, 'utf8')); check(JSON.stringify(saved.underlay.sources[0].clear) === '[{"n":"WALL RH","i":[2]}]', 'it is saved in the plan', JSON.stringify(saved.underlay.sources[0].clear)); await open(saved); await see(); await leave(); check(await green(INBOX) > 25 && await hover(CUSHION) === 'CUSHION|pointer', 'and there again when it is opened');
    const u = await again(path.join(dir, 'Again.fplan'), saved.underlay.sources[0].id); check(JSON.stringify(u.sources[0].clear) === '[{"n":"WALL RH","i":[2]}]' && !u.sources[0].removed, 'Replace… keeps it', JSON.stringify(u.sources[0].clear)); if (await text('.sideGrid')) await click1('#mClose');
    for (const bad of ['x', [null, 5, { n: 'Q' }, { n: 1, i: 'abc' }], [{ n: '<img src=x onerror="window.__hit=1">', i: [2, -1, 'z', 1e9] }]]) { await open(without({ clear: bad })); await see(); } await click1('[data-list="clear"] summary'); await sleep(150); check(!(await page.evaluate(() => window.__hit)) && /<img/.test((await names('clear')).join()) && await hover(CUSHION) === 'CUSHION|pointer', 'a damaged list does no harm, and names are shown as text', (await names('clear')).join()); await click(WALL); check(!!(await name()), '(the 3D view still works)', await name()); await key('Escape');

    // ---- all of the model see-through ----
    await open({ ...model, boxes: [GREEN] }); await see(); await leave(); const s0 = await green(INBOX); await click1('#cutGhost'); await leave(); const s1 = await green(INBOX); check(s0 < 6 && s1 > 15 && (await plan()).underlay.ghost === true, 'the switch "See-through from outside" shows what is in the vehicle', s0 + ' → ' + s1);
    check(await hover(INBOX) === '|move' && await hover(WALL) === 'WALL RH|pointer', 'then the things of the plan come first, and its parts can still be selected', (await hover(INBOX)) + ' ' + (await hover(WALL))); c = await cycle(INBOX); check(c.join() === 'box', 'a box stays selected when it is clicked again', c.join()); await key('Escape'); await key('Control+z'); check(!('ghost' in (await plan()).underlay) && !(await page.evaluate(() => document.querySelector('#cutGhost').checked)), 'it can be undone'); await key('Control+y');
    const g2 = path.join(dir, 'Ghost.fplan'); await stubDialogs(app, { save: g2 }); await menuClick(app, 'File', 'Save as…'); await page.waitForFunction(() => /^Ghost\.fplan —/.test(document.title), null, { timeout: 8000, polling: 50 }); await open(JSON.parse(fs.readFileSync(g2, 'utf8'))); await see(); await leave(); check(await page.evaluate(() => document.querySelector('#cutGhost').checked) && await green(INBOX) > 15, 'and is saved in the plan'); await click1('#cutGhost'); await leave(); check(await green(INBOX) < 6, 'off again it is solid');
    check(!errors.length, 'no errors in the page', errors.join(' | '));
  } finally { await end(); }
}
