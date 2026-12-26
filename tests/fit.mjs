// The fit check: boxes that go into the imported model turn red, the selected box shows the room on each side of it,
// and boxes catch on the model's real shape. First the geometry on its own, then in the app.
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, shapesRead, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, RIBBED } from './stepfixture.mjs';
import { kit } from './views.mjs';
import { inside, meets, trims } from '../src/step/solids.js';

const exact = (a, b) => Math.abs(a - b) < 1e-3, near = (a, b, tol = 0.15) => Math.abs(a - b) <= tol, r2 = v => Math.round(v * 100) / 100;
const say = b => b && `x ${r2(b.x)}, y ${r2(b.y)}, ${r2(b.w)}" × ${r2(b.d)}", ${r2(b.z0)} to ${r2(b.z1)}`;
// A model part from triangles, each three points.
const part = (...tris) => { const pos = new Float32Array(tris.flat(2)), bb = [0, 1, 2].map(a => Math.min(...tris.flat().map(p => p[a]))).concat([0, 1, 2].map(a => Math.max(...tris.flat().map(p => p[a])))); return { pos, idx: Uint32Array.from({ length: tris.length * 3 }, (_, i) => i), bb }; };
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]];

function geometry() {
  const B = [0, 0, 0, 10, 20, 30], cut = (items, box = B) => { const q = inside(items, box); return q && trims(q, box).map(r2).join(); };
  // Flat sheets far bigger than the box, so that no corner of a triangle is inside it.
  const wall = x => part(...quad([x, -500, -500], [x, 500, -500], [x, 500, 500], [x, -500, 500])), level = z => part(...quad([-500, -500, z], [500, -500, z], [500, 500, z], [-500, 500, z]));
  check(cut([wall(2)]) === '2,0,0,0,0,0' && cut([wall(9)]) === '0,0,0,1,0,0' && cut([wall(-1)]) === null && cut([wall(11)]) === null, 'a sheet through the box is found, with how far in it is and on which side');
  check(cut([wall(1), wall(9.5), level(28)]) === '1,0,0,0.5,0,2', 'three sheets come off three sides', cut([wall(1), wall(9.5), level(28)]));
  // A wall that leans in toward the top: x = z / 10, so 3" in at the top of the box
  const lean = part(...quad([-50, -500, -500], [-50, 500, -500], [50, 500, 500], [50, -500, 500]));
  check(cut([lean]) === '3,0,0,0,0,0', 'a leaning wall counts for its whole height: 3" in at the top, not "over the top"', cut([lean]));
  const m = (items, i, box = B, from = box[i], facing) => { const r = meets(items, box, i, from, undefined, facing); return r && r2(r.at); };
  check(m([lean], 0, [10, 0, 0, 20, 20, 30]) === 3 && m([lean], 0, [10, 0, 0, 20, 20, 10]) === 1 && m([wall(-4)], 0) === -4 && m([wall(-4)], 3) === null, 'the room beside a box is up to the nearest point along its whole side');
  const post = part(...quad([20, 9, 5], [20, 11, 5], [20, 11, 6], [20, 9, 6]));
  check(m([wall(50), post], 3) === 20 && m([wall(50), post], 3, [0, 0, 7, 10, 20, 30]) === 50, 'something small in the way counts, and not when the box passes over it');
  check(m([wall(5), level(40)], 5, B, 30, true) === 40, 'going up, a wall is no ceiling');
  // Many triangles: the runs of 64 must not lose any
  const grid = []; for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) grid.push(...quad([i, j, 5], [i + 1, j, 5], [i + 1, j + 1, 5], [i, j + 1, 5]));
  const q = inside([part(...grid)], [10.5, 10.5, 0, 20.5, 20.5, 10]); let area = 0, c = 0;
  for (const e of q.ends) { const p = []; for (; c < e; c++) p.push(q.pts.slice(c * 3, c * 3 + 3)); let a = 0; p.forEach((s, i) => { const t = p[(i + 1) % p.length]; a += s[0] * t[1] - t[0] * s[1]; }); area += Math.abs(a) / 2; }
  check(near(area, 100, 1e-6), 'of a mesh of 7,200 triangles exactly the part inside the box is kept', `${r2(area)} of 100 square inches`);
}

