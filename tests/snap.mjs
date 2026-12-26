// Placing things: a point goes exactly where the pointer is, and is pulled onto a grid line only when it
// is close to one. Walls, boxes, doors and windows, moves, resizes and the side views all follow this.
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, tempDir } from './lib.mjs';

const near = (a, b, tol = 0.1) => Math.abs(a - b) <= tol;
const exact = (a, b) => Math.abs(a - b) < 1e-6;
const r2 = v => Math.round(v * 100) / 100;

// Two walls 60" long, 40" apart, give a known scale after Fit; everything else is drawn between them.
const wall = (id, y) => ({ id, a: { x: 0, y }, b: { x: 60, y }, t: 1, flip: false, hide: false });
const PLAN = { v: 1, settings: { grid: 5, gridUnit: 'in', snap: true, thick: 1, wallHeight: 40 }, walls: [wall('top', 0), wall('bottom', 40)] };

export async function snap() {
  console.log('\nPlacing with a light pull to the grid');
  const dir = tempDir(), file = path.join(dir, 'snap.fplan');
  fs.writeFileSync(file, JSON.stringify(PLAN));
  const { app, page, errors } = await launch({ args: [file] });
  try {
    await page.waitForFunction(() => /snap\.fplan/.test(document.title));
    const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher')));
    const tool = t => page.evaluate(t => document.querySelector(`[data-tool="${t}"]`).click(), t);
    // A hidden window can be slow to tell the canvas its final size; Fit must not run before that.
    const settled = () => page.waitForFunction(() => { const c = document.querySelector('#cv'); return Math.abs(c.height / devicePixelRatio - c.getBoundingClientRect().height) < 1; }, null, { polling: 50, timeout: 15000 });
    const view = async m => { await settled(); await page.evaluate(m => { document.querySelector(`#views button[data-mode="${m}"]`).click(); document.querySelector('#fitBtn').click(); }, m); };
    const undo = () => page.keyboard.press('Control+z');
    // Plan inches (or side-view inches: x, -height) to canvas pixels, the way fit() does it.
    let box = { x0: 0, y0: 0, x1: 60, y1: 40 }, size = null;
    const setFrame = async b => { box = b; size = await page.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(); return [r.width, r.height]; }); };
    const scale = () => Math.min((size[0] - 180) / (box.x1 - box.x0), (size[1] - 180) / (box.y1 - box.y0));
    const px = ([x, y]) => [size[0] / 2 + (x - (box.x0 + box.x1) / 2) * scale(), size[1] / 2 + (y - (box.y0 + box.y1) / 2) * scale()];
    const pointer = list => page.evaluate(list => {
      const cv = document.querySelector('#cv'), r = cv.getBoundingClientRect();
      for (const [type, x, y] of list) cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + x, clientY: r.top + y }));
    }, list);
    const click = p => { const q = px(p); return pointer([['pointermove', ...q], ['pointerdown', ...q], ['pointerup', ...q]]); };
    const drag = (...pts) => { const q = pts.map(px), l = q[q.length - 1]; return pointer([['pointermove', ...q[0]], ['pointerdown', ...q[0]], ...q.slice(1).map(p => ['pointermove', ...p]), ['pointerup', ...l]]); };
    const newWalls = async () => (await plan()).walls.filter(w => w.id !== 'top' && w.id !== 'bottom');
    const last = a => a[a.length - 1];
    await view('plan'); await setFrame(box);
    const n = px5 => px5 / scale();   // pixels to inches
    check(scale() * 5 > 40, 'grid squares are big enough on screen to test between the lines', `${r2(scale() * 5)} px`);

    // ---- walls ----
    await tool('wall'); await click([7.3, 12.4]); await click([15.6, 12.4]); await page.keyboard.press('Escape');
    let w = last(await newWalls());
    check(w && near(w.a.x, 7.3) && near(w.a.y, 12.4), 'a wall starts off the grid, where it was clicked', w && `${r2(w.a.x)}, ${r2(w.a.y)}`);
    check(w && near(w.b.x - w.a.x, 8.3, 0.15) && exact(w.a.y, w.b.y), 'and ends off the grid: 8.3" long, not 5" or 10", and straight', w && `${r2(w.b.x - w.a.x)}"`);
    await undo();
    await tool('wall'); await click([7.3, 12.4]); await click([20 + n(5), 12.4]); await page.keyboard.press('Escape');
    w = last(await newWalls());
    check(w && exact(w.b.x, 20) && near(w.a.x, 7.3), 'ending 5 px from a grid line lands exactly on that line, not on a multiple of 5" from the start', w && `ends at ${w.b.x}, length ${r2(w.b.x - w.a.x)}"`);
    await undo();
    await tool('wall'); await click([10 + n(4), 15 - n(4)]); await click([10 + n(4), 22.2]); await page.keyboard.press('Escape');
    w = last(await newWalls());
    check(w && exact(w.a.x, 10) && exact(w.a.y, 15) && near(w.b.y, 22.2), 'starting near a grid point lands exactly on it', w && `${w.a.x}, ${w.a.y} to ${r2(w.b.y)}`);
    await undo();
    await tool('wall'); await click([10 + n(14), 15 + n(14)]); await click([30.4, 15 + n(14)]); await page.keyboard.press('Escape');
    w = last(await newWalls());
    check(w && !exact(w.a.x, 10) && !exact(w.a.y, 15), 'the pull is light: 14 px away from the grid point stays free', w && `${r2(w.a.x)}, ${r2(w.a.y)}`);
    await undo();
    const before = (await plan()).walls.length;
    await tool('wall'); await click([32.3, 22.2]); await click([32.3 + n(3), 22.2 + n(2)]); await tool('select');
    check((await plan()).walls.length === before, 'clicking the start again with a slightly moved hand makes no tiny wall');
    const angle = v => page.evaluate(v => { const s = document.querySelector('#sAngle'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    await angle('free'); await tool('wall'); await click([32.3, 22.2]); await click([32.3 + n(3), 22.2 + n(2)]); await tool('select');
    check((await plan()).walls.length === before, 'the same with "Any angle"');
    await tool('wall'); await click([32.3, 22.2]); await click([41.4, 27.7]); await page.keyboard.press('Escape');
    w = last(await newWalls());
    check(w && near(w.a.x, 32.3) && near(w.b.x, 41.4) && near(w.b.y, 27.7), '"Any angle": both ends exactly where they were clicked', w && `${r2(w.b.x)}, ${r2(w.b.y)}`);
    await undo(); await angle('90');
    await tool('wall'); await click([22.7, 0]); await click([22.7, 8.8]); await page.keyboard.press('Escape');
    let W = (await plan()).walls, down = W.find(q => near(q.b.y, 8.8) || near(q.a.y, 8.8));
    check(down && near(down.a.x, 22.7) && exact(down.a.y, 0), 'starting on another wall: free along it', down && `${r2(down.a.x)}`);
    await undo();
    await tool('wall'); await click([25 + n(5), 0]); await click([25 + n(5), 8.8]); await page.keyboard.press('Escape');
    W = (await plan()).walls; down = W.find(q => near(q.b.y, 8.8) || near(q.a.y, 8.8));
    check(down && exact(down.a.x, 25) && exact(down.a.y, 0), 'and pulled to where a grid line crosses it', down && `${down.a.x}`);
    await undo();

    // ---- end handle ----
    await tool('wall'); await click([7.3, 12.4]); await click([17.6, 12.4]); await page.keyboard.press('Escape'); await tool('select');
    await click([12, 12.4]); await drag([17.6, 12.4], [19, 12.4], [22.3, 12.4 + n(5)]);
    w = last(await newWalls());
    check(w && near(w.b.x, 22.3) && exact(w.b.y, w.a.y), 'stretching a wall by its end: any length, and it stays straight', w && `${r2(w.b.x - w.a.x)}"`);
    await undo(); await undo();

    // ---- boxes ----
    await tool('box'); await drag([31.2, 11.3], [33, 13], [38.9, 17.8]);
    let b = last((await plan()).boxes);
    check(b && near(b.x, 31.2) && near(b.y, 11.3) && near(b.w, 7.7, 0.15) && near(b.d, 6.5, 0.15), 'a box can be any size, anywhere', b && `${r2(b.w)}" × ${r2(b.d)}"`);
    await undo();
    await tool('box'); await drag([30 + n(5), 10 - n(5)], [33, 13], [40 - n(5), 17.8]);
    b = last((await plan()).boxes);
    check(b && exact(b.x, 30) && exact(b.y, 10) && exact(b.w, 10) && near(b.d, 7.8), 'its corners are pulled to grid lines nearby', b && `${b.x}, ${b.y}, ${b.w}" × ${r2(b.d)}"`);
    await tool('select'); await drag([35, 14], [36, 14], [37.3, 14 + n(4)]);
    b = last((await plan()).boxes);
    check(b && near(b.x, 32.3) && exact(b.y, 10), 'moving it goes any distance, and an axis that is barely dragged stays put', b && `${r2(b.x)}, ${b.y}`);
    await drag([36, 14], [40, 14], [38.7 + n(3), 14]);
    b = last((await plan()).boxes);
    check(b && exact(b.x, 35), 'and is pulled when an edge comes near a grid line', b && `${b.x}`);
    await undo(); await undo(); await undo();

    // ---- doors and windows (36" wide window on the 60" wall) ----
    await tool('window'); await click([30.6, 0]);
    let o = last((await plan()).openings);
    check(o && near(o.pos, 12.6), 'a window goes where it was clicked', o && `starts at ${r2(o.pos)}"`);
    await undo(); await tool('window'); await click([33 - n(4), 0]);
    o = last((await plan()).openings);
    check(o && exact(o.pos, 15), 'and an edge near a grid line is pulled onto it', o && `starts at ${o.pos}"`);
    await tool('select'); await drag([30, 0], [31, 0], [33.4, 0]);
    o = last((await plan()).openings);
    check(o && near(o.pos, 18.4), 'it slides freely along the wall', o && `starts at ${r2(o.pos)}"`);
    await undo(); await undo();

    // ---- side view: the 40" high wall seen from the front ----
    await view('front'); await setFrame({ x0: 0, y0: -40, x1: 60, y1: 0 });
    const top = async () => (await plan()).walls.find(q => q.h)?.h ?? 40;
    await tool('select'); await drag([30, -40], [30, -38], [30, -33.3]);
    check(near(await top(), 33.3, 0.15), 'a wall top drags to any height', `${r2(await top())}"`);
    await undo(); await drag([30, -40], [30, -38], [30, -35 - n(5)]);
    check(exact(await top(), 35), 'and is pulled to a grid line nearby', `${await top()}"`);
    await undo(); await view('plan'); await setFrame({ x0: 0, y0: 0, x1: 60, y1: 40 });

    // ---- the setting ----
    await page.evaluate(() => document.querySelector('#sSnap').click());
    await tool('wall'); await click([10 + n(4), 15 - n(4)]); await click([20 + n(4), 15 - n(4)]); await page.keyboard.press('Escape');
    w = last(await newWalls());
    check(w && !exact(w.a.x, 10) && !exact(w.a.y, 15) && !exact(w.b.x, 20), 'with "Snap to grid" off nothing is pulled', w && `${r2(w.a.x)}, ${r2(w.a.y)} to ${r2(w.b.x)}`);
    check(errors.length === 0, 'no page errors', errors.join(' | '));
  } finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
