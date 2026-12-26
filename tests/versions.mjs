// Older versions of a plan: what a save keeps, which ones stay, opening one, and that nothing goes wrong around it.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, launch, root, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, RAISED } from './stepfixture.mjs';

const T = n => `${n} — Floor Plan Sketcher`, DAY = 864e5;
const B = (id, x, w = 20) => ({ id, x, y: 0, w, d: 20, z0: 0, z1: 30 });
const PLAN = (...boxes) => JSON.stringify({ format: 'floorplan-sketcher', v: 1, settings: {}, walls: [], openings: [], boxes, dims: [], labels: [], fills: [] });

// The module on its own, in plain Node: only app.getPath comes from Electron.
async function rules() {
  const ud = tempDir('fps-vers-'), dir = tempDir('fps-plans-'), file = path.join(ud, 'versions.mjs');
  fs.writeFileSync(file, fs.readFileSync(path.join(root, 'electron', 'versions.js'), 'utf8').replace("import { app } from 'electron';", `const app = { getPath: () => ${JSON.stringify(ud)} };`));
  const V = await import(pathToFileURL(file)), noon = new Date(2026, 5, 20, 12).getTime(), v = (days, h = 0, size = 1e6) => ({ id: `${days}/${h}`, time: noon - days * DAY - h * 36e5, size });
  const ids = L => V.keepers(L).map(k => k.id).join(' ');
  check(ids([v(0), v(0, 1), v(0, 2)]) === '0/0 0/1 0/2', 'a few versions all stay');
  const many = [v(0), v(0, 1), v(0, 2), v(1), v(1, 1), v(1, 2), v(2), v(2, 1), ...[3, 4, 5, 8, 9, 20, 30].flatMap(d => [v(d), v(d, 1)])];
  check(ids(many) === '0/0 0/1 0/2 1/0 1/1 2/0 3/0 4/0 5/0 8/0 9/0 20/0', 'the last 5 stay, and the last one of each of the 7 days before those', ids(many));
  const big = [0, 1, 2, 3, 4, 5].map(d => v(d, 0, 200 * 1024 * 1024));
  check(ids(big) === '0/0 1/0 2/0' && ids(big.map(x => ({ ...x, size: 90 * 1024 * 1024 }))) === '0/0 1/0 2/0 3/0 4/0', 'very large plans keep fewer, but never fewer than 3');

  const p = path.join(dir, 'A.fplan'), t0 = new Date(2026, 4, 1, 9, 30, 5);
  check(V.keepOld(p, 'x') === true && !V.listVersions(p).length, 'a new file has nothing to keep');
  fs.writeFileSync(p, PLAN(B('a', 0), B('b', 30))); fs.utimesSync(p, t0, t0);
  check(V.keepOld(p, PLAN(B('a', 0), B('b', 30))) && !V.listVersions(p).length, 'saving the same thing again keeps nothing');
  V.keepOld(p, PLAN()); const [a] = V.listVersions(p);
  check(a.current && a.path === p && a.versions.length === 1 && a.versions[0].id === '2026-05-01 09.30.05.fplan' && a.versions[0].boxes === 2 && a.versions[0].walls === 0 && Math.abs(a.versions[0].time - t0) < 1000 && V.readVersion(a.key, a.versions[0].id).text === PLAN(B('a', 0), B('b', 30)), 'a version has the time it was saved, how much is in it, and exactly what was in the file', JSON.stringify(a.versions));
  fs.writeFileSync(p, PLAN(B('c', 0))); fs.utimesSync(p, t0, t0); V.keepOld(p, PLAN());
  check(V.listVersions(p)[0].versions.length === 2, 'two saves within a second are two versions');
  fs.writeFileSync(p, 'Shopping list'); check(V.keepOld(p, PLAN()) && V.listVersions(p)[0].versions.length === 2, 'a file that is not a plan is not kept');
  check(['..', '../..', a.key + '/..', 'nothing'].every(k => V.readVersion(k, a.versions[0].id).error) && ['plan.json', '../plan.json', '..\\..\\versions.mjs', ''].every(i => V.readVersion(a.key, i).error), 'only a listed version can be read');
  fs.writeFileSync(path.join(ud, 'versions', a.key, 'plan.json'), '{broken'); check(Array.isArray(V.listVersions(p)) && !V.listVersions(p).length, 'a damaged index is skipped');
}