// The ribbed van with its floor at 0: inside faces of the walls at y 1 and 59, roof at 60", and at y 45–55 a rib at 55".
const BOX = (id, x, y, w, d, z0, z1, more) => ({ id, x, y, w, d, z0, z1, ...more });
const PLAN = { x0: 0, x1: 100, z0: -60, z1: 0 }, FRONT = { x0: 0, x1: 100, z0: -15, z1: 61 }, LEFT = { x0: 0, x1: 60, z0: -15, z1: 61 };
const RED = [248, 113, 113], GREEN = [74, 222, 128];

export async function fit() {
  console.log('\nThe fit check');
  geometry();
  const dir = tempDir('fps-fit-'), van = path.join(dir, 'ribbed.stp'), base = path.join(dir, 'Base.fplan');
  fs.writeFileSync(van, makeStep(RIBBED));
  const { app, page, errors } = await launch();
  try {
    const k = kit(page), { plan, drag, tool, key, n } = k, at = ([x, y]) => [x, -y], click = p => k.click(at(p));
    const field = (s, v) => page.evaluate(([s, v]) => { const e = document.querySelector(s); if (e.type === 'checkbox') { e.click(); return; } e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [s, v]);
    const room = () => page.evaluate(() => { const e = document.querySelector('#fitBox'); return e ? { head: e.querySelector('.fitHead').textContent, ...Object.fromEntries([...e.querySelectorAll('.fitRow')].map(r => [r.querySelector('span').textContent, r.querySelector('b').textContent])) } : null; });
    const all = r => (r ? Object.entries(r).map(([a, b]) => `${a}: ${b}`).join(' | ') : 'none'), badLine = () => page.evaluate(() => document.querySelector('#uBad')?.textContent || '');
    const box = async id => (await plan()).boxes.find(b => b.id === id);
    await stubDialogs(app, { open: van, save: base }); await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 });
    await k.click1('#stGo'); await page.waitForSelector('.sideGrid', { timeout: 60000 }); await k.click1('#mClose'); await field('#uFloor', '15"');
    await menuClick(app, 'File', 'Save'); await page.waitForFunction(() => /^Base\.fplan —/.test(document.title), null, { timeout: 8000 });
    // Open the same model with these boxes and walls
    let count = 0; const open = async (boxes, more = {}) => { const name = `Fit${++count}`, f = path.join(dir, name + '.fplan'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(base, 'utf8')), boxes, ...more })); await stubDialogs(app, { open: f, ask: 'discard' }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(t => document.title.startsWith(t + '.fplan —') && document.querySelector('#uFy'), name, { timeout: 8000 }); await shapesRead(page); await k.view('plan', PLAN); await tool('select'); };

    // ---- the room around a box ----
    await open([BOX('A', 20, 10.3, 30, 20, 0, 36)]); check(await room() === null, 'nothing selected, no list'); await click([35, 20]); let r = await room();
    check(r && r.head === 'Room around it' && r.Above === '2\'-0" to the model' && r.Below === 'on the floor' && r['Toward Back'] === '9¼" to the model' && r['Toward Front'] === '2\'-4⅝" to the model' && r['Toward Left'] === 'open' && r['Toward Right'] === 'open', 'a box on the floor: every side is measured, rounded down to ⅛"', all(r));
    check(await k.has(at([27.5, 5]), GREEN) && await k.has(at([27.5, 45]), GREEN) && !(await k.has(at([10, 25]), GREEN)), 'the plan shows the distances to both walls');
    await k.view('front', FRONT); check(await k.has([27.5, 48], GREEN) && !(await k.has([27.5, 48], RED)), 'the Front view shows the distance to the roof');
    await field('#bZ0', '6"'); r = await room(); check(r.Below === '6" to the floor', 'lifted, it says how far the floor is', r.Below); await key('Control+z'); await key('Escape');
    check(!(await k.has([27.5, 48], GREEN)), 'they go away with the selection');

    // ---- going into the model where the slice doesn't show it ----
    await open([BOX('B', 20, 30, 30, 20, 0, 57), BOX('G', 60, 20, 20, 20, 0, 59.95), BOX('N', 60, 45, 20, 10, 50, 58, { name: 'RACK_9' })]);
    check(/^1 box goes into the model/.test(await badLine()), 'the panel counts what doesn\'t fit: not a box that only touches, nor one made from a part of the model', await badLine());
    await click([35, 42]); r = await room();
    check(/Doesn’t fit/.test(r.head) && r.Above === '2" into the model' && r.Below === 'on the floor' && r['Toward Front'] === '9" to the model', 'under the rib it goes 2" into the model, though the slice through its middle is clear', all(r));
    await k.view('front', FRONT); check(await k.has([30, 56], RED) && await k.has([70, 30], [142, 154, 174]) && !(await k.has([70, 30], RED)), 'the part that goes in is red, the box that fits is not');
    // That red is kept as a picture, so it has to be the right one after every change of the view. The rib's underside is at 55".
    const spot = k.px([30, 56]), one = k.n(1), solid = (up, [x, y] = [0, 0]) => page.evaluate(([x, y]) => { const r = devicePixelRatio, d = document.querySelector('#cv').getContext('2d').getImageData(Math.round(x * r), Math.round(y * r), 1, 1).data; return d[0] > 235 && Math.abs(d[1] - 113) < 12; }, [spot[0] + x, spot[1] + y - up]);
    const edge = async (zoom, by) => { const u = zoom / one; return [await solid(-1 * u + 3, by), await solid(-1 * u - 4, by)].join(); };   // just above and just below the underside
    const wheel = f => page.evaluate(([[x, y], d]) => { const c = document.querySelector('#cv'), r = c.getBoundingClientRect(); c.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: d, clientX: r.left + x, clientY: r.top + y })); }, [spot, -Math.log(f) / 0.0015]);
    const was = await edge(1); await wheel(6); const closer = await edge(6); await tool('pan'); await drag([[40, 30], [38, 28], [40 + 40 * one, 30 - 25 * one]]); const moved = await edge(6, [40, 25]);
    check([was, closer, moved].every(e => e === 'true,false'), 'zoomed in and moved, the red still ends exactly at the rib', [was, closer, moved].join(' | '));
    const painted = await page.evaluate(() => {   // how often it is made again while the pointer moves
      const C = CanvasRenderingContext2D.prototype, old = C.putImageData, cv = document.querySelector('#cv'), r = cv.getBoundingClientRect(); let n = 0; C.putImageData = function (...a) { n++; return old.apply(this, a); };
      document.querySelector('[data-tool="dim"]').click(); for (let i = 0; i < 12; i++) { cv.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: r.left + 200 + i * 9, clientY: r.top + 200 })); cv.getContext('2d').getImageData(0, 0, 1, 1); }
      const still = n; cv.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100, clientX: r.left + 200, clientY: r.top + 200 })); C.putImageData = old; return [still, n - still].join();
    });
    check(painted === '0,1', 'and it is worked out again for a zoom, but not for every move of the pointer', painted); await tool('select'); await k.view('plan', PLAN); await key('Escape'); await click([35, 42]);
    await k.view('left', LEFT); check(await k.has([47.5, 56], RED) && !(await k.has([35, 56], RED)), 'from the left it is red only at the rib');
    await field('#bZ1', '55"'); r = await room(); check(r.head === 'Room around it' && r.Above === 'touching the model' && !(await badLine()), 'cut down to the rib it fits', all(r)); await key('Control+z');
    await key('Escape'); await menuClick(app, 'File', 'Export PDF…'); await page.waitForSelector('#pPrev svg', { timeout: 10000 });
    check(!/#f87171|#dc2626|248, ?113/i.test(await page.evaluate(() => document.querySelector('#pPrev').innerHTML)), 'the PDF has no red'); await page.evaluate(() => { document.querySelector('#modal').style.display = 'none'; });
    await field('#uFit'); check(!(await badLine()) && !(await k.has([47.5, 56], RED)) && (await plan()).underlay.noFit === true, '"Check that boxes fit" turns it off'); await k.view('plan', PLAN); await click([35, 42]); check(await room() === null, 'and the list too');
    await key('Control+z'); check(!!(await badLine()) && !('noFit' in (await plan()).underlay), 'Undo turns it back on');
    await field('#uShow'); check(!(await badLine()) && await room() === null, 'with the model hidden nothing is checked'); await key('Control+z');

    // ---- other boxes, walls, and the names of the sides ----
    const W = (id, ax, ay, bx, by, t = 4) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t, flip: false, hide: false });
    await open([BOX('A', 40, 20, 20, 20, 0, 36), BOX('L', 10, 30, 20, 25, 0, 30), BOX('S', 45, 25, 10, 10, 30, 40), BOX('U', 48, 20, 20, 20, 50, 58), BOX('H', 62, 20, 5, 5, 40, 50)], { walls: [W('w', 80, 2, 80, 58), W('v', 75, 30, 75, 40)], settings: { ...JSON.parse(fs.readFileSync(base, 'utf8')).settings, wallAlign: 'center' }, sides: { front: 'left', back: 'right', left: 'front', right: 'back' } });
    await click([42, 22]); r = await room();
    check(r['Toward Front'] === '10" to a box' && r['Toward Back'] === '1\'-1" to a wall' && r.Above === '1\'-2" to a box' && r['Toward Left'] === '1\'-7" to the model' && r['Toward Right'] === '1\'-7" to the model', 'other boxes and walls in the way count, with the names the sides have', all(r));
    // A wall at 45° along x + y = 70, with its face at 67.2: the box's lower right corner meets it first, at 66
    await open([BOX('A', 20, 10, 20, 16, 0, 36)], { walls: [W('q', 60, 10, 20, 50)], settings: { ...JSON.parse(fs.readFileSync(base, 'utf8')).settings, wallAlign: 'center' } }); await click([30, 20]); r = await room();
    check(r['Toward Right'] === '1¼" to a wall' && r['Toward Front'] === '1¼" to a wall', 'an angled wall counts where the box would touch it', all(r));

    // ---- catching: the whole box counts ----
    await open([BOX('C', 20, 30, 30, 20, 0, 40), BOX('D', 60, 20, 20, 20, 0, 36), BOX('E', 85, 32, 10, 10, 0, 30)]);
    await k.view('front', FRONT); await drag([[22, 40], [22, 45], [22, 55 - n(6)]]); let b = await box('C'); check(exact(b.z1, 55), 'pulled up, the top stops at the rib, although the slice there shows the roof', say(b)); await key('Control+z');
    await k.view('plan', PLAN); await drag([[75, 25], [75, 15], [75, 25 - 19 + n(6)]].map(at)); b = await box('D'); check(exact(b.y, 1) && exact(b.x, 60) && !(await badLine()), 'moved in the plan, a box stops against the wall of the model', say(b)); await key('Control+z');
    await drag([[75, 25], [79, 25], [80 - n(5), 25]].map(at)); b = await box('D'); check(exact(b.x + b.w, 85), 'and flush against another box', say(b));
    await key('Control+z'); await drag([[75, 25], [75, 33], [75, 25 + 12 - n(5)]].map(at)); b = await box('D'); check(exact(b.y, 32), 'or in line with it', say(b)); await key('Control+z');
    await field('#sSnap'); await drag([[75, 25], [75, 15], [75, 25 - 19 + n(6)]].map(at)); b = await box('D'); check(near(b.y, 1 + n(6), n(1)), 'with "Snap to grid" off nothing catches', say(b)); await field('#sSnap'); await key('Control+z');
    await tool('box'); await k.view('left', LEFT); await key('Escape'); await tool('box'); await drag([[46, 0.4], [50, 30], [57, 55 - n(6)]]); b = (await plan()).boxes.at(-1); check(exact(b.z0, 0) && exact(b.z1, 55), 'a box drawn under the rib stops at it', say(b));
    // Past the wall it can go in all the same: the check only warns
    await tool('select'); await k.view('plan', PLAN); await drag([[75, 25], [75, 15], [75, 1.5]].map(at)); await key('Escape'); b = await box('D'); check(b.y < 0 && /1 box goes/.test(await badLine()), 'dragged further it goes in, and turns red', `${say(b)}; ${await badLine()}`);

    // ---- 3D, and a plan without a model ----
    await k.click1('#views button[data-mode="3d"]'); await page.waitForTimeout(1500); check(!errors.length, '3D opens with a box that doesn\'t fit', errors.join(' | '));
    await k.click1('#views button[data-mode="plan"]'); await k.click1('[data-more]'); await k.click1('#popup [data-do="remove"]'); await click([90, 37]); check(await room() === null && !('underlay' in (await plan())), 'without a model there is no fit check');
    check(!errors.length, 'no errors in the page', errors.join(' | '));
  } finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
