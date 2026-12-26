// Copy, cut, paste, duplicate, the arrow keys, typed positions and "Place at a distance…", and how the Select tool
// tells a box select (drag) from moving the view (press and hold, then drag).
import fs from 'node:fs';
import path from 'node:path';
import { check, choices, choose, launch, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, RIBBED } from './stepfixture.mjs';
import { kit } from './views.mjs';

const near = (a, b, tol = 0.15) => Math.abs(a - b) <= tol, exact = (a, b) => Math.abs(a - b) < 1e-3, r2 = v => Math.round(v * 100) / 100;
const last = a => a[a.length - 1];
const say = b => b && `x ${r2(b.x)}, y ${r2(b.y)}, ${r2(b.w)}" × ${r2(b.d)}", ${r2(b.z0)} to ${r2(b.z1)}`;
const W = (id, ax, ay, bx, by, t = 6) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t, flip: false, hide: false });
// A 20' × 13'-4" house (inside faces at 6, 234, 6 and 154) with a 4" partition at x = 150 (faces at 148 and 152),
// a short loose wall, one at 45°, a window, an upper and a base cabinet, and a measurement.
const HOUSE = { v: 1, settings: { grid: 6, snap: true, wallHeight: 96, prec: 0.5, seeThrough: true },
  walls: [W('n1', 0, 0, 150, 0), W('n2', 150, 0, 240, 0), W('e', 240, 0, 240, 160), W('s1', 240, 160, 150, 160), W('s2', 150, 160, 0, 160), W('w', 0, 160, 0, 0), W('p', 150, 0, 150, 160, 4), W('f', 170, 80, 190, 80, 4), W('q', 280, 20, 340, 80, 4)],
  openings: [{ id: 'o', wallId: 'n1', kind: 'window', pos: 20, width: 36, sill: 36, head: 80 }],
  boxes: [{ id: 'A', name: 'SHELF_9', x: 20, y: 20, w: 30, d: 24, z0: 54, z1: 84 }, { id: 'B', x: 80, y: 20, w: 20, d: 24, z0: 0, z1: 36 }, { id: 'D', x: 262, y: 100, w: 20, d: 20, z0: 0, z1: 36 }],
  dims: [{ id: 'm', a: { x: 20, y: 130 }, b: { x: 70, y: 130 }, off: 6 }], labels: [] };
const PLAN = { x0: 0, x1: 340, z0: -160, z1: 0 }, SIDE = { x0: 0, x1: 340, z0: 0, z1: 96 };

