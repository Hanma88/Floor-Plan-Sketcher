// Files: New, Open, Save, Save As, recent files, unsaved-changes prompts, closing, reopening the last
// plan, crash recovery, and opening a file from the command line or a second launch (double-click).
// Native dialogs are replaced by stubs that answer as a user would.
import { execSync, spawn } from 'node:child_process';
import electronPath from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, root, sleep, tempDir } from './lib.mjs';
import { menuClick } from './shell.mjs';

// answers: { save: filePath|null, open: filePath|null, ask: 'save'|'discard'|'cancel' }
export async function stubDialogs(app, answers) {
  await app.evaluate(({ dialog }, a) => {
    dialog.showSaveDialog = async () => (a.save ? { canceled: false, filePath: a.save } : { canceled: true, filePath: '' });
    dialog.showOpenDialog = async () => (a.open ? { canceled: false, filePaths: [a.open] } : { canceled: true, filePaths: [] });
    dialog.showMessageBox = async (_w, o) => ({ response: o && o.buttons && o.buttons[0] === 'Save' ? ({ save: 0, discard: 1, cancel: 2 })[a.ask || 'cancel'] : 0, checkboxChecked: false });
  }, answers);
}
const title = page => page.evaluate(() => document.title);
const waitTitle = (page, t) => page.waitForFunction(t => document.title === t, t, { timeout: 5000 }).then(() => true, () => false);
const walls = page => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher') || '{"walls":[]}').walls.length);
const click = (page, sel) => page.evaluate(s => document.querySelector(s).click(), sel);
const T = n => `${n} — Floor Plan Sketcher`;

