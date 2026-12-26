// STEP import (.stp / .step), main-process side: the file dialog, and the STEP utility process
// (step/host.js) that reads files and meshes parts. The page asks through preload.cjs; it can only
// import files the user picked in the dialog, and gets back the tree and the triangles, never file access.
import { app, dialog, utilityProcess } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { docFolder } from './files.js';
import { handle, mainWin } from './ipc.js';

// In the installed app the step folder and occt-import-js are unpacked from the asar archive
// (package.json asarUnpack), because utility processes and worker threads load them from disk.
const stepDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'step').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const known = new Map();   // lower-case path -> path, for files picked in the dialog
let host = null, nextId = 1, jobs = 0;
const pending = new Map();
const tempRoot = () => path.join(app.getPath('userData'), 'step-temp');

function progress(p) { const w = mainWin(); if (w && !w.isDestroyed()) w.webContents.send('step:progress', p); }

function startHost() {
  if (host) return host;
  const h = utilityProcess.fork(path.join(stepDir, 'host.js'), [], { serviceName: 'Floor Plan Sketcher STEP import', stdio: 'ignore' });
  h.on('message', m => {
    if (m && m.progress) { progress(m.progress); return; }
    const p = m && pending.get(m.id); if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error));
  });
  h.on('exit', code => {
    if (host === h) host = null;
    // Only its own work: the next import may already be running in a new process.
    for (const [id, p] of pending) if (p.h === h) { pending.delete(id); p.reject(new Error(p.cancelled ? 'cancelled' : `The STEP reader stopped (code ${code}). The file may be too large for the memory available.`)); }
  });
  host = h;
  return h;
}
function call(cmd, args) {
  const h = startHost(), id = nextId++;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject, h }); h.postMessage({ id, cmd, ...args }); });
}
function stopHost(cancelled) {
  if (!host) return;
  for (const p of pending.values()) p.cancelled = cancelled;
  host.kill(); host = null;
}

async function openDialog() {
  const r = await dialog.showOpenDialog(mainWin(), {
    title: 'Import STEP', defaultPath: docFolder(), properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'STEP files', extensions: ['stp', 'step'] }, { name: 'All files', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  return r.filePaths.map(p => {
    known.set(path.resolve(p).toLowerCase(), path.resolve(p));
    let size = 0, date = 0; try { const st = fs.statSync(p); size = st.size; date = st.mtimeMs; } catch { /* checked when read */ }
    return { path: path.resolve(p), name: path.basename(p), size, date };
  });
}

async function scan(p) {
  const file = typeof p === 'string' && known.get(path.resolve(p).toLowerCase());
  if (!file) throw new Error('That file was not chosen in this session.');
  if (!fs.existsSync(file)) throw new Error(`${path.basename(file)} no longer exists.`);
  return call('scan', { file });
}

async function mesh(req) {
  if (!req || !Number.isInteger(req.key) || !Array.isArray(req.nodes) || !req.nodes.every(Number.isInteger)) throw new Error('Bad request');
  const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const dir = path.join(tempRoot(), `job-${process.pid}-${++jobs}`);
  try {
    return await call('mesh', { key: req.key, nodes: req.nodes, dir, defeature: num(req.defeature, 0, 12, 0.5), deflection: num(req.deflection, 0.01, 2, 0.1) });
  } finally { fs.rm(dir, { recursive: true, force: true }, () => {}); }
}

export function initStep() {
  // Part files left behind by a crash are removed at the next start.
  fs.rm(tempRoot(), { recursive: true, force: true }, () => {});
  handle('step:open-dialog', openDialog);
  handle('step:scan', scan);
  handle('step:mesh', mesh);
  handle('step:cancel', () => { stopHost(true); return true; });
  handle('step:finish', () => { stopHost(false); return true; });
  app.on('before-quit', () => stopHost(true));
}
