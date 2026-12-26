// STEP import: small generated STEP files (one in mm, one in inches) go through the real import:
// the STEP utility process, the parts dialog, OpenCascade meshing, the model section in the plan and a
// side view (checked to scale in the PDF), snapping to the model, parts as boxes, duplicates, saving in
// the .fplan, reopening, crash recovery, a second file in the same frame, remove and undo.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { check, holdShapes, launch, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { readPdf } from './pdfread.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, ROOF, VAN } from './stepfixture.mjs';

const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;
const plan = page => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher') || '{}'));
const modalText = page => page.evaluate(() => (getComputedStyle(document.querySelector('#modal')).display === 'flex' ? document.querySelector('#modalBox').textContent : ''));
const modalGone = page => page.waitForFunction(() => getComputedStyle(document.querySelector('#modal')).display === 'none', null, { timeout: 60000 });
// The Imported panel once the model has loaded: no warning that its shapes aren't there, and the settings are.
const panelOk = page => page.evaluate(() => { const b = document.querySelector('#stepBox'); return !!b && !document.querySelector('#noShapes').textContent && !!b.querySelector('#uFy'); });
// The shapes come a little after the plan, later still on a busy computer.
const modelThere = page => page.waitForFunction(() => !document.querySelector('#noShapes').textContent && !!document.querySelector('#stepBox #uFy'), null, { timeout: 15000, polling: 50 }).then(() => true, () => false);
const says = page => page.evaluate(() => { const e = document.querySelector('#noShapes'); return e.textContent + (e.classList.contains('bad') ? ' (red)' : ''); });
const toast = page => page.evaluate(() => document.querySelector('#toast').textContent);
const T = n => `${n} — Floor Plan Sketcher`;
const waitTitle = (page, t) => page.waitForFunction(t => document.title === t, t, { timeout: 8000 }).then(() => true, () => false);

async function stubStepDialog(app, files) {
  await app.evaluate(({ dialog }, files) => { dialog.showOpenDialog = async () => ({ canceled: !files.length, filePaths: files }); }, files);
}
// Open File > Import STEP… with these files and wait for the parts dialog.
async function openImport(app, page, files) {
  await stubStepDialog(app, files);
  await menuClick(app, 'File', 'Import STEP…');
  await page.waitForSelector('#stTree .stRow', { timeout: 30000 });
}
// Screen pixels drawn in the model's outline color (#8d97a6 on screen).
// The pixels in the color of the model's outline (#8d97a6), also half of it: a line that lies between two rows of pixels colors both a little.
const modelPixels = page => page.evaluate(() => {
  const cv = document.querySelector('#cv'), d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, dpr = window.devicePixelRatio || 1, pts = [];
  for (let i = 0; i < d.length; i += 4) { const r = (d[i] - 22) / 119, g = (d[i + 1] - 24) / 127, b = (d[i + 2] - 29) / 137; if (Math.min(r, g, b) < 0.45 || Math.max(r, g, b) > 1.08 || Math.max(r, g, b) - Math.min(r, g, b) > 0.05) continue; const p = i / 4; pts.push([(p % cv.width) / dpr, Math.floor(p / cv.width) / dpr]); }
  return pts;
});
async function pdfOf(app, page, file) {
  await menuClick(app, 'File', 'Export PDF…');
  await page.waitForSelector('#pPrev svg', { timeout: 10000 });
  await page.evaluate(() => { for (const [id, v] of [['#pPaper', 'tabloid'], ['#pOrient', 'land'], ['#pScale', '1/4']]) { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('change')); } });
  await stubDialogs(app, { save: file });
  await page.evaluate(() => document.querySelector('#pSave').click());
  await modalGone(page);
  return readPdf(fs.readFileSync(file));
}
// The model's outline in a PDF: strokes 1.1 px wide (0.825 pt). Returns their extent in inches of the
// real thing at ¼" = 1'-0" (1 pt on paper = 48/72 in).
function modelExtent(pdf) {
  const s = pdf.strokes.filter(x => near(x.w, 0.825, 0.01));
  if (!s.length) return null;
  const xs = s.flatMap(x => [x.a[0], x.b[0]]), ys = s.flatMap(x => [x.a[1], x.b[1]]), k = 48 / 72;
  return { n: s.length, w: (Math.max(...xs) - Math.min(...xs)) * k, h: (Math.max(...ys) - Math.min(...ys)) * k };
}