export async function versions() {
  console.log('\nOlder versions');
  await rules();
  const dir = tempDir('fps-older-'), f1 = path.join(dir, 'Van.fplan'), f2 = path.join(dir, 'Other.fplan'), stp = path.join(dir, 'raised.stp');
  fs.writeFileSync(f1, PLAN(B('a', 0))); fs.writeFileSync(f2, PLAN(B('q', 0), B('r', 40), B('s', 80))); fs.writeFileSync(stp, makeStep(RAISED));
  const { app, page, errors, userData } = await launch();
  try {
    const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher'))), title = t => page.waitForFunction(t => document.title === t, t, { timeout: 5000 }).then(() => true, () => false);
    const list = () => page.evaluate(() => window.desktop.listVersions()), of = async n => ((await list()).find(p => p.name === n) || { versions: [] }).versions, file = f => JSON.parse(fs.readFileSync(f, 'utf8'));
    const open = async f => { await stubDialogs(app, { open: f, save: f, ask: 'discard' }); await menuClick(app, 'File', 'Open…'); await title(T(path.basename(f))); };
    const save = async n => { await menuClick(app, 'File', 'Save'); await title(T(n)); await sleep(60); };
    // A new box, by copying the first one beside itself.
    const add = async () => { await page.evaluate(() => { document.querySelector('#tools button[data-tool=select]').click(); }); await page.keyboard.press('Control+a'); await page.keyboard.press('Control+d'); };
    const show = async () => { await menuClick(app, 'File', 'Older versions…'); await page.waitForFunction(() => /Older versions/.test(document.querySelector('#modalBox').textContent) && getComputedStyle(document.querySelector('#modal')).display === 'flex', null, { timeout: 5000 }); };
    const rows = () => page.evaluate(() => [...document.querySelectorAll('.verRow')].map(r => r.textContent)), pick = i => page.evaluate(i => document.querySelectorAll('.verRow button')[i].click(), i);

    await show(); check(/There are none yet/.test(await page.evaluate(() => document.querySelector('#modalBox').textContent)), 'before the first save the window says there are none yet'); await page.evaluate(() => document.querySelector('#mClose').click());
    await open(f1); await add(); await save('Van.fplan');
    check((await of('Van.fplan')).length === 1 && file(f1).boxes.length === 2, 'saving changes keeps the plan as it was before');
    await save('Van.fplan'); check((await of('Van.fplan')).length === 1, 'Save without changes keeps nothing more');
    await page.keyboard.press('Control+d'); await save('Van.fplan');
    await show(); const r0 = await rows();
    check(r0.length === 2 && /2 boxes, 0 walls/.test(r0[0]) && /1 box, 0 walls/.test(r0[1]) && r0.every(r => /^Today, \d/.test(r)), 'the window lists them, newest first', r0.join(' | '));

    const before = fs.readFileSync(f1, 'utf8'); await pick(1);
    check(await title(T('Van.fplan*')) && (await plan()).boxes.length === 1 && fs.readFileSync(f1, 'utf8') === before, 'opening one shows it as unsaved changes and leaves the file alone');
    await page.keyboard.press('Control+z'); check((await plan()).boxes.length === 1, 'undo does not reach the newer plan');
    await save('Van.fplan'); const L = await of('Van.fplan');
    check(file(f1).boxes.length === 1 && L.length === 3 && L[0].boxes === 3, 'saving it goes back to it, and the plan it replaced is kept', JSON.stringify(L));

    await add(); await stubDialogs(app, { ask: 'cancel' }); await show(); await pick(0); await sleep(300);
    check((await plan()).boxes.length === 2 && await title(T('Van.fplan*')), 'with unsaved changes it asks first, and Cancel keeps them');
    await stubDialogs(app, { ask: 'save' }); await pick(2); await page.waitForFunction(() => JSON.parse(localStorage.getItem('floorplan-sketcher')).boxes.length === 1);
    check(file(f1).boxes.length === 2 && await title(T('Van.fplan*')), 'Save there saves the changes, then opens the older one');

    await stubDialogs(app, { save: f2, ask: 'discard' }); await menuClick(app, 'File', 'Save as…'); await title(T('Other.fplan'));
    check((await of('Other.fplan')).length === 1 && (await of('Other.fplan'))[0].boxes === 3 && file(f2).boxes.length === 1, 'Save as over another plan keeps that plan');

    // The plan's own file is gone: its versions can still be opened, from any plan.
    fs.rmSync(f1); await menuClick(app, 'File', 'New'); await title(T('Untitled')); await show();
    await page.evaluate(() => { const s = document.querySelector('#vPlan'); s.value = [...s.options].findIndex(o => o.text.startsWith('Van.fplan')); s.dispatchEvent(new Event('change')); }); await pick(0);
    const back = await title(T('Van.fplan*')); await save('Van.fplan'); check(back && fs.existsSync(f1), 'a plan whose file was deleted can be brought back');

    // Kept for a while: put in versions from earlier days, then save once more.
    const key = (await list()).find(p => p.name === 'Van.fplan').key, vdir = path.join(userData, 'versions', key);
    for (const f of fs.readdirSync(vdir)) if (f.endsWith('.fplan')) fs.rmSync(path.join(vdir, f));
    const mid = new Date().setHours(12, 0, 0, 0); for (let d = 1; d <= 12; d++) for (const h of [0, 2]) { const t = new Date(mid - d * DAY - h * 36e5), n = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')} ${12 - h}.00.00.fplan`; fs.writeFileSync(path.join(vdir, n), PLAN(B('z', d))); fs.utimesSync(path.join(vdir, n), t, t); }
    await add(); await save('Van.fplan'); const kept = await of('Van.fplan');
    check(kept.length === 12 && kept.filter(k => k.boxes === undefined).length === 11 && fs.readdirSync(vdir).length === 13, 'a save clears out old ones: 5 and one for each of 7 earlier days are left', `${kept.length}`);
    await show(); const names = await rows(); check(/^Today/.test(names[0]) && /^Yesterday/.test(names[1]), 'days are named', names.slice(0, 2).join(' | ')); await page.evaluate(() => document.querySelector('#mClose').click());

    // A plan with a model: what is in it is counted without its triangles, and it comes back whole.
    await stubDialogs(app, { open: stp, ask: 'discard', save: path.join(dir, 'Model.fplan') }); await menuClick(app, 'File', 'New'); await title(T('Untitled'));
    await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 }); await page.evaluate(() => document.querySelector('#stGo').click());
    await page.waitForFunction(() => { const g = document.querySelector('.sideGrid'); return g && g.dataset.ready; }, null, { timeout: 60000 }); await page.evaluate(() => document.querySelector('#mClose').click());
    await save('Model.fplan'); await page.evaluate(() => document.querySelector('#exampleBtn').click()); await save('Model.fplan');
    const m = await of('Model.fplan'); await show(); await pick(0); await title(T('Model.fplan*')); await sleep(400);
    check(m.length === 1 && m[0].walls === 0 && await page.evaluate(() => !!document.querySelector('#stepBox') && !document.querySelector('#noShapes').textContent) && !!(await plan()).underlay, 'a version of a plan with an imported model has the model', JSON.stringify(m));

    // No room for the versions (their folder can't be made): the save itself still works, and says so.
    fs.rmSync(path.join(userData, 'versions'), { recursive: true }); fs.writeFileSync(path.join(userData, 'versions'), 'in the way');
    await open(f2); await add(); await save('Other.fplan');
    check(file(f2).boxes.length === 2 && /could not be kept/.test(await page.evaluate(() => document.querySelector('#toast').textContent)), 'when a version can’t be kept, the plan is still saved and a message says so');
  } finally { await app.close().catch(() => {}); }
  check(!errors.length, 'no page errors', errors.join(' | '));
}
