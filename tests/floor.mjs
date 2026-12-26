// "Set the floor…": heights measured from the floor you stand on instead of the model's lowest point.
// Clicking it in a side view, what happens to walls and boxes, heights below the floor, undo and saving.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, shapesRead, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, RAISED } from './stepfixture.mjs';

const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;
const T = n => `${n} — Floor Plan Sketcher`;
const waitTitle = (page, t) => page.waitForFunction(t => document.title === t, t, { timeout: 8000 }).then(() => true, () => false);

export async function floor() {
  console.log('\nSetting the floor');
  const dir = tempDir('fps-floor-'), step = path.join(dir, 'raised.stp'), first = path.join(dir, 'First.fplan'), full = path.join(dir, 'Full.fplan');
  fs.writeFileSync(step, makeStep(RAISED));
  const { app, page, errors } = await launch({ userData: tempDir() });
  try {
    const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher') || '{}'));
    const click = id => page.evaluate(id => document.querySelector(id).click(), id);
    const text = id => page.evaluate(id => document.querySelector(id)?.textContent ?? '', id);
    const value = id => page.evaluate(id => document.querySelector(id)?.value ?? null, id);
    const type = (id, v) => page.evaluate(([id, v]) => { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
    const modal = () => page.evaluate(() => (getComputedStyle(document.querySelector('#modal')).display === 'flex' ? document.querySelector('#modalBox').textContent : ''));
    const mode = () => page.evaluate(() => document.querySelector('#views .active').dataset.mode);
    const view = m => page.evaluate(m => { document.querySelector(`#views button[data-mode="${m}"]`).click(); document.querySelector('#fitBtn').click(); }, m);
    const settled = () => page.waitForFunction(() => { const c = document.querySelector('#cv'); return Math.abs(c.height / devicePixelRatio - c.getBoundingClientRect().height) < 1; }, null, { polling: 50, timeout: 15000 });
    // Heights on screen: h inches along the van and z inches above the *lowest point*, the way fit() places a 100" × 76" view.
    let size;
    const frame = async () => { size = await page.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(); return [r.width, r.height]; }); };
    const k = () => Math.min((size[0] - 180) / 100, (size[1] - 180) / 76);
    const at = (h, z) => [size[0] / 2 + (h - 50) * k(), size[1] / 2 + (38 - z) * k()];
    const send = list => page.evaluate(list => { const cv = document.querySelector('#cv'), r = cv.getBoundingClientRect(); for (const [type, x, y] of list) cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + x, clientY: r.top + y })); }, list);
    const tap = p => send([['pointermove', ...p], ['pointerdown', ...p], ['pointerup', ...p]]);
    const drag = (a, b) => send([['pointermove', ...a], ['pointerdown', ...a], ['pointermove', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ['pointermove', ...b], ['pointerup', ...b]]);
    // The rows of the canvas that have the model's outline color (roughly: its lowest line blends into the floor line): where the model is on screen. The caption at the top is left out.
    // Read when the picture of the outside is there: it comes a moment later, and the lines are lighter over it.
    const rows = async () => { await page.waitForFunction(() => document.querySelector('#cv').dataset.pic === document.querySelector('#views .active').dataset.mode, null, { timeout: 15000, polling: 30 }); return found(); }, found = () => page.evaluate(() => { const cv = document.querySelector('#cv'), d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, n = new Map(); for (let i = 30 * cv.width * 4; i < d.length; i += 4) if (Math.abs(d[i] - 141) < 30 && Math.abs(d[i + 1] - 151) < 30 && Math.abs(d[i + 2] - 166) < 30) { const y = Math.floor(i / 4 / cv.width); n.set(y, (n.get(y) || 0) + 1); } const ys = [...n].filter(x => x[1] > 100).map(x => x[0]); return [Math.min(...ys), Math.max(...ys)]; });

    // Import: the body as the model, the tank as a box.
    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, step);
    await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 });
    await page.evaluate(() => { const s = document.querySelectorAll('#stTree select')[1]; s.value = 'boxes'; s.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#stGo').click(); });
    await page.waitForSelector('.sideGrid', { timeout: 60000 }); await click('#mClose'); await settled(); await frame();
    let p = await plan();
    check(near(p.underlay.dz, 0) && near(p.boxes[0].z0, 5) && await value('#uFloor') === '0"', 'an import measures from the model\'s lowest point', `floor field ${await value('#uFloor')}`);

    // Esc leaves everything as it was; the button goes to a side view by itself.
    await click('#uPick');
    check(await mode() === 'front' && /Set the floor/.test(await text('#hint')), '"Set the floor…" opens the long side view and says what to click', await text('#hint'));
    await page.keyboard.press('Escape'); await tap(at(50, 15));
    check(near((await plan()).underlay.dz, 0) && !/Set the floor/.test(await text('#hint')), 'Esc cancels it');

    // Near the floor's top face: exactly that face, though the click was a little off.
    await view('front'); const r0 = await rows(), off = 4 / k();
    await click('#uPick'); await tap(at(50, 15 - off));
    check(near((await plan()).underlay.dz, -15, 1e-6), 'a click just under a thin floor sheet still takes its top face, not its underside', `dz ${(await plan()).underlay.dz}`);
    await page.keyboard.press('Control+z'); await click('#uPick'); await tap(at(50, 15 + off));
    p = await plan(); const r1 = await rows();
    check(near(p.underlay.dz, -15, 1e-6) && await value('#uFloor') === '1\'-3"', 'a click near the floor lands exactly on its top face (15" up)', `dz ${p.underlay.dz}, field ${await value('#uFloor')}`);
    check(near(p.boxes[0].z0, -10) && near(p.boxes[0].z1, -2), 'a box made from the model stays with it, below the floor', `${p.boxes[0].z0} to ${p.boxes[0].z1}`);
    check(p.underlay.cut === 48 && Math.abs(r0[0] - r1[0]) <= 1 && Math.abs(r0[1] - r1[1]) <= 1, 'the model doesn\'t jump on screen; the plan cut is 4\'-0" above the new floor', `${r0} / ${r1}`);
    await page.keyboard.press('Control+z');
    p = await plan(); const r2 = await rows();
    check(near(p.underlay.dz, 0) && near(p.boxes[0].z0, 5) && Math.abs(r0[0] - r2[0]) <= 1, 'Undo puts the floor back, and the model still doesn\'t jump', `${r0} / ${r2}`);
    await page.keyboard.press('Control+y'); const r3 = await rows();
    check(near((await plan()).underlay.dz, -15, 1e-6) && Math.abs(r0[0] - r3[0]) <= 1, 'Redo too', `${r0} / ${r3}`);
    await page.keyboard.press('Control+z');

    // A plan with things drawn in it: a counter on the floor, a raised cabinet, a raised wall with a window.
    await stubDialogs(app, { save: first, ask: 'discard', open: full });
    await menuClick(app, 'File', 'Save'); await waitTitle(page, T('First.fplan'));
    const o = JSON.parse(fs.readFileSync(first, 'utf8'));
    o.boxes.push({ id: 'low', x: 60, y: 5, w: 20, d: 20, z0: 0, z1: 36 }, { id: 'up', x: 40, y: 5, w: 12, d: 12, z0: 50, z1: 70 });
    o.walls.push({ id: 'w', a: { x: 0, y: 80 }, b: { x: 100, y: 80 }, t: 1, z0: 40, h: 64 }, { id: 'v', a: { x: 0, y: 90 }, b: { x: 100, y: 90 }, t: 1 }); o.openings.push({ id: 'o', wallId: 'w', kind: 'window', pos: 10, width: 20, sill: 44, head: 60 });
    fs.writeFileSync(full, JSON.stringify(o));
    await menuClick(app, 'File', 'Open…'); await waitTitle(page, T('Full.fplan')); await shapesRead(page); await page.waitForSelector('#uPick', { state: 'attached', timeout: 8000 });
    const get = async () => { const s = await plan(), b = id => s.boxes.find(x => x.id === id), w = id => s.walls.find(x => x.id === id); return { dz: s.underlay.dz, low: b('low'), up: b('up'), tank: s.boxes.find(x => x.name), w: w('w'), v: w('v'), o: s.openings[0] }; };
    const show = g => JSON.stringify({ dz: g.dz, low: [g.low.z0, g.low.z1], up: [g.up.z0, g.up.z1], tank: [g.tank.z0, g.tank.z1], wall: [g.w.z0, g.w.h], window: [g.o.sill, g.o.head] });
    await type('#uFloor', '1\'3');
    check(/raised off it/.test(await modal()), 'with raised walls or boxes it asks what to do with them');
    await click('#mClose'); let g = await get();
    check(near(g.dz, 0) && near(g.up.z0, 50) && await value('#uFloor') === '0"', 'Cancel changes nothing');
    await type('#uFloor', '1\'3'); await click('#flPlace'); g = await get();
    check(near(g.dz, -15) && near(g.up.z0, 35) && near(g.up.z1, 55) && near(g.w.z0, 25) && near(g.w.h, 49) && near(g.o.sill, 29) && near(g.o.head, 45) && near(g.tank.z0, -10), '"Keep them in place": raised things stay where they are in the model', show(g));
    check(near(g.low.z0, 0) && near(g.low.z1, 36) && !g.v.z0 && g.v.h === undefined, 'and what stood on the floor stands on the new one');
    await page.keyboard.press('Control+z'); await type('#uFloor', '1\'3'); await click('#flNums'); g = await get();
    check(near(g.dz, -15) && near(g.up.z0, 50) && near(g.up.z1, 70) && near(g.w.z0, 40) && near(g.o.sill, 44) && near(g.tank.z0, -10) && near(g.low.z0, 0), '"Keep their heights": the numbers stay, the model\'s own box still moves with it', show(g));
    await page.keyboard.press('Control+z'); await type('#uFloor', '1\'3'); await click('#flPlace');

    // Heights below the floor, typed and dragged.
    await view('front'); await sleep(100);
    const fitAt = await page.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(); return [r.width, r.height]; }), kk = Math.min((fitAt[0] - 180) / 100, (fitAt[1] - 180) / 111);   // now 96" walls above the floor and 15" below it
    const zAt = (h, z) => [fitAt[0] / 2 + (h - 50) * kk, fitAt[1] / 2 - (z - 40.5) * kk];
    await tap(zAt(20, -6));
    check(await value('#bZ0') === '−10"' && await value('#bZ1') === '−2"' && /type a minus/.test(await page.evaluate(() => document.querySelector('#bZ0').closest('.row').title)), 'a box below the floor shows negative heights', `${await value('#bZ0')} to ${await value('#bZ1')}`);
    await type('#bZ0', '-12'); g = await get(); check(near(g.tank.z0, -12), 'and they can be typed', `${g.tank.z0}`);
    await type('#bZ0', '-40'); g = await get(); check(near(g.tank.z0, -12) && /below the model/.test(await text('#toast')), 'but not below the model', await text('#toast'));
    await drag(zAt(20, -6), zAt(20, -30)); g = await get(); check(near(g.tank.z0, -15) && near(g.tank.z1, -5), 'dragged down, it stops at the model\'s lowest point', `${g.tank.z0} to ${g.tank.z1}`);
    await view('back');   // from here nothing hides the raised box; the view is mirrored, so x 46 is at 54
    await drag(zAt(54, 45), zAt(54, 2)); g = await get(); check(near(g.up.z0, 0) && near(g.up.z1, 20), 'a box above the floor stops at the floor', `${g.up.z0} to ${g.up.z1}`);

    await view('3d'); await page.waitForFunction(() => { const c = document.querySelector('#cv3'); return c && c.style.display === 'block'; }, null, { timeout: 15000 }); await sleep(300); await view('plan');
    await menuClick(app, 'File', 'Save'); await waitTitle(page, T('Full.fplan'));
    check(near(JSON.parse(fs.readFileSync(full, 'utf8')).underlay.dz, -15), 'the plan file keeps the floor');
    check(!errors.length, 'no page errors', errors.join(' | '));
    await stubDialogs(app, { ask: 'discard' });
  } finally {
    await app.close().catch(() => {});
    try { execSync(`taskkill /T /F /PID ${app.process().pid}`, { stdio: 'ignore' }); } catch { /* already gone */ }
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