export async function step() {
  console.log('\nSTEP import');
  const dir = tempDir('fps-step-'), userData = tempDir();
  const van = path.join(dir, 'van.stp'), roof = path.join(dir, 'roof.step'), junk = path.join(dir, 'junk.stp'), saved = path.join(dir, 'Van plan.fplan');
  fs.writeFileSync(van, makeStep(VAN)); fs.writeFileSync(roof, makeStep(ROOF)); fs.writeFileSync(junk, 'this is not a STEP file');
  let { app, page, errors } = await launch({ userData });
  try {
    const items = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.map(i => i.label.replace(/&/g, '')));
    check(items.includes('Import STEP…'), 'File menu has Import STEP…');

    // A file that is not STEP: a clear message, nothing changes.
    await stubStepDialog(app, [junk]);
    await menuClick(app, 'File', 'Import STEP…');
    await page.waitForFunction(() => /Could not import/.test(document.querySelector('#modalBox').textContent), null, { timeout: 15000 }).catch(() => {});
    check(/not a STEP file/.test(await modalText(page)) && !(await plan(page)).underlay, 'a file that is not STEP shows a clear error and changes nothing', await modalText(page));
    await page.evaluate(() => document.querySelector('#mClose').click());

    // Starting an import while the helper process of the last one is still closing.
    await stubStepDialog(app, [van]);
    const again = await page.evaluate(async () => { const d = window.desktop, [f] = await d.stepOpenDialog(), out = []; for (let i = 0; i < 3; i++) { await d.stepScan(f.path); d.stepFinish(); out.push(await d.stepScan(f.path).then(() => 'ok', e => e.message)); d.stepFinish(); } return out.join(', '); });
    check(again === 'ok, ok, ok', 'an import started right after another one ended works', again);

    // The parts dialog: groups, small parts and duplicates left out, units read from the file.
    await openImport(app, page, [van]);
    const dlg = await page.evaluate(() => ({ info: document.querySelector('#modalBox p.muted').textContent, rows: [...document.querySelectorAll('#stTree .stRow .stName')].map(x => x.textContent), sum: document.querySelector('#stSum').textContent }));
    check(dlg.rows.join('|') === 'BODY STRUCTURE|EQUIPMENT', 'the tree shows the two groups by their short names', dlg.rows.join('|'));
    check(/van\.stp/.test(dlg.info) && /mm/.test(dlg.info), 'the dialog shows the file and its units (mm)', dlg.info);
    check(/5 parts to import/.test(dlg.sum) && /4 parts smaller than 1'-0"/.test(dlg.sum) && /1 duplicate/.test(dlg.sum), 'summary: 5 parts, 4 small bolts and 1 duplicate left out', dlg.sum);
    // Lower the size limit: the bolts come back; raise it again.
    await page.evaluate(() => { const el = document.querySelector('#stMin'); el.value = '0'; el.dispatchEvent(new Event('change')); });
    const sum0 = await page.evaluate(() => document.querySelector('#stSum').textContent);
    await page.evaluate(() => { const el = document.querySelector('#stMin'); el.value = '1\''; el.dispatchEvent(new Event('change')); });
    check(/9 parts to import/.test(sum0), 'a smaller size limit brings the small parts back', sum0);
    // Untick and tick a group.
    await page.evaluate(() => { const cb = [...document.querySelectorAll('#stTree .stRow')].find(r => /EQUIPMENT/.test(r.textContent)).querySelector('input'); cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true })); });
    const sum1 = await page.evaluate(() => document.querySelector('#stSum').textContent);
    await page.evaluate(() => { const cb = [...document.querySelectorAll('#stTree .stRow')].find(r => /EQUIPMENT/.test(r.textContent)).querySelector('input'); cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); });
    check(/4 parts to import/.test(sum1), 'unticking a group leaves its parts out', sum1);
    // The equipment group as boxes, the body as the model.
    await page.evaluate(() => { const s = document.querySelectorAll('#stTree select')[1]; s.value = 'boxes'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.evaluate(() => document.querySelector('#stGo').click());
    // The first model: the app asks which side is which (tests/sides.mjs). Skip keeps the usual names.
    await page.waitForSelector('.sideGrid', { timeout: 60000 });
    await page.evaluate(() => document.querySelector('#mClose').click());
    await modalGone(page);
    check(/^Imported 4 parts as a model and 1 box$/.test(await toast(page)), 'import finishes with a summary; the ¼" pipe is meshed, not shown as a box', await toast(page));
    let S = await plan(page);
    const u = S.underlay;
    check(u && u.sources.length === 1 && u.sources[0].name === 'van.stp' && u.sources[0].parts === 4 && u.cut === 48, 'the plan has the model: 1 file, 4 parts, cut at 4\'-0"', JSON.stringify(u && { ...u, sources: u.sources.map(s => ({ ...s, groups: s.groups })) }));
    check(u && u.dx === 0 && u.dy === 30 && u.dz === -10, 'the model starts at the plan\'s top-left corner and stands on the floor', u && `${u.dx}, ${u.dy}, ${u.dz}`);
    const bx = S.boxes && S.boxes[0];
    check(S.boxes.length === 1 && bx.name === 'CABINET_501' && near(bx.x, 60) && near(bx.y, 30) && near(bx.w, 10) && near(bx.d, 20) && near(bx.z0, 1) && near(bx.z1, 31),
      'the turned cabinet became a 10" × 20" box, 30" tall, 1" off the floor', JSON.stringify(bx));
    check(!fs.existsSync(path.join(userData, 'step-temp')) || !fs.readdirSync(path.join(userData, 'step-temp')).length, 'no part files are left behind');
    const row = await page.evaluate(() => [...document.querySelectorAll('#stepBox .file')].map(r => [r.title, ...[...r.querySelectorAll('label, label + span')].map(e => e.textContent.trim())].join('|')).join()); check(row === 'van.stp|van|4 parts', 'the Imported panel lists the file', row);

    // The plan section at 4'-0" cuts the two side walls: 100" long, 60" apart (outer faces).
    const p1 = modelExtent(await pdfOf(app, page, path.join(dir, 'plan.pdf')));
    check(p1 && near(p1.w, 100, 0.05) && near(p1.h, 60, 0.05), 'PDF at ¼": the plan section is exactly 100" × 60"', p1 && `${p1.w.toFixed(3)} × ${p1.h.toFixed(3)} in, ${p1.n} strokes`);

    // Snapping: a wall started near the top-left of the outline starts exactly on its corner.
    const px = await modelPixels(page);
    check(px.length > 1000, 'the model outline is drawn on screen', `${px.length} pixels`);
    // Fit centres the drawing (the 100" × 60" model) with a 90 px margin, so plan (0.15", 0.15") is here:
    const c0 = await page.evaluate(() => {
      const cv = document.querySelector('#cv'), W = cv.clientWidth, H = cv.clientHeight, k = Math.min((W - 180) / 100, (H - 180) / 60);
      return [W / 2 - 50 * k + 0.15 * k, H / 2 - 30 * k + 0.15 * k, k];
    });
    const drawWall = pts => page.evaluate(pts => {
      const cv = document.querySelector('#cv'), r = cv.getBoundingClientRect();
      const pe = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + x, clientY: r.top + y }));
      document.querySelector('[data-tool="wall"]').click();
      for (const [a, b] of pts) { pe('pointermove', a, b); pe('pointerdown', a, b); pe('pointerup', a, b); }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }, pts);
    await drawWall([[c0[0], c0[1]], [c0[0], c0[1] + 200]]);
    S = await plan(page);
    const w0 = S.walls[0];
    check(w0 && near(w0.a.x, 0, 0.001) && near(w0.a.y, 0, 0.001), 'a wall started near the model\'s corner snaps exactly to it (0, 0)', JSON.stringify(w0 && w0.a));
    await page.keyboard.press('Control+z');
    // Along the outline's top edge (6" grid): any start and any length, with a light pull at the grid lines.
    const at = (x, y) => [c0[0] + (x - 0.15) * c0[2], c0[1] + (y - 0.15) * c0[2]];
    await drawWall([at(21.4, 0.1), at(32.9, 0.1)]);
    const w1 = (await plan(page)).walls[0];
    check(w1 && near(w1.a.x, 21.4, 0.1) && near(w1.b.x, 32.9, 0.1) && near(w1.a.y, 0, 0.001) && near(w1.b.y, 0, 0.001), 'a wall on the model\'s outline starts and ends anywhere along it (11½" long on a 6" grid)', w1 && `${w1.a.x.toFixed(2)} to ${w1.b.x.toFixed(2)}`);
    await page.keyboard.press('Control+z');
    await drawWall([at(24.3, 0.1), at(35.7, 0.1)]);
    const w2 = (await plan(page)).walls[0];
    check(w2 && near(w2.a.x, 24, 1e-6) && near(w2.b.x, 36, 1e-6), 'and is pulled to grid lines close by', w2 && `${w2.a.x} to ${w2.b.x}`);
    await page.keyboard.press('Control+z');

    // Front view: the section along the middle cuts the floor panel (100" × 1").
    await page.evaluate(() => document.querySelector('#views button[data-mode="front"]').click());
    const f1 = modelExtent(await pdfOf(app, page, path.join(dir, 'front.pdf')));
    check(f1 && near(f1.w, 100, 0.05) && near(f1.h, 1, 0.05), 'PDF at ¼": the Front view section is the 100" × 1" floor', f1 && `${f1.w.toFixed(3)} × ${f1.h.toFixed(3)} in`);
    await page.evaluate(() => document.querySelector('#views button[data-mode="plan"]').click());

    // 3D shows the model.
    await page.evaluate(() => document.querySelector('#views button[data-mode="3d"]').click());
    await page.waitForFunction(() => { const c = document.querySelector('#cv3'); return c && c.style.display === 'block'; }, null, { timeout: 15000 });
    await sleep(500);
    await page.evaluate(() => document.querySelector('#views button[data-mode="plan"]').click());

    // Save: the file holds the model data; reopen it in a fresh plan.
    await stubDialogs(app, { save: saved });
    await menuClick(app, 'File', 'Save');
    await waitTitle(page, T('Van plan.fplan'));
    const file = JSON.parse(fs.readFileSync(saved, 'utf8'));
    const sd = file.stepData || {};
    check(file.underlay && Object.keys(sd).length === 1 && typeof sd[file.underlay.sources[0].geo] === 'string', 'the .fplan holds the model settings and its compressed triangles', `${Object.keys(sd).length} model(s), ${Math.round(fs.statSync(saved).size / 1024)} KB`);
    check(!JSON.stringify(await plan(page)).includes('"stepData"'), 'the autosave (localStorage) does not hold the triangles');
    await stubDialogs(app, { ask: 'discard', open: saved });
    await menuClick(app, 'File', 'New');
    await waitTitle(page, T('Untitled'));
    check(!(await plan(page)).underlay && !(await page.evaluate(() => !!document.querySelector('#stepBox'))), 'New starts without the model');
    await menuClick(app, 'File', 'Open…');
    await waitTitle(page, T('Van plan.fplan'));
    await modelThere(page);
    check((await modelPixels(page)).length > 1000 && (await plan(page)).underlay, 'opening the file brings the model back');
    check(await panelOk(page), 'and the panel shows its settings, not that its shapes are missing');

    // Right after opening, the shapes are still being read. The same plan with other ids, so that they have to be read again.
    const slow = async (name, id) => { const o = JSON.parse(fs.readFileSync(saved, 'utf8')), f = path.join(dir, name), k = o.underlay.sources[0].geo; o.stepData = { [id]: o.stepData[k] }; o.underlay.sources[0].geo = id; fs.writeFileSync(f, JSON.stringify(o)); await holdShapes(page); await stubDialogs(app, { ask: 'discard', open: f }); await menuClick(app, 'File', 'Open…'); await waitTitle(page, T(name)); return f; };
    const f1st = await slow('Slow.fplan', 'gslow1'), before = fs.readFileSync(f1st, 'utf8');
    check(await says(page) === 'Reading the imported model…', 'while the shapes are being read it says so, not that they are missing', await says(page));
    await page.evaluate(() => { const el = document.querySelector('#sHeight'); el.value = '84'; el.dispatchEvent(new Event('change')); });
    await waitTitle(page, T('Slow.fplan*')); await menuClick(app, 'File', 'Save'); await sleep(400);
    check(fs.readFileSync(f1st, 'utf8') === before && await page.title() === T('Slow.fplan*'), 'Save waits for them');
    await page.evaluate(() => window.__go()); await waitTitle(page, T('Slow.fplan'));
    const now1 = JSON.parse(fs.readFileSync(f1st, 'utf8'));
    check(now1.settings.wallHeight === 84 && now1.stepData && now1.stepData.gslow1 === JSON.parse(before).stepData.gslow1 && await panelOk(page), 'and then the file has the change and all the shapes', `${now1.settings.wallHeight}", ${Object.keys(now1.stepData || {}).join() || 'no shapes'}`);
    await slow('Slow 2.fplan', 'gslow2'); await stubStepDialog(app, [roof]); await menuClick(app, 'File', 'Import STEP…'); await sleep(1200);
    const early = await page.evaluate(() => !!document.querySelector('#stTree')); await page.evaluate(() => window.__go()); await page.waitForSelector('#stTree .stRow', { timeout: 30000 });
    check(!early && /1 part to import.* 1 duplicate/.test(await page.evaluate(() => document.querySelector('#stSum').textContent)), 'an import waits for them too, and knows what is in the plan already', await page.evaluate(() => document.querySelector('#stSum').textContent));
    await page.evaluate(() => document.querySelector('#mClose').click()); await modalGone(page);
    await stubDialogs(app, { ask: 'discard', open: saved }); await menuClick(app, 'File', 'Open…'); await waitTitle(page, T('Van plan.fplan')); await modelThere(page);

    // Crash recovery: an unsaved change (cut height 2'-6"), then the app is killed.
    await page.evaluate(() => { const el = document.querySelector('#uCut'); el.value = '2\'6'; el.dispatchEvent(new Event('change')); });
    await waitTitle(page, T('Van plan.fplan*'));
    await sleep(1500);
    try { execSync(`taskkill /T /F /PID ${app.process().pid}`, { stdio: 'ignore' }); } catch { /* gone */ }
    await sleep(1500);
    ({ app, page, errors } = await launch({ userData }));
    await waitTitle(page, T('Van plan.fplan*'));
    await modelThere(page);
    S = await plan(page);
    check(S.underlay && S.underlay.cut === 30 && (await modelPixels(page)).length > 1000, 'after a crash the model comes back with the unsaved cut height (from IndexedDB)', S.underlay && String(S.underlay.cut));
    check(await panelOk(page), 'and so do its settings in the panel');

    // A second file, in inches: its copy of the floor panel is already in the plan; the roof is added.
    await openImport(app, page, [roof]);
    const rs = await page.evaluate(() => ({ sum: document.querySelector('#stSum').textContent, notes: [...document.querySelectorAll('#stTree .stNote')].map(x => x.textContent) }));
    check(/1 part to import/.test(rs.sum) && /1 duplicate/.test(rs.sum), 'the second file: 1 part to import, its floor panel counted as a duplicate', rs.sum);
    await page.evaluate(() => { const r = [...document.querySelectorAll('#stTree .stRow')].find(x => /FLOOR COPY/.test(x.textContent)); r.querySelector('.stTog').click(); });
    const note = await page.evaluate(() => [...document.querySelectorAll('#stTree .stRow')].map(x => x.textContent).find(t => /FLOOR_PANEL_777/.test(t)) || '');
    check(/already in the plan/.test(note), 'the floor panel is marked "already in the plan"', note);
    await page.evaluate(() => document.querySelector('#stGo').click());
    await modalGone(page); await sleep(300);
    check(!(await modalText(page)), 'later imports don\'t ask about the sides again');
    S = await plan(page);
    check(S.underlay.sources.length === 2 && S.underlay.sources[1].parts === 1 && S.underlay.dx === 0 && S.underlay.dy === 30 && S.underlay.dz === -10,
      'the roof is added in the same position (offsets unchanged)', JSON.stringify(S.underlay.sources.map(s => s.name + ':' + s.parts)));
    await page.evaluate(() => document.querySelector('#views button[data-mode="front"]').click());
    const f2 = modelExtent(await pdfOf(app, page, path.join(dir, 'front2.pdf')));
    check(f2 && near(f2.w, 100, 0.05) && near(f2.h, 52, 0.05), 'Front view: floor and roof together, 52" from the floor\'s bottom to the roof\'s top', f2 && `${f2.w.toFixed(3)} × ${f2.h.toFixed(3)} in`);
    await page.evaluate(() => document.querySelector('#views button[data-mode="plan"]').click());

    // Hide a file, remove one, undo. (A few edge pixels of the cabinet box blend to the outline's gray.)
    await page.evaluate(() => { const el = document.querySelector('#uCut'); el.value = '4\''; el.dispatchEvent(new Event('change')); });
    const shownPx = (await modelPixels(page)).length;
    await page.evaluate(() => document.querySelector('#stepBox [data-f="0"]').click());
    S = await plan(page);
    const hiddenPx = (await modelPixels(page)).length;
    check(S.underlay.sources[0].groups.every(g => g.hidden === true) && !S.underlay.sources[1].groups[0].hidden && hiddenPx < shownPx / 20, 'a file without its check mark is hidden, and the other one stays', `${shownPx} pixels before, ${hiddenPx} after`);
    await page.keyboard.press('Control+z');
    await page.evaluate(() => { document.querySelector('#stepBox [data-more="1"]').click(); document.querySelector('#popup [data-do="remove"]').click(); });
    const after1 = (await plan(page)).underlay.sources.length;
    await page.keyboard.press('Control+z');
    check(after1 === 1 && (await plan(page)).underlay.sources.length === 2, 'Remove takes a file out; Undo puts it back');
    check(!errors.length, 'no page errors', errors.join(' | '));

    // On another computer, or as another user: started with the file, and nothing is kept in IndexedDB.
    await stubDialogs(app, { ask: 'discard', save: saved }); await menuClick(app, 'File', 'Save'); await waitTitle(page, T('Van plan.fplan')); const had = Object.keys(JSON.parse(fs.readFileSync(saved, 'utf8')).stepData);
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {});
    ({ app, page, errors } = await launch({ userData: path.join(dir, 'other'), args: [saved] })); await waitTitle(page, T('Van plan.fplan')); const there = await modelThere(page);
    check(there && had.length === 2 && (await modelPixels(page)).length > 1000 && !errors.length, 'the app started with the file, on a computer that never had it: both models are there', `${had.length} in the file, "${await says(page)}" ${errors.join(' | ')}`);
    await stubDialogs(app, { ask: 'discard' });
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {});
    try { execSync(`taskkill /T /F /PID ${app.process().pid}`, { stdio: 'ignore' }); } catch { /* already gone */ }
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