export async function files() {
  console.log('\nFiles');
  const dir = tempDir('fps-files-'), userData = tempDir();
  const f1 = path.join(dir, 'Kitchen.fplan'), f2 = path.join(dir, 'Kitchen copy.fplan');
  let { app, page, errors } = await launch({ userData });

  check(await waitTitle(page, T('Untitled')), 'a new window is an untitled plan', await title(page));
  const bar = await page.evaluate(() => [...document.querySelectorAll('header > button')].map(b => b.textContent).join(','));
  check(bar.includes('Open,Save') && !bar.includes('Save / Open'), `toolbar has Open and Save (${bar})`);

  await click(page, '#exampleBtn');
  check(await waitTitle(page, T('Untitled*')), 'an edit marks the plan as changed (*)');
  const n0 = await walls(page);

  await stubDialogs(app, { save: f1 });
  await menuClick(app, 'File', 'Save');
  check(await waitTitle(page, T('Kitchen.fplan')), 'Save asks for a name, then the title shows the file');
  const saved = JSON.parse(fs.readFileSync(f1, 'utf8'));
  check(saved.format === 'floorplan-sketcher' && saved.walls.length === n0 && saved.settings, `the file is the plan as JSON (${saved.walls.length} walls)`);

  await page.keyboard.press('Control+z');
  await sleep(100);
  const afterUndo = await title(page);
  await page.keyboard.press('Control+y');
  check(afterUndo === T('Kitchen.fplan*') && await waitTitle(page, T('Kitchen.fplan')), 'undo marks it changed, redo back to the saved state clears the mark');

  await click(page, '#clearBtn');
  await stubDialogs(app, { ask: 'cancel' });
  await menuClick(app, 'File', 'New');
  check(await walls(page) === 0 && await title(page) === T('Kitchen.fplan*'), 'New with unsaved changes: Cancel keeps everything');
  await page.keyboard.press('Control+z');
  await sleep(100);
  await stubDialogs(app, { ask: 'discard' });
  await click(page, '#clearBtn');
  await menuClick(app, 'File', 'New');
  check(await waitTitle(page, T('Untitled')) && await walls(page) === 0, "New: Don't save starts an empty untitled plan");

  await stubDialogs(app, { open: f1 });
  await menuClick(app, 'File', 'Open…');
  check(await waitTitle(page, T('Kitchen.fplan')) && await walls(page) === n0, 'Open reads the file back');
  await page.keyboard.press('Control+z');
  await sleep(100);
  check(await walls(page) === n0 && await title(page) === T('Kitchen.fplan'), 'after Open, undo does not reach the previous plan');

  await stubDialogs(app, { save: f2 });
  await menuClick(app, 'File', 'Save as…');
  check(await waitTitle(page, T('Kitchen copy.fplan')) && fs.existsSync(f2), 'Save as writes a new file and switches to it');
  const recent = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.find(i => i.label.replace(/&/g, '') === 'Open recent').submenu.items.map(i => i.label));
  check(recent[0].includes('Kitchen copy.fplan') && recent[1].includes('Kitchen.fplan'), 'Open recent lists both, newest first');

  // Close with unsaved changes: Cancel keeps the window, Save writes the file and closes.
  await page.evaluate(() => { document.querySelector('[data-tool="wall"]').click(); });
  await click(page, '#clearBtn');
  await stubDialogs(app, { ask: 'cancel' });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await sleep(400);
  check(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length) === 1, 'closing with unsaved changes: Cancel keeps the window open');
  await stubDialogs(app, { ask: 'save' });
  const closed = app.waitForEvent('close');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await closed;
  check(JSON.parse(fs.readFileSync(f2, 'utf8')).walls.length === 0, 'closing: Save writes the file, then the app exits');
  check(errors.length === 0, 'no page errors', errors.join(' | '));

  // Next start reopens the last plan.
  ({ app, page, errors } = await launch({ userData }));
  check(await waitTitle(page, T('Kitchen copy.fplan')), 'the next start reopens the last plan');

  // Crash with unsaved changes: the next start restores them.
  await stubDialogs(app, { open: f1, ask: 'discard' });
  await menuClick(app, 'File', 'Open…');
  await waitTitle(page, T('Kitchen.fplan'));
  await click(page, '#clearBtn');
  await waitTitle(page, T('Kitchen.fplan*'));
  await sleep(1500);
  // Simulate a crash: kill the whole process tree (on Windows Playwright's process is a wrapper).
  try { execSync(`taskkill /T /F /PID ${app.process().pid}`, { stdio: 'ignore' }); } catch { /* already gone */ }
  await sleep(1500);
  ({ app, page, errors } = await launch({ userData }));
  check(await waitTitle(page, T('Kitchen.fplan*')) && await walls(page) === 0, 'after a crash, unsaved changes come back (still marked unsaved)');
  const toast = await page.evaluate(() => document.querySelector('#toast').textContent);
  check(/Restored/.test(toast), `and the app says so ("${toast}")`);

  // Double-click while running: a second launch hands the file to this window and exits.
  await stubDialogs(app, { ask: 'discard' });
  const env = { ...process.env, FPS_USER_DATA: userData, FPS_TEST_HIDDEN: '1' };
  delete env.ELECTRON_RUN_AS_NODE; delete env.VITE_DEV_SERVER_URL;
  const second = spawn(electronPath, ['.', f2], { cwd: root, env, stdio: 'ignore' });
  const code = await new Promise(r => second.on('exit', r));
  check(code === 0 && await waitTitle(page, T('Kitchen copy.fplan')), 'a second launch with a file opens it in the running window');

  // A recent file that was deleted: clear error, and it leaves the list.
  fs.rmSync(f1);
  await menuClick(app, 'File', 'Open recent', `2  ${f1}`);
  await sleep(300);
  const err = await page.evaluate(() => document.querySelector('#modal').style.display === 'flex' ? document.querySelector('#modalBox').textContent : '');
  const recent2 = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.find(i => i.label.replace(/&/g, '') === 'Open recent').submenu.items.map(i => i.label).join('|'));
  check(/no longer exists/.test(err) && !recent2.includes('Kitchen.fplan|') && !recent2.includes(`${f1}`), 'a missing recent file shows an error and leaves the list');
  await click(page, '#mClose');

  // Not a plan file.
  const bad = path.join(dir, 'notes.txt'); fs.writeFileSync(bad, 'hello');
  await stubDialogs(app, { open: bad });
  await menuClick(app, 'File', 'Open…');
  await sleep(300);
  const err2 = await page.evaluate(() => document.querySelector('#modalBox').textContent);
  check(/not a floor plan file/.test(err2) && await title(page) === T('Kitchen copy.fplan'), 'opening a file that is not a plan explains and changes nothing');
  await click(page, '#mClose');

  // Paste plan text opens as a new unsaved plan.
  await menuClick(app, 'File', 'Paste plan text…');
  await page.waitForSelector('#projTxt');
  const txt = JSON.stringify(saved);
  await page.evaluate(t => { document.querySelector('#projTxt').value = t; document.querySelector('#loadProj').click(); }, txt);
  check(await waitTitle(page, T('Untitled*')) && await walls(page) === n0, 'Paste plan text opens it as a new, unsaved plan');
  check(errors.length === 0, 'no page errors', errors.join(' | '));
  await stubDialogs(app, { ask: 'discard' });
  await app.close();

  // Opening a file given on the command line (what double-clicking a .fplan does).
  ({ app, page, errors } = await launch({ userData: tempDir(), args: [f2] }));
  check(await waitTitle(page, T('Kitchen copy.fplan')), 'starting with a file argument opens that file');
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
