// Parity: the original single-file app (tests/original/floorplan.html) and this app, side by side in
// the same Electron, must draw identical pixels and keep identical state through the same edits.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, launch, root } from './lib.mjs';
import { menuClick } from './shell.mjs';

const drv = f => fs.readFileSync(path.join(root, 'tests', 'drivers', f), 'utf8');

// A plan with one of everything that draws differently: raised, hidden, angled and tall walls,
// base / upper / tall boxes, a flipped box, room and cell fills, flipped measurements, colored text.
// Snap to grid is off: the app now pulls lightly toward the grid where the original rounded to whole squares
// (tests/snap.mjs covers that), and with it off both place things in the same spot.
const W = (id, ax, ay, bx, by, o = {}) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 6, flip: false, hide: false, ...o });
export const RICH = {
  v: 1, settings: { showGrid: true, snap: false },
  walls: [W('w1', 0, 0, 144, 0), W('w2', 144, 0, 360, 0), W('w3', 360, 0, 360, 240), W('w4', 360, 240, 144, 240), W('w5', 144, 240, 0, 240),
    W('w6', 0, 240, 0, 132), W('w7', 0, 132, 0, 0), W('w8', 144, 0, 144, 240, { t: 4, h: 120 }), W('w9', 0, 132, 144, 132, { t: 4, flip: true }),
    W('w10', 360, 0, 470, 0, { z0: 60, h: 96 }), W('w11', 470, 0, 470, 120, { invis: true }), W('w12', 360, 240, 450, 330, { tflip: true })],
  openings: [{ id: 'o1', wallId: 'w5', kind: 'door', pos: 60, width: 36, sill: 0, head: 80 },
    { id: 'o2', wallId: 'w1', kind: 'window', pos: 42, width: 60, sill: 36, head: 80 },
    { id: 'o3', wallId: 'w3', kind: 'window', pos: 84, width: 72, sill: 30, head: 80 },
    { id: 'o4', wallId: 'w8', kind: 'door', pos: 160, width: 32, sill: 0, head: 80 }],
  boxes: [{ id: 'b1', x: 160, y: 6, w: 72, d: 24, z0: 0, z1: 36 }, { id: 'b2', x: 160, y: 6, w: 72, d: 12, z0: 54, z1: 84 },
    { id: 'b3', x: 300, y: 6, w: 30, d: 24, z0: 0, z1: 84 }, { id: 'b4', x: 200, y: 200, w: 48, d: 30, z0: 0, z1: 34, flip: true }],
  dims: [{ id: 'd1', a: { x: 0, y: 0 }, b: { x: 360, y: 0 }, off: -36 }, { id: 'd2', a: { x: 0, y: 240 }, b: { x: 360, y: 240 }, off: 30 }],
  labels: [{ id: 'l1', x: 72, y: 66, text: 'BEDROOM' }, { id: 'l2', x: 252, y: 120, text: 'LIVING', size: 18, color: '#ef4444' }],
  fills: [{ id: 'f1', kind: 'region', x: 72, y: 66, color: '#3b82f6' }, { id: 'f2', kind: 'region', x: 252, y: 120, color: '#22c55e' },
    { id: 'f3', kind: 'cell', x: 480, y: 144, w: 12, color: '#f59e0b' }, { id: 'f4', kind: 'cell', x: 492, y: 144, w: 12, color: '#f59e0b' }],
};
const RICH_VIEWS = `
for(const m of ['plan','front','back','left','right','3d']){
  btn('#views button[data-mode="'+m+'"]'); if(m==='3d') await wait3d(); cp('rich '+m);
  btn('#imgBtn'); log.push('rich image '+m+' '+h($('#expImg').src)); btn('#mClose');
}
btn('#views button[data-mode="plan"]');`;

