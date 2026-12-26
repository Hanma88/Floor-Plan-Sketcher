// Typing the distances around a selected box: a click on a number, another one typed, and the box is exactly that far from what is there. In
// every flat view (gaps) and in 3D (gaps3d). Clicks and keys are real ones, because the keyboard has to stay in the box to type in. Where
// the numbers are is read from what the app writes on its canvases.
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, shapesRead, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, RIBBED } from './stepfixture.mjs';

const exact = (a, b) => Math.abs(a - b) < 1e-6, r2 = v => Math.round(v * 100) / 100, say = b => b && `x ${r2(b.x)}, y ${r2(b.y)}, ${r2(b.z0)} to ${r2(b.z1)}`;
// Boxes get their id as a name: the item list finds them by it.
const BOX = (id, x, y, w, d, z0, z1, more) => ({ id, x, y, w, d, z0, z1, label: id, ...more }), A = () => BOX('A', 30, 20.3, 30, 20, 0, 36);

// Opens plans with the ribbed van in them, its floor at 0: inside faces of the walls at y 1 and 59, the roof at 60", and at y 45–55 a rib at 55".
async function rig(app, page, dir) {
  const wait = (f, a) => page.waitForFunction(f, a, { timeout: 15000, polling: 50 }), click1 = s => page.evaluate(s => document.querySelector(s).click(), s), van = path.join(dir, 'ribbed.stp'), base = path.join(dir, 'Base.fplan'); fs.writeFileSync(van, makeStep(RIBBED));
  await stubDialogs(app, { open: van, save: base }); await menuClick(app, 'File', 'Import STEP…'); await wait(() => document.querySelector('#stTree .stRow')); await click1('#stGo'); await wait(() => document.querySelector('.sideGrid')); await click1('#mClose');
  await page.evaluate(() => { const e = document.querySelector('#uFloor'); e.value = '15"'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await menuClick(app, 'File', 'Save'); await wait(() => /^Base\.fplan —/.test(document.title));
  await page.evaluate(() => { window.__cv = () => { const c = document.querySelector('#cv3'); return c && c.style.display === 'block' ? c : document.querySelector('#cv'); }; });   // the canvas that shows
  const model = JSON.parse(fs.readFileSync(base, 'utf8')); let count = 0;
  const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher'))), key = k => page.keyboard.press(k), hint = () => page.evaluate(() => document.querySelector('#hint').textContent);
  const open = async (boxes, more = {}) => {
    const name = `Gap${++count}`, f = path.join(dir, name + '.fplan'); fs.writeFileSync(f, JSON.stringify({ ...model, boxes, ...more, settings: { ...model.settings, ...more.settings } })); await stubDialogs(app, { open: f, ask: 'discard' });
    await menuClick(app, 'File', 'Open…'); await wait(t => document.title.startsWith(t + '.fplan —'), name); await shapesRead(page); await click1('[data-tool="select"]');
  };
  const view = async m => { await click1(`#views button[data-mode="${m}"]`); if (m === '3d') await wait(() => document.querySelector('#cv3')?.style.display === 'block'); await click1('#fitBtn'); };
  // Selects a box by its name, from the item list: that needs no click in the drawing.
  const pick = async name => { await click1('#listBtn'); await page.evaluate(t => [...document.querySelectorAll('.items tbody tr')].find(r => r.cells[1].textContent === t).click(), name); };
  // Moves and drags are made up: in a hidden window a real one waits up to a second for the next frame. L: [what, x, y on the page].
  const send = (L, o = {}) => page.evaluate(([L, o]) => { const cv = window.__cv(), held = o.right ? 2 : 1; for (const [k, x, y] of L) cv.dispatchEvent(new PointerEvent('pointer' + k, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: o.touch ? 'touch' : 'mouse', button: o.right ? 2 : 0, buttons: k === 'up' || o.over ? 0 : held, shiftKey: !!o.shift, clientX: x, clientY: y })); }, [L, o]);
  const over = q => send([['move', q.x, q.y]], { over: true }), drag = (q, dx, dy, o) => send([['down', q.x, q.y], ['move', q.x + dx / 2, q.y + dy / 2], ['move', q.x + dx, q.y + dy], ['up', q.x + dx, q.y + dy]], o);
  // The numbers around the box, as { t: what it says, x, y: where on the page, w, lit, red }, and in 3D also the handles, as { x, y, r }.
  const look = () => page.evaluate(() => {
    const C = CanvasRenderingContext2D.prototype, was = { fillText: C.fillText, fillRect: C.fillRect, arc: C.arc }, out = [], round = [], cv = window.__cv(), r = cv.getBoundingClientRect(), RED = '#f87171', ours = ['#4ade80', RED]; let under = '';
    C.fillRect = function (...a) { under = String(this.fillStyle); return was.fillRect.apply(this, a); };
    C.arc = function (...a) { if (this.canvas.id === 'cv3over' && [6, 11].includes(a[2])) round.push({ x: r.left + a[0], y: r.top + a[1], r: a[2] }); return was.arc.apply(this, a); };
    C.fillText = function (t, x, y, ...a) { const lit = ours.includes(under), col = lit ? under : String(this.fillStyle); under = ''; if (['cv', 'cv3over'].includes(this.canvas.id) && ours.includes(col)) out.push({ t, x: r.left + x, y: r.top + y, w: this.measureText(t).width + 6, lit, red: col === RED }); return was.fillText.call(this, t, x, y, ...a); };
    cv.dispatchEvent(new WheelEvent('wheel', { deltaY: 0, bubbles: true, cancelable: true })); Object.assign(C, was); const one = (L, k) => [...new Map(L.map(q => [k(q), q])).values()];
    return { tags: one(out, q => `${q.t} ${Math.round(q.x)} ${Math.round(q.y)}`), round: one(round, q => `${Math.round(q.x)} ${Math.round(q.y)}`), size: { l: r.left, t: r.top, w: r.width, h: r.height } };
  });
  const find = async t => { const L = (await look()).tags, q = L.find(q => q.t === t); if (!q) throw new Error(`No number ${t}, only ${L.map(q => q.t).join(', ') || 'none'}`); return q; };
  const on = async t => { const q = await find(t); await page.mouse.click(q.x, q.y); return q; }, type = async (t, end = 'Enter') => { await page.keyboard.type(t); if (end) await key(end); };
  return { plan, key, hint, open, view, pick, click1, send, over, drag, look, find, on, type, box: async id => (await plan()).boxes.find(b => b.id === id), star: async () => /\*/.test(await page.title()), undo: () => key('Control+z'),
    field: () => page.evaluate(() => { const b = document.querySelector('#gapBox'); return { shown: b.style.display === 'block', value: b.value, all: document.activeElement === b && b.selectionStart === 0 && b.selectionEnd === b.value.length }; }),
    toast: () => page.evaluate(() => { const t = document.querySelector('#toast'); return t.classList.contains('show') ? t.textContent : ''; }), quiet: () => page.evaluate(() => document.querySelector('#toast').classList.remove('show')),
    room: () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.fitRow')].map(r => [r.dataset.side, r.querySelector('b').textContent]))), cursor: () => page.evaluate(() => window.__cv().style.cursor) };
}
const run = (name, title, test) => async () => {
  console.log(`\n${title}`); const dir = tempDir(`fps-${name}-`), { app, page, errors } = await launch();
  try { await test(app, page, await rig(app, page, dir), errors); check(!errors.length, 'no errors in the page', errors.join(' | ')); }
  finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
};

export const gaps = run('gaps', 'Typing the distances around a box', async (app, page, k) => {
  const { plan, key, hint, open, view, pick, click1, send, over, drag, look, find, on, type, box, star, undo, field, toast, quiet, room, cursor } = k;

  // ---- a click, a number, Enter ----
  await open([A()]); await view('plan'); await pick('A'); await over(await find('1\'-7¼"')); let q = await find('1\'-7¼"');
  check(q.lit && await cursor() === 'pointer' && /^1'-7¼" to the model\. Click to type/.test(await hint()), 'under the pointer a number lights up, and the hint says what a click does', await hint());
  await on('1\'-7¼"'); let e = await field(); check(e.shown && e.all && e.value === '1\'-7¼"' && !(await star()) && /Type how far the box should be from the model/.test(await hint()), 'a click opens a box to type in, with what it is now, ready to type over', JSON.stringify(e));
  await type('2'); let b = await box('A'); check(exact(b.y, 3) && b.x === 30 && b.z0 === 0 && b.w === 30 && b.d === 20 && !(await field()).shown && (await room())[1] === '2" to the model', '2 and Enter: the box is exactly 2" from that wall, and went nowhere else', say(b));
  await undo(); b = await box('A'); check(b.y === 20.3 && !(await star()), 'one undo puts it back', say(b));
  await on('1\'-6⅝"'); await type('1\''); b = await box('A'); check(exact(b.y + b.d, 47), 'toward the other side it goes the other way, feet work too', say(b)); await undo();
  await on('1\'-6⅝"'); await type('0'); b = await box('A'); check(exact(b.y + b.d, 59) && (await room())[4] === 'touching the model', 'with 0 it is right against it', say(b)); await undo();
  await on('1\'-7¼"'); await type('20 1/2'); b = await box('A'); check(exact(b.y, 21.5), 'a bigger number moves it away', say(b)); await undo();

  // ---- leaving it as it is ----
  await on('1\'-7¼"'); await type('5', 'Escape'); b = await box('A'); check(b.y === 20.3 && !(await field()).shown && (await look()).tags.length === 2, 'Esc closes it, and the box stays where it is, still selected', say(b));
  await on('1\'-7¼"'); await key('Enter'); check((await box('A')).y === 20.3 && !(await star()), 'Enter without typing changes nothing, not even by the part that isn\'t shown');
  q = await on('1\'-7¼"'); await type('5', ''); await page.mouse.click(q.x + 260, q.y - 40); check((await box('A')).y === 20.3 && !(await field()).shown && !(await look()).tags.length, 'a click elsewhere closes it too, and does what it always does'); await pick('A');
  const says = []; for (const w of ['abc', '-2', '99999999']) { await quiet(); await on('1\'-7¼"'); await type(w); says.push(`${await toast()} (${(await field()).shown})`); await key('Escape'); }
  check(says.join(' | ') === 'Could not read that. Try 2 or 1\'6" (true) | Type 0 or more (true) | That is too long. The most is 8,333 feet (true)' && (await box('A')).y === 20.3, 'what makes no sense is refused, and can be corrected', says.join(' | '));
  q = await on('1\'-7¼"'); await page.mouse.click(q.x, q.y); await page.mouse.dblclick(q.x, q.y); e = await field(); check(e.shown && e.all && !(await star()), 'clicking it twice is no problem', JSON.stringify(e)); await key('Escape');
  await on('1\'-7¼"'); await click1('#views button[data-mode="front"]'); const gone = (await field()).shown; await view('plan'); await on('1\'-7¼"'); await type('4'); await on('4"'); await menuClick(app, 'Edit', 'Undo'); await sleep(100); check(!gone && !(await field()).shown && (await box('A')).y === 20.3, 'another view, or Undo from the menu, closes it');
  await click1('[data-tool="dim"]'); await on('1\'-7¼"'); check(!(await field()).shown && /second point/.test(await hint()), 'with another tool the click belongs to that tool', await hint()); await key('Escape'); await click1('[data-tool="select"]');

  // ---- in every view, also the mirrored ones: something is 10" to the left of the box, and 25" to the right of it ----
  const P = [A(), BOX('L', 15, 10, 5, 40, 0, 50), BOX('R', 85, 10, 5, 40, 0, 50)], ways = [];
  for (const [m, t, to, ok] of [
    ['plan', '10"', '3', b => exact(b.x, 23) && b.y === 20.3], ['plan', '2\'-1"', '3', b => exact(b.x + b.w, 82) && b.y === 20.3], ['front', '10"', '3', b => exact(b.x, 23) && b.z0 === 0], ['front', '2\'-0"', '3', b => exact(b.z1, 57) && exact(b.z0, 21) && b.x === 30],
    ['back', '10"', '3', b => exact(b.x, 23)], ['back', '2\'-1"', '3', b => exact(b.x + b.w, 82)], ['left', '1\'-7¼"', '3', b => exact(b.y, 4) && b.x === 30], ['left', '2\'-0"', '5½', b => exact(b.z1, 54.5)], ['right', '1\'-7¼"', '3', b => exact(b.y, 4)], ['right', '1\'-6⅝"', '3', b => exact(b.y + b.d, 56)],
    ['top', '10"', '3', b => exact(b.x, 23) && b.z0 === 0], ['top', '1\'-7¼"', '3', b => exact(b.y, 4)], ['bottom', '2\'-1"', '3', b => exact(b.x + b.w, 82)], ['bottom', '1\'-7¼"', '3', b => exact(b.y, 4) && b.z0 === 0]]) {
    if (!ways.length) await open(P); if (!ways.length || ways.at(-1).m !== m) { await view(m); await pick('A'); }
    await on(t); await type(to); b = await box('A'); ways.push({ m, t, ok: ok(b), b: say(b) }); await undo();
  }
  check(ways.every(w => w.ok), 'it works the same in every view: across, along and up, also in the mirrored ones', ways.filter(w => !w.ok).map(w => `${w.m} ${w.t}: ${w.b}`).join(' | ') || `${ways.length} of ${ways.length}`);

  // ---- a number on top of something, and drags ----
  await open([BOX('A', 30, 20, 30, 20, 0, 36), BOX('N', 61, 10, 30, 40, 0, 40)]); await view('front'); await pick('A'); await on('1"'); await type('4'); b = await box('A');
  check(exact(b.x + b.w, 57) && (await look()).tags.some(q => q.t === '4"'), 'a small gap has its number on the thing beside it: the click is for the number', say(b)); await undo();
  await drag(await find('1"'), 40, 0); const n = await box('N'); check(n.x > 61.5 && (await box('A')).x === 30 && !(await field()).shown, 'a drag from there moves that thing, as before', say(n)); await undo(); await pick('A');
  q = await find('1"'); await send([['down', q.x, q.y], ['up', q.x, q.y]], { shift: true }); check(!(await field()).shown && /^2 selected/.test(await hint()), 'and Shift+click adds it to the selection', (await hint()).slice(0, 30));
  await open([A()]); await view('plan'); await pick('A'); q = await find('1\'-7¼"'); await over(q); await send([['down', q.x, q.y], ['move', q.x + 20, q.y + 20], ['move', q.x + 40, q.y + 30]]); const during = [await hint(), (await look()).tags.some(t => t.lit)]; await send([['up', q.x + 40, q.y + 30]]);
  check(!(await field()).shown && (await box('A')).y === 20.3 && /^Select/.test(during[0]) && !during[1], 'a drag from a number on an empty spot draws a rectangle, as before; the number isn\'t lit then', during[0].slice(0, 40));

  // ---- the floor, and things in between ----
  await open([A()]); await view('front'); await pick('A'); await quiet(); await on('2\'-0"'); await type('30'); b = await box('A'); check(b.z0 === 0 && b.z1 === 36 && await toast() === 'It stops at the floor, 2\'-0" from the model' && !(await star()), 'it doesn\'t go through the floor, and says so', `${say(b)}; ${await toast()}`);
  await on('2\'-0"'); await type('4'); await quiet(); await on('4"'); await type('30'); b = await box('A'); check(b.z0 === 0 && b.z1 === 36 && /^It stops at the floor/.test(await toast()), 'from higher up it comes down to it', say(b));
  await open([BOX('A', 30, 20, 30, 20, 0, 36), BOX('B', 50, 25, 20, 10, 0, 30, { label: 'Fridge' }), BOX('R', 90, 10, 5, 40, 0, 50)]); await view('plan'); await pick('A'); await quiet(); await on('2\'-6"'); await type('45'); b = await box('A');
  check(exact(b.x, 15) && await toast() === 'Fridge is nearer now: 5" away' && (await room())[3] === '5" to Fridge', 'when something else is nearer after that, it says so', `${say(b)}; ${await toast()}`);

  // ---- a box that goes into the model ----
  await open([BOX('A', 30, 40, 30, 15, 10, 57)]); await view('front'); await pick('A'); q = await on('2" in'); e = await field(); const h = await hint(); await key('Enter'); b = await box('A');
  check(q.red && e.value === '0"' && e.all && /With 0 it is right against it/.test(h) && exact(b.z1, 55) && exact(b.z0, 8) && (await room())[5] === 'touching the model', 'a red number offers 0, and Enter gets the box out of the model', `${e.value}; ${say(b)}; ${(await room())[5]}`); await undo();
  await on('2" in'); await type('3'); b = await box('A'); check(exact(b.z1, 52), 'any other distance works there too', say(b));
  await open([BOX('A', 30, 40, 30, 15, 0, 57)]); await pick('A'); await quiet(); await on('2" in'); await key('Enter'); b = await box('A'); check(b.z0 === 0 && b.z1 === 57 && await toast() === 'It stops at the floor, and still goes 2" into the model', 'one that is too tall stays on the floor', `${say(b)}; ${await toast()}`);

  // ---- what is on the box, and units ----
  await open([A(), BOX('T', 80, 45, 10, 10, 0, 20)], { devices: [{ id: 'o', kind: 'outlet', n: 1, x: 45, y: 20.3, z: 30, on: 'A' }], wires: [{ id: 'w', n: 1, sys: '12', pts: [{ x: 45, y: 40.3, z: 20 }, { x: 45, y: 40.3, z: 50 }, { x: 85, y: 40.3, z: 50 }, { x: 85, y: 50, z: 50 }, { x: 85, y: 50, z: 20 }], a: { t: 'box', id: 'A', o: { x: 15, y: 20, z: 20 } }, b: { t: 'box', id: 'T', o: { x: 5, y: 5, z: 20 } } }] });
  await view('left'); await pick('A'); const p0 = await plan(), end = p => { const w = p.wires[0].pts[0]; return [w.x, w.y, w.z]; }; await on('1\'-7¼"'); await type('2'); let p = await plan(), o = p.devices[0]; const d1 = [o.x - 45, o.y - 20.3, o.z - 30], w1 = end(p).map((v, i) => v - end(p0)[i]);
  check(exact(d1[1], -17.3) && !d1[0] && !d1[2] && exact(w1[1], -17.3) && !w1[0] && !w1[2], 'what is on the box moves with it, and its wires follow', `${d1.map(r2)}; ${w1.map(r2)}`); await undo();
  await on('2\'-0"'); await type('4'); p = await plan(); check(exact(p.devices[0].z, 50) && exact(p.boxes[0].z1, 56) && p.boxes[1].z0 === 0, 'also up and down', `${p.devices[0].z}, ${say(p.boxes[0])}`);
  await open([BOX('A', 30, 5, 30, 20, 0, 36)], { settings: { grid: 1, gridUnit: 'ft' } }); await view('plan'); await pick('A'); await on('4"'); await type('2'); const f1 = await box('A'); await on('3\'-0"'); await type('2'); const f2 = await box('A');
  check(exact(f1.y, 3) && exact(f2.y + f2.d, 35), 'with the grid in feet, 2 for 4" means inches, and 2 for 3\'-0" means feet', `${say(f1)} | ${say(f2)}`);
  await open([A()]); await pick('A'); const h1 = await hint(); await key('Escape'); const h2 = await hint(); await open([A(), BOX('R', 90, 10, 5, 40, 0, 50)], { underlay: undefined, stepData: undefined }); await pick('A'); const h3 = await hint();
  check(/click a distance to type another/.test(h1) && !/a distance/.test(h2) && !/a distance/.test(h3) && !(await look()).tags.length, 'the hint offers it only while there are distances', [h1, h2, h3].map(h => /a distance/.test(h)).join());
});

export const gaps3d = run('gaps3d', 'Typing the distances around a box in 3D', async (app, page, k, errors) => {
  const { key, hint, open, view, pick, click1, send, over, drag, look, find, on, type, box, star, undo, field, cursor } = k, cut = async (...L) => { for (const s of L) await click1(`[data-cut="${s}"]`); };
  const where = async () => JSON.stringify((await look()).tags.map(q => [q.t, Math.round(q.x), Math.round(q.y)]));   // changes when the view moves
  await open([A()]); await pick('A'); await view('3d'); await cut('top', 'front'); check(!errors.length, 'opening 3D with a box selected', errors.join(' | '));
  await over(await find('1\'-7¼"')); let q = await find('1\'-7¼"'); check(q.lit && await cursor() === 'pointer' && /^1'-7¼" to the model\. Click to type/.test(await hint()) && await page.evaluate(() => (document.querySelector('#partTip')?.style.display || 'none') === 'none'), 'under the pointer a number lights up, and not the part behind it', await hint());
  await on('1\'-7¼"'); let e = await field(); const v0 = await where(); await type('wasd ', ''); const v1 = await where(); await key('Escape'); check(e.shown && e.all && e.value === '1\'-7¼"' && v0 === v1, 'a click opens the box to type in, and the letters typed there don\'t fly', v1);
  await on('1\'-7¼"'); await type('2'); let b = await box('A'); check(exact(b.y, 3) && b.x === 30 && b.z0 === 0 && (await look()).tags.some(q => q.t === '2"'), 'the box moves until it is 2" from the wall', say(b)); await undo(); check((await box('A')).y === 20.3 && !(await star()), '(one undo step)');
  await on('2\'-0"'); await type('6'); b = await box('A'); check(exact(b.z1, 54) && b.y === 20.3, 'up and down too', say(b)); await undo();
  q = await on('1\'-6⅝"'); await type('5', ''); await page.mouse.click(q.x, q.y + 90); check(!(await field()).shown && (await box('A')).y === 20.3, 'a click elsewhere closes it, and the box stays'); await pick('A');
  await on('1\'-6⅝"'); await type('5', ''); await page.mouse.click(q.x + 150, q.y, { button: 'right' }); check(!(await field()).shown && (await box('A')).y === 20.3, 'so does the right button'); await key('Escape'); await pick('A');
  q = await find('1\'-6⅝"'); await over(q); await send([['down', q.x, q.y], ['move', q.x + 20, q.y + 20], ['move', q.x + 40, q.y + 30]]); const lit = (await look()).tags.some(t => t.lit); await send([['up', q.x + 40, q.y + 30]]); check(!lit && !(await field()).shown && !(await star()) && !(await look()).tags.length, 'a drag from a number draws a rectangle, as before'); await pick('A');
  // Beside a number is a dot: each gets its own click, and between them the nearer one counts
  const all = await look(), dot = all.round.find(o => o.r === 6); await page.mouse.click(dot.x, dot.y); check(!(await field()).shown, 'a click on a dot of the box isn\'t a click on a number');
  // A finger isn't as exact, so more beside the number counts
  q = await find('1\'-6⅝"'); const w0 = await where(); await send([['down', q.x, q.y + 14], ['move', q.x + 2, q.y + 14], ['up', q.x + 2, q.y + 14]], { touch: true }); e = await field(); await key('Escape'); const w1 = await where(); await drag(q, 60, 0, { touch: true }); const w2 = await where();
  check(e.shown && e.value === '1\'-6⅝"' && w1 === w0 && w2 !== w0 && !(await field()).shown, 'a tap with a finger opens it, a finger that drags turns the view'); await click1('#fitBtn');

  // ---- from all around: no number is outside, under a dot or the arrow, or under another number ----
  const bad = []; let seen = 0;
  for (const [name, boxes] of [['tight', [BOX('A', 30, 3.4, 30, 20, 0, 57.5), BOX('N', 62.1, 5, 20, 20, 0, 40)]], ['open', [A(), BOX('L', 10, 10, 5, 40, 0, 50)]], ['small', [BOX('A', 40, 30, 6, 6, 40, 46), BOX('S', 47, 28, 6, 10, 38, 50)]]]) {
    await open(boxes); await pick('A'); await view('3d'); await cut('top', 'front');
    for (let i = 0; i < 12; i++) {
      await drag({ x: 700, y: 500 }, 65, i % 3 ? 12 : -24, { right: true }); const { tags, round, size } = await look(); seen += tags.length;
      tags.forEach((a, n) => {
        const hid = round.some(o => Math.hypot(Math.max(0, Math.abs(o.x - a.x) - a.w / 2), Math.max(0, Math.abs(o.y - a.y) - 8)) < o.r) || tags.some((c, j) => j > n && Math.abs(a.x - c.x) < (a.w + c.w) / 2 && Math.abs(a.y - c.y) < 16), out = a.x < size.l || a.x > size.l + size.w || a.y < size.t || a.y > size.t + size.h;
        if (hid || out) bad.push(`${name} ${i}: ${a.t}`);
      });
    }
    await cut('top', 'front');
  }
  check(seen > 100 && !bad.length, 'from all around, every number is clear of the handles and of the others', `${seen} numbers${bad.length ? ', covered: ' + bad.join(', ') : ''}`);
});
