// Plan files: open/save dialogs, reading and writing, recent files, the current document and the
// crash-recovery record. The page asks for these through preload.cjs; it never gets file access itself
// and can only read files the user picked (dialog, recent list, double-click).
import { app, dialog, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { handle, mainWin as win } from './ipc.js';
import { keepOld, listVersions, readVersion } from './versions.js';

export const EXT = 'fplan';
const MAX_BYTES = 512 * 1024 * 1024;   // plans with an imported STEP model can be large
const RECENT_MAX = 10;

let onRecentChange = () => {};
export const doc = { path: null, dirty: false, opening: false };   // the page keeps this up to date
const known = new Set();                            // files the page may read
let recent = [];
let startupFile = null;                             // file passed on the command line

const userFile = n => path.join(app.getPath('userData'), n);
const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const nameOf = p => (p ? path.basename(p) : 'Untitled');
const norm = p => path.resolve(p);
const sameFile = (a, b) => a && b && norm(a).toLowerCase() === norm(b).toLowerCase();

// ---- recent files ----
export const recentFiles = () => recent.slice();
function addRecent(p) {
  recent = [norm(p), ...recent.filter(r => !sameFile(r, p))].slice(0, RECENT_MAX);
  try { fs.writeFileSync(userFile('recent.json'), JSON.stringify(recent, null, 1)); } catch { /* not important */ }
  app.addRecentDocument(p);   // Windows jump list
  onRecentChange();
}
function dropRecent(p) {
  recent = recent.filter(r => !sameFile(r, p));
  try { fs.writeFileSync(userFile('recent.json'), JSON.stringify(recent, null, 1)); } catch { /* not important */ }
  onRecentChange();
}
export function clearRecent() {
  recent = []; app.clearRecentDocuments();
  try { fs.writeFileSync(userFile('recent.json'), '[]'); } catch { /* not important */ }
  onRecentChange();
}
export function allowPath(p) { known.add(norm(p).toLowerCase()); }
const isKnown = p => known.has(norm(p).toLowerCase());

// ---- the session record: which file was open and whether it had unsaved changes ----
// The plan itself is autosaved in the page's localStorage on every edit; this record tells the next
// start whether that autosave is unsaved work to restore (dirty) or can be replaced by the file.
// opening: it was still being opened. An app that gets stuck in a plan, or crashes over it, must not
// open it by itself again and again, so the next start asks first.
function writeSession({ path: p, dirty, opening } = doc) {
  try { fs.writeFileSync(userFile('session.json'), JSON.stringify({ path: p, dirty, ...(opening ? { opening: true } : {}) })); } catch { /* not important */ }
}
export function closedCleanly() { doc.dirty = false; writeSession(); }

// ---- reading and writing ----
function readPlanFile(p) {
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return { error: 'That is not a file.' };
    if (st.size > MAX_BYTES) return { error: 'The file is too large to be a plan.' };
    const text = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
    return { path: norm(p), name: nameOf(p), text };
  } catch (e) {
    return { error: e.code === 'ENOENT' ? 'The file no longer exists.' : e.message, missing: e.code === 'ENOENT' };
  }
}
function writeFileSafely(p, text) {
  // Write a temporary file and rename it over the old one, so a crash mid-save never leaves half a file.
  const tmp = `${p}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, p); }
  catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    fs.writeFileSync(p, text, 'utf8');   // e.g. the rename was refused; write in place
  }
}

export function fileFromArgv(argv) {
  const args = argv.slice(app.isPackaged ? 1 : 2).filter(a => !a.startsWith('-'));
  for (const a of args.reverse()) {
    try { if (fs.statSync(a).isFile()) return norm(a); } catch { /* not a file */ }
  }
  return null;
}
export function setStartupFile(p) { if (p) { startupFile = p; allowPath(p); } }

// What the page should show at start: unsaved work from last time, the last plan, or a blank one. (Or it
// has to ask, when the last plan was never open completely: stuck.)
function startup() {
  const s = readJson(userFile('session.json'), {}) || {}; if (typeof s.path !== 'string') s.path = null;
  const res = { mode: 'blank' }, other = startupFile && !sameFile(startupFile, s.path);
  if (s.dirty || (s.opening && s.path && !other)) {
    Object.assign(res, { mode: s.opening ? 'stuck' : 'recover', path: s.path, name: nameOf(s.path), dirty: !!s.dirty });
    if (s.path) allowPath(s.path);
    if (other) res.openAfter = startupFile;
  } else {
    const p = startupFile || s.path;
    if (p) {
      const r = readPlanFile(p);
      if (r.error) { res.error = `Could not reopen ${nameOf(p)}: ${r.error}`; if (r.missing && !startupFile) dropRecent(p); }
      else { Object.assign(res, { mode: 'open' }, r); allowPath(p); }
    }
  }
  startupFile = null;
  if (res.mode !== 'blank') { doc.opening = true; writeSession({ path: res.path, dirty: !!res.dirty, opening: true }); }
  return res;
}

async function openDialog() {
  const r = await dialog.showOpenDialog(win(), {
    title: 'Open plan', properties: ['openFile'],
    defaultPath: docFolder(),
    filters: [{ name: 'Floor plans', extensions: [EXT, 'json', 'txt'] }, { name: 'All files', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  allowPath(r.filePaths[0]);
  return readPlanFile(r.filePaths[0]);
}

// apart: not as the open plan, but as a file of its own beside it.
async function saveFile(text, { as = false, apart = false, suggest = 'Untitled' } = {}) {
  let p = doc.path;
  if (as || !p) {
    const r = await dialog.showSaveDialog(win(), {
      title: as ? 'Save plan as' : 'Save plan',
      defaultPath: (!apart && p) || path.join(docFolder(), `${suggest}.${EXT}`),
      filters: [{ name: 'Floor plan', extensions: [EXT] }],
    });
    if (r.canceled || !r.filePath) return null;
    p = r.filePath;
  }
  const kept = keepOld(p, text);   // the plan as it was goes to the older versions first
  try { writeFileSafely(p, text); }
  catch (e) { return { error: `Could not save ${nameOf(p)}: ${e.message}` }; }
  allowPath(p);
  return { path: norm(p), name: nameOf(p), ...(kept ? {} : { notKept: true }) };
}

async function askSave(name) {
  const r = await dialog.showMessageBox(win(), {
    type: 'warning', title: 'Floor Plan Sketcher', message: `Save changes to ${name}?`,
    detail: "If you don't save, your changes will be lost.",
    buttons: ['Save', "Don't save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
  });
  return ['save', 'discard', 'cancel'][r.response] || 'cancel';
}

// The folder to offer in save dialogs: the open plan's folder, else Documents.
export const docFolder = () => (doc.path ? path.dirname(doc.path) : app.getPath('documents'));

export function initFiles({ recentChanged, closeWindow }) {
  onRecentChange = recentChanged;
  recent = readJson(userFile('recent.json'), []).filter(p => typeof p === 'string');
  recent.forEach(allowPath);

  handle('file:startup', startup);
  handle('file:open-dialog', openDialog);
  handle('file:read', p => {
    if (typeof p !== 'string' || !isKnown(p)) return { error: 'That file was not chosen in this session.' };
    const r = readPlanFile(p);
    if (r.missing) dropRecent(p);
    return r;
  });
  handle('file:save', (text, opts) => typeof text === 'string' ? saveFile(text, opts || {}) : null);
  handle('file:versions', () => listVersions(doc.path));
  handle('file:read-version', (key, id) => { const r = readVersion(String(key), String(id)); if (r.path) allowPath(r.path); return r; });
  handle('file:set-doc', d => {
    const p = d && typeof d.path === 'string' && isKnown(d.path) ? norm(d.path) : null;
    const changed = !sameFile(p, doc.path) || doc.dirty !== !!d.dirty || doc.opening !== !!d.opening;
    const newPath = p && !sameFile(p, doc.path);
    doc.path = p; doc.dirty = !!(d && d.dirty); doc.opening = !!(d && d.opening);
    if (newPath) addRecent(p);
    if (changed) writeSession();
  });
  handle('file:ask-save', name => askSave(String(name || 'Untitled')));
  handle('file:close-window', () => closeWindow());
  handle('file:flush', () => session.defaultSession.flushStorageData());
}