export async function parity() {
  console.log('\nParity with the original single-file app');
  const baseFile = path.join(root, 'tests', 'original', 'floorplan.html');

  // The original gets a second window of the app, and both run at the same time. It loads three.js from the web, which nothing in the app can
  // (electron/offline.js), so its window has a session of its own.
  const { app, page, errors } = await launch(), next = app.waitForEvent('window');
  await app.evaluate(({ BrowserWindow }, url) => {
    new BrowserWindow({ show: false, webPreferences: { partition: 'original', sandbox: true, contextIsolation: true, backgroundThrottling: false } }).loadURL(url);
  }, pathToFileURL(baseFile).href);
  const base = await next; await base.waitForLoadState('load');
  // The drivers' click positions were written for a 755×673 canvas: each window gets the size that gives that (what is around the
  // canvas isn't the same in both), and timers aren't throttled while a window is behind the other one.
  await Promise.all([base, page].map(async pg => {
    const win = await app.browserWindow(pg); let size = [1040, 760]; await win.evaluate(w => { w.unmaximize(); w.webContents.setBackgroundThrottling(false); });
    for (let i = 0; i < 6; i++) {
      await win.evaluate((w, s) => w.setContentSize(...s), size); await pg.waitForTimeout(250);
      const [w, h] = await pg.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(); return [r.width, r.height].map(Math.round); });
      if (w === 755 && h === 673) return; size = [size[0] + 755 - w, size[1] + 673 - h];
    }
  }));

  // Opening pasted plan text in the app asks about unsaved changes: answer "Don't save".
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); });
  const prelude = drv('prelude.js');
  const run = (pg, code) => pg.evaluate(`(async () => {\n${prelude}\n${code}\n})()`);
  const openPlanText = async pg => {
    const label = await pg.evaluate(() => document.querySelector('#saveBtn')?.textContent);
    if (label === 'Save / Open') await pg.evaluate(() => document.querySelector('#saveBtn').click());
    else await menuClick(app, 'File', 'Paste plan text…');
    await pg.waitForSelector('#projTxt');
  };
  // In the app opening pasted text first asks about unsaved changes, so it finishes a moment later.
  const waitOpened = pg => pg.waitForFunction(() => document.querySelector('#modal').style.display !== 'flex');
  const [edits1, rest] = drv('edits.js').split('//--- open plan text ---');
  const [edits2, edits3] = rest.split('//--- wait for the plan to open ---');

  const logs = await Promise.all([base, page].map(async pg => {
    await pg.evaluate(old => { window.__log = []; window.__old = old; }, pg === base);
    await openPlanText(pg);
    await pg.evaluate(t => { document.querySelector('#projTxt').value = t; document.querySelector('#loadProj').click(); }, JSON.stringify(RICH));
    await waitOpened(pg);
    await run(pg, RICH_VIEWS);
    await run(pg, edits1);
    await openPlanText(pg);
    await run(pg, edits2);
    await waitOpened(pg);
    await run(pg, edits3);
    await run(pg, drv('sides.js'));
    return pg.evaluate(() => window.__log);
  }));
  const [a, b] = logs;
  check(a.length === b.length && a.length >= 80, `same number of checkpoints (${a.length} / ${b.length})`);
  // The scans must have found edges to drag, or the side-view part tested nothing.
  const found = b.filter(l => / edge at \d+| drag (ns|ew|opening|height) \|/.test(l)).map(l => l.split(' | ')[0]);
  check(found.length >= 6, `side-view drags happened: ${found.join(', ')}`);
  // The 3D snapshots must really change as the view moves (a blank canvas would also "match").
  const shots3d = new Set(b.filter(l => l.startsWith('3d')).map(l => l.split(' | ')[1].split(' ')[2]));
  check(shots3d.size >= 4, `3D snapshots differ from each other (${shots3d.size} distinct)`);
  let diffs = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) { diffs++; if (diffs <= 8) console.log(`        differs: ${a[i]}\n            new: ${b[i]}`); }
  }
  check(diffs === 0, 'every checkpoint identical (pixels, panel, hint, saved plan, toast)', diffs ? `${diffs} differ` : '');
  const size = a[0].split(' | ')[1].split(' ')[0];
  check(size === '755x673', `canvas size ${size}`);
  check(errors.length === 0, 'no page errors', errors.join(' | '));
  await app.close();
}