export async function move() {
  console.log('\nCopying, nudging and exact positions');
  const dir = tempDir('fps-move-'), house = path.join(dir, 'House.fplan'), van = path.join(dir, 'ribbed.stp');
  fs.writeFileSync(house, JSON.stringify(HOUSE)); fs.writeFileSync(van, makeStep(RIBBED));
  const { app, page, errors } = await launch({ args: [house] });
  try {
    const k = kit(page), { plan, tool, key } = k, at = ([x, y]) => [x, -y];   // plan points as x, y down
    const click = (p, o) => k.click(at(p), o), drag = (l, o) => k.drag(l.map(at), o), get = async (t, id) => (await plan())[t].find(o => o.id === id), box = id => get('boxes', id);
    const field = (s, v) => page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [s, v]);
    const hover = p => page.evaluate(([x, y]) => { const c = document.querySelector('#cv'), r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: r.left + x, clientY: r.top + y })); }, k.px(p));
    const reset = async () => { for (let i = 0; i < 40 && JSON.stringify(await plan()) !== start; i++) await key('Control+z'); await key('Escape'); await k.view('plan', PLAN); };
    await page.waitForFunction(() => /^House/.test(document.title), null, { timeout: 8000 });
    await k.view('plan', PLAN); await tool('select'); await click([100, 100]); await click([35, 32]); await choose(page, 'dims'); await key('Control+z');
    const start = JSON.stringify(await plan()), n = async t => (await plan())[t].length;

    // ---- Select: drag for a box select, press and hold to move the view ----
    await key('Escape'); await drag([[70, 100], [60, 60], [12, 14]]); check(/SHELF_9/.test(await k.panel()), 'dragging on empty space selects what the rectangle touches', (await k.panel()).slice(0, 40));
    await k.hold(at([110, 100]), at([140, 110])); check(/SHELF_9/.test(await k.panel()) && JSON.stringify(await plan()) === start, 'press and hold, then drag, changes nothing in the plan or the selection');
    await key('Escape'); await click([65, 42]); check(/SHELF_9/.test(await k.panel()), 'it moved the view by the same amount');
    await k.view('plan', PLAN); await k.hold(at([90, 32])); check(/2 items selected/.test(await k.panel()), 'press and hold on an item still adds it');

    // ---- copy, paste, cut ----
    await key('Escape'); await click([35, 32]); await key('Control+c'); check(/Copied 1 item/.test(await k.toast()), 'Copy says so', await k.toast());
    await hover(at([112, 101])); await key('Control+v'); let b = last((await plan()).boxes);
    check(await n('boxes') === 4 && near(b.x + b.w / 2, 112, 1.6) && near(b.y + b.d / 2, 101, 1.6) && b.w === 30 && b.d === 24 && b.z0 === 54 && b.z1 === 84 && !b.name, 'Paste puts a copy at the pointer, at the same height', say(b));
    await key('Control+v'); let c = last((await plan()).boxes); check(await n('boxes') === 5 && exact(c.x - b.x, 6) && exact(c.y - b.y, 6), 'a second one is not hidden under the first', say(c));
    await key('Control+z'); await key('Control+z'); check(JSON.stringify(await plan()) === start, 'each paste is one undo step');
    await click([90, 32]); await key('Control+x'); check(await n('boxes') === 2 && !(await box('B')), 'Cut takes it away');
    await hover(at([60, 80])); await key('Control+v'); b = last((await plan()).boxes); check(await n('boxes') === 3 && near(b.x + 10, 60, 1.6) && b.z1 === 36, 'and Paste brings it back', say(b)); await reset();
    // The Edit menu, with the pointer off the drawing
    const wc = r => app.evaluate(({ BrowserWindow }, r) => BrowserWindow.getAllWindows()[0].webContents[r](), r);
    await click([90, 32]); await wc('copy'); await sleep(150); await page.evaluate(() => document.querySelector('#cv').dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, pointerId: 1 }))); await wc('paste'); await sleep(200);
    b = last((await plan()).boxes); check(await n('boxes') === 4 && exact(b.x, 86) && exact(b.y, 26), 'the Edit menu does the same; without a pointer the copy lands beside the original', say(b)); await reset();
    // A text box keeps the normal copy and paste
    await click([90, 32]); await page.click('#bW'); await key('Control+a'); await key('Control+c'); await key('Control+v'); check(await n('boxes') === 3 && await page.inputValue('#bW') === "1'-8\"", 'in a text box they work on the text', await page.inputValue('#bW'));
    await page.evaluate(() => document.activeElement.blur()); await reset();
    // A wall takes its windows along
    await click([100, 0]); await key('Control+c'); await hover(at([262, 134])); await key('Control+v'); let p = await plan(), w = p.walls.find(q => !HOUSE.walls.some(o => o.id === q.id));
    check(p.walls.length === 10 && p.openings.length === 2 && last(p.openings).wallId === w.id && last(p.openings).pos === 20 && exact(w.b.x - w.a.x, 150), 'a copied wall keeps its window', `${p.walls.length} walls, ${p.openings.length} windows`); await reset();
    // A window goes on the wall under the pointer
    await click([38, 0]); await key('Control+c'); await hover(at([240, 81])); await key('Control+v'); let o = last((await plan()).openings); check(o.wallId === 'e' && near(o.pos + 18, 81, 1.6) && o.sill === 36, 'a copied window goes on the wall you point at', `${o.wallId} at ${r2(o.pos)}`); await reset();
    // Several things keep their places relative to each other
    await click([35, 32]); await click([90, 32], { shift: true }); await key('Control+c'); await hover(at([70, 100])); await key('Control+v'); p = await plan(); check(p.boxes.length === 5 && exact(p.boxes[4].x - p.boxes[3].x, 60) && /2 items selected/.test(await k.panel()), 'several items stay together'); await reset();
    // Into a side view: the depth stays, the height follows the pointer, and it stops at the floor
    await click([35, 32]); await key('Control+c'); await k.view('front', SIDE); await hover([111, 51]); await key('Control+v'); b = last((await plan()).boxes);
    check(near(b.x + 15, 111, 1.6) && near((b.z0 + b.z1) / 2, 51, 1.6) && b.y === 20 && b.d === 24, 'pasted in a side view it keeps its depth', say(b));
    await hover([200, 4]); await key('Control+v'); b = last((await plan()).boxes); check(exact(b.z0, 0) && exact(b.z1, 30), 'and stops at the floor', say(b)); await reset();
    await click([45, 136]); await key('Control+c'); await k.view('front', SIDE); await hover([100, 50]); await key('Control+v'); check(await n('dims') === 1 && /only be pasted in the view/.test(await k.toast()), 'a measurement stays in its own view', await k.toast()); await reset();

    // ---- duplicate ----
    await click([35, 32]); await key('Control+d'); await key('Control+d'); p = await plan(); check(p.boxes.length === 5 && exact(p.boxes[3].x, 50) && exact(p.boxes[4].x, 80) && p.boxes.slice(3).every(q => q.y === 20 && q.z0 === 54), 'Duplicate makes a row of boxes that touch', p.boxes.slice(3).map(q => r2(q.x)).join(', ')); await reset();
    await click([38, 0]); await key('Control+d'); await key('Control+d'); p = await plan(); check(p.openings.map(q => q.pos).join() === '20,62,104', 'windows go side by side on their wall', p.openings.map(q => q.pos).join(', '));
    await key('Control+d'); check(await n('openings') === 3 && /no room/.test(await k.toast()), 'until there is no room', await k.toast()); await reset();
    await click([150, 60]); await key('Control+d'); p = await plan(); w = p.walls.filter(q => q.a.x === 174 && q.b.x === 174); check(w.length === 1 && p.walls.length === 12, 'a duplicated wall is 2 feet over and joins the walls it meets', `${p.walls.length} walls`); await reset();

    // ---- arrow keys ----
    await click([35, 32]); for (let i = 0; i < 3; i++) await key('ArrowRight'); check(exact((await box('A')).x, 23), 'an arrow key moves 1"', say(await box('A')));
    await key('Control+z'); check(exact((await box('A')).x, 20), 'presses in a row are one undo step');
    await key('Shift+ArrowDown'); await key('Control+ArrowLeft'); b = await box('A'); check(exact(b.y, 26) && exact(b.x, 19.5), 'with Shift one grid square, with Ctrl the "Round to" step', say(b)); await reset();
    await click([35, 32]); await key('ArrowUp'); await sleep(950); await key('ArrowUp'); await key('Control+z'); check(exact((await box('A')).y, 19), 'after a pause it is a new undo step', say(await box('A'))); await reset();
    await click([35, 32]); await page.click('#bW'); await key('ArrowRight'); check(exact((await box('A')).x, 20), 'not while typing in a text box'); await page.evaluate(() => document.activeElement.blur()); await reset();
    await click([38, 0]); await key('ArrowRight'); await key('ArrowUp'); check((await get('openings', 'o')).pos === 21, 'a window only moves along its wall'); await reset();
    await click([150, 60]); await key('ArrowRight'); await key('ArrowRight'); p = await plan(); check(p.walls.find(q => q.id === 'p').a.x === 152 && p.walls.find(q => q.id === 'n1').b.x === 152 && p.walls.find(q => q.id === 'n2').a.x === 152, 'a wall takes the walls joined to it along'); await reset();
    await click([180, 80]); for (let i = 0; i < 25; i++) await key('ArrowLeft'); await sleep(950); p = await plan(); w = p.walls.find(q => q.id === 'f'); check(w.a.x === 145 && w.b.x === 165 && p.walls.length === 9 && p.walls.find(q => q.id === 'p').b.y === 160, 'moved past another wall it doesn\'t pick it up', `${w.a.x} to ${w.b.x}, ${p.walls.length} walls`); await reset();
    await click([90, 32]); await k.view('front', SIDE); await key('ArrowUp'); await key('ArrowUp'); check((await box('B')).z0 === 2, 'in a side view up and down change the height'); for (let i = 0; i < 5; i++) await key('ArrowDown'); await key('ArrowUp'); b = await box('B'); check(b.z0 === 1 && b.z1 === 37, 'it stops at the floor, and comes straight back up', say(b)); await reset();

    // ---- boxes at the same spot: a click takes the upper one, Tab the next ----
    const piled = path.join(dir, 'Piled.fplan'), bx = (id, x, y, w, d, z0, z1, label) => ({ id, x, y, w, d, z0, z1, ...(label ? { label } : {}) });
    fs.writeFileSync(piled, JSON.stringify({ ...HOUSE, settings: { ...HOUSE.settings, snap: false, seeThrough: false }, walls: [], openings: [], dims: [], boxes: [bx('low', 60, 60, 24, 20, 0, 30, 'Inverter'), bx('mid', 50, 50, 60, 60, 0, 20), bx('roof', 20, 20, 160, 100, 90, 92, 'Roof panel'), bx('far', 220, 20, 30, 20, 10, 40, 'Behind'), bx('near', 215, 100, 40, 20, 0, 60, 'In front')],
      wires: [{ id: 'over', n: 1, sys: '12', pts: [{ x: 50, y: 64, z: 89 }, { x: 100, y: 64, z: 89 }] }, { id: 'front', n: 2, sys: '12', pts: [{ x: 216, y: 120, z: 20 }, { x: 254, y: 120, z: 20 }] }] }));
    await stubDialogs(app, { open: piled, ask: 'discard' }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(() => /^Piled/.test(document.title)); const PILE = { x0: 20, x1: 255, z0: 0, z1: 92 }; await k.view('plan', { ...PILE, z0: -120, z1: -20 }); await key('v');
    const chosen = () => page.evaluate(() => { const n = document.querySelector('#bName'); return n && (n.value || document.querySelector('#bW').value); }), also = () => page.evaluate(() => [...document.querySelectorAll('.pile button')].map(b => b.textContent).join(', ')), S0 = JSON.stringify(await plan()), spot = [72, 70];
    await click(spot); check(await chosen() === 'Roof panel' && await also() === "Box 5'-0\" × 5'-0\", Inverter", 'a click takes the upper box, and the panel offers the others there', `${await chosen()} | ${await also()}`);
    await key('Tab'); const one = await chosen(); await key('Tab'); const two = await chosen(); await key('Tab'); check(one === "5'-0\"" && two === 'Inverter' && await chosen() === 'Roof panel', 'Tab goes through them and starts again', [one, two, await chosen()].join(' > '));
    await key('Tab'); await key('Tab'); const lit = await k.has(at([60, 64]), [96, 165, 250]); await drag([spot, [76, 74], [92, 85]]); b = await box('low'); check(exact(b.x, 80) && exact(b.y, 75) && JSON.stringify((await plan()).boxes.filter(q => q.id !== 'low')) === JSON.stringify(JSON.parse(S0).boxes.filter(q => q.id !== 'low')), 'the one that was picked is dragged, not the one above it', say(b)); check(lit, 'and its outline shows');
    await click([92, 85]); check(await chosen() === 'Inverter' && /Roof panel/.test(await also()), 'a click there keeps it'); await key('Control+z'); check(JSON.stringify(await plan()) === S0, 'moving it is one undo step');
    await drag([[84, 80], [90, 84], [94, 88]]); b = await box('low'); check(exact(b.x, 60) && exact(b.w, 34) && exact(b.d, 28), 'its corners resize it, though another box covers them', say(b)); await key('Control+z');
    await click([140, 100]); check(await chosen() === 'Roof panel' && await also() === '', 'elsewhere on the upper box it is that one again'); await click(spot); check(await chosen() === 'Roof panel', 'and then also at the same spot');
    const run = async i => JSON.stringify((await plan()).wires[i].pts), w0 = await run(0), w1 = await run(1); await click([72, 64]); check(/Power12 V48 V/.test(await k.panel()) && !(await chosen()), 'a wire that runs over them comes first');
    await click(spot); await key('Tab'); await key('Tab'); await drag([[72, 64], [72, 70], [72, 84]]); b = await box('low'); check(exact(b.y, 80) && await run(0) === w0, 'but not at a box that was picked', say(b)); await key('Control+z'); await key('Escape'); await click(spot);
    await page.evaluate(() => [...document.querySelectorAll('.pile button')].find(b => /Inverter/.test(b.textContent)).click()); check(await chosen() === 'Inverter', 'a click on a name in the panel picks that one'); await page.fill('#bName', 'Big inverter'); await page.keyboard.press('Enter'); await drag([spot, [72, 80], [72, 90]]); b = await box('low'); check(exact(b.y, 80) && b.label === 'Big inverter', 'it stays picked while it is changed', say(b)); await key('Control+z'); await key('Control+z');
    await key('Escape'); await click(spot); await key('Shift+Tab'); await key('Escape'); await click([30, 110]); await key('Tab'); check(await chosen() === 'Roof panel' && await page.evaluate(() => document.activeElement === document.body), 'Tab stays on the box where there is only one'); await key('Escape'); await key('Tab'); check(await chosen() === 'Roof panel', 'and selects it'); await key('Escape'); await hover(at([200, 60])); await key('Tab'); check(!(await chosen()) && JSON.stringify(await plan()) === S0, 'beside them it selects nothing'); await page.evaluate(() => document.activeElement.blur());
    await menuClick(app, 'File', 'Item list…'); await page.waitForSelector('#ilTable tbody tr'); await page.evaluate(() => [...document.querySelectorAll('#ilTable tbody tr')].find(r => /Inverter/.test(r.textContent)).click()); await drag([spot, [76, 74], [92, 85]]); b = await box('low'); check(await chosen() === 'Inverter' && exact(b.x, 80), 'a box that was chosen in the item list can be dragged there too', say(b)); await key('Control+z');
    await k.view('front', PILE); await k.click([235, 30]); check(await chosen() === 'In front' && await also() === 'Behind', 'in a side view the nearest one is taken', `${await chosen()} | ${await also()}`); await key('Tab'); check(await chosen() === 'Behind', 'and Tab takes the one behind it'); await k.drag([[235, 20], [235, 30], [235, 40]]); b = await box('far'); check(exact(b.z0, 30) && b.x === 220 && await run(1) === w1, 'which can be moved there, also by a spot where a wire runs over it', say(b)); await key('Control+z');
    await k.view('back', { ...PILE, x0: -255, x1: -20 }); await k.click([-235, 30]); check(await chosen() === 'Behind' && await also() === 'In front' && JSON.stringify(await plan()) === S0, 'from the other side it is the other way round', await chosen());
    await stubDialogs(app, { open: house, ask: 'discard' }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(() => /^House/.test(document.title)); await k.view('plan', PLAN); await key('v'); await key('Escape'); check(JSON.stringify((await plan()).boxes) === JSON.stringify(JSON.parse(start).boxes), 'nothing of this stays behind');

    // ---- typed positions ----
    await click([35, 32]); const from = () => page.evaluate(() => ['#bX', '#bY'].map(s => { const r = document.querySelector(s).closest('.row'); return `${r.querySelector('label').textContent}: ${r.title}`; }).join(' | ')); check(await page.inputValue('#bX') === "1'-8\"" && await from() === 'From the left side: From the outside of the walls on that side | From the back: From the outside of the walls on that side', 'a box shows where it is, from two sides of the house', `${await page.inputValue('#bX')} ${await from()}`);
    await field('#bX', "2'3½"); await field('#bY', '18.25'); b = await box('A'); check(exact(b.x, 27.5) && exact(b.y, 18.25) && b.w === 30, 'and moves to a typed position', say(b));
    await field('#bX', '-40'); check(exact((await box('A')).x, -40), 'also outside the walls'); await reset();
    await click([38, 0]); check(await page.inputValue('#oEnd') === "7'-10\"", 'a window shows the distance to the other end of its wall', await page.inputValue('#oEnd')); await field('#oEnd', '10'); check((await get('openings', 'o')).pos === 104, 'which can be typed too'); await reset();

    // ---- place at a distance ----
    const pick = async (p, want, o) => { await key('m'); await k.click(p, o); await page.waitForFunction(() => document.activeElement.id === 'distBox', null, { timeout: 3000 }).catch(() => {}); const now = await page.inputValue('#distBox'); if (want !== null) { await page.fill('#distBox', want); await key('Enter'); } return now; };
    await key('Escape'); await key('m'); check(/Select a box, wall/.test(await k.toast()), 'it asks for something to place', await k.toast());
    await click([35, 32]); let was = await pick(at([3, 90]), '12½'); b = await box('A'); check(was === "1'-2\"" && exact(b.x, 18.5) && b.y === 20, 'a box goes exactly 12½" from the face of a wall', `${was} before; ${say(b)}`);
    check(!(await page.evaluate(() => document.querySelector('#distBox').style.display === 'block')) && /^Select/.test(await k.hint()), 'then it is done', await k.hint());
    was = await pick(at([80, 34]), '3'); b = await box('A'); check(exact(b.x + b.w, 77), 'or 3" from another box', `${was} before; ${say(b)}`);
    await pick(at([150, 120]), '0'); b = await box('A'); check(exact(b.x + b.w, 148), '0 makes it touch: the near face of the partition', say(b));
    await key('Control+z'); check(exact((await box('A')).x, 47), 'one undo step'); await reset();
    await click([35, 32]); await menuClick(app, 'Edit', 'Place at a distance…'); await click([3, 90]); await sleep(80); await click([60, 157]); await sleep(80); was = await page.inputValue('#distBox'); check(was === "9'-2\"", 'clicking something else measures from that instead', was);
    await key('Escape'); check(JSON.stringify(await plan()) === start && /^Select/.test(await k.hint()), 'Esc leaves everything as it was'); await reset();
    await click([38, 0]); was = await pick(at([150, 60]), "2'"); check(was === "7'-8\"" && exact((await get('openings', 'o')).pos, 88), 'a window goes 2\' from the partition', `${was} before, at ${r2((await get('openings', 'o')).pos)}`); await reset();
    await click([150, 60]); was = await pick(at([3, 90]), "10'"); p = await plan(); check(was === "11'-10\"" && exact(p.walls.find(q => q.id === 'p').a.x, 128) && exact(p.walls.find(q => q.id === 's2').a.x, 128), 'a partition goes 10\' from the outside wall, face to face', `${was} before, now at x ${r2(p.walls.find(q => q.id === 'p').a.x)}`); await reset();
    await click([272, 110]); await pick(at([310, 50]), '10'); b = await box('D'); const off = Math.min(...[[b.x, b.y], [b.x + 20, b.y], [b.x + 20, b.y + 20], [b.x, b.y + 20]].map(([x, y]) => ((y - 20) - (x - 280)) / Math.SQRT2)); was = await pick(at([310, 50]), null); await key('Escape');
    check(was === '10"' && (exact(off, 10) || exact(off, 14)), 'also from a wall at an angle, to its nearest corner', `${r2(off)}" from the wall's line`); await reset();
    await click([90, 32]); await k.view('front', SIDE); await pick([200, 0], '20'); check((await box('B')).z0 === 20, 'in a side view: 20" above the floor');
    await pick([50, 70], '5'); b = await box('B'); check(exact(b.x, 55), '5" beside another box', say(b)); await reset();

    // ---- into another plan, and with an imported model ----
    await click([35, 32]); await key('Control+c'); await stubDialogs(app, { ask: 'discard' }); await menuClick(app, 'File', 'New'); await page.waitForFunction(() => /^Untitled/.test(document.title), null, { timeout: 8000 });
    await key('Control+v'); check(await n('boxes') === 1, 'a copy can be pasted into another plan'); await key('Control+z');
    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, van);
    await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 }); await k.click1('#stGo');
    await page.waitForFunction(() => { const g = document.querySelector('.sideGrid'); return g && g.dataset.ready; }, null, { timeout: 60000, polling: 100 }); await k.click1('#mClose');
    const VAN = { x0: 0, x1: 100, z0: -60, z1: 0 }; await k.view('plan', VAN); await tool('box'); await drag([[20, 20], [30, 30], [44, 39]]); await tool('select'); const id = last((await plan()).boxes).id;
    was = await pick(at([70, 1.3]), '12½'); b = await box(id); check(exact(b.y, 13.5), 'a box goes 12½" from the inside of the imported model\'s wall', `${was} before; ${say(b)}`);
    check(/From the outermost point of the imported model/.test(await from()) && await page.inputValue('#bY') === "1'-1½\"", 'positions are from the sides of the model', `${await page.inputValue('#bY')} ${await from()}`);
    await k.view('front', { ...VAN, z0: 0, z1: 76 }); await pick([70, 74.7], '4'); b = await box(id); check(exact(b.z1, 71), 'and 4" below its roof', say(b));
    await pick([70, 74.7], '60'); b = await box(id); check(exact(b.z0, 0) && /can't go that far/.test(await k.toast()), 'it stops at the floor and says so', `${await k.toast()} ${say(b)}`);
    check(errors.length === 0, 'no page errors', errors.join(' | '));
    await stubDialogs(app, { ask: 'discard' });
  } finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
