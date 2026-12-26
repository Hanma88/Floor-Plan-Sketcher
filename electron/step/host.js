// The STEP utility process (started by electron/step.js): reads STEP files and meshes the chosen
// parts, away from the main process and the page, so a huge file never freezes the app and running
// out of memory here cannot take the app down. Messages: { id, cmd, ... } in, { id, ok, result } out,
// plus { progress } while working.
import { Worker } from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boxSize, readStep } from './parse.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = process.parentPort;
const post = m => port.postMessage(m);
const progress = p => post({ progress: p });
const models = new Map();
let nextKey = 1;

port.on('message', async ({ data }) => {
  const { id, cmd } = data || {};
  try { post({ id, ok: true, result: await cmds[cmd](data) }); }
  catch (e) { const m = String((e && e.message) || e); post({ id, ok: false, error: /allocation failed|invalid (typed )?array( buffer)? length|out of memory/i.test(m) ? 'There is not enough memory for this file.' : m }); }
});

const cmds = {
  async scan({ file }) {
    const m = await readStep(file, progress);
    const key = nextKey++;
    models.set(key, m);
    return { key, ...m.tree() };
  },
  release({ key }) { models.delete(key); return true; },
  // nodes: occurrence numbers from scan. Returns each distinct part once (triangles in the part's own
  // frame, inches) and every chosen occurrence with its placement.
  async mesh({ key, nodes, dir, defeature = 0.5, deflection = 0.1, workers = 0 }) {
    const m = models.get(key); if (!m) throw new Error('The file is no longer loaded. Import it again.');
    const all = m.tree().nodes;
    const sel = nodes.filter(i => all[i] && all[i].h);
    const pds = [...new Set(sel.map(i => all[i].pd))];
    const nw = workers || Math.max(1, Math.min(3, os.cpus().length - 1, Math.floor(os.totalmem() / (4 << 30))));
    const got = new Map();
    let pass = 0, todo = pds, dft = defeature, defl = deflection;
    // First try as asked; parts that fail get a second try with fewer details; the rest become boxes.
    while (todo.length && pass < 2) {
      const sub = path.join(dir, `pass${pass}`);
      const files = await m.extract(todo, sub, { defeature: dft }, p => progress({ ...p, pass }));
      const jobs = files.filter(f => f.file);
      for (const f of files) if (!f.file) got.set(f.pd, { how: 'box', reason: 'too detailed' });
      const res = await meshAll(jobs.map(f => ({ pd: f.pd, file: f.file, deflection: defl })), nw, (done, total) => progress({ phase: 'mesh', done, total, pass }));
      for (const [pd, r] of res) if (r.pos) got.set(pd, { how: 'mesh', pos: r.pos, idx: r.idx, bb: r.bb, tris: r.tris, defeature: dft });
      fs.rmSync(sub, { recursive: true, force: true });
      todo = jobs.map(f => f.pd).filter(pd => !got.has(pd));
      pass++; dft = Math.max(2, dft * 4); defl *= 2;
    }
    for (const pd of todo) got.set(pd, { how: 'box', reason: 'could not be meshed' });
    const parts = pds.map(pd => {
      const g = got.get(pd), name = m.name(pd);
      if (g.how === 'mesh') return { pd, name, ...g };
      const b = m.localBox(pd) || [0, 0, 0, 1, 1, 1];
      return { pd, name, how: 'box', reason: g.reason, ...boxMesh(b), bb: b };
    });
    const index = new Map(pds.map((pd, i) => [pd, i]));
    const inst = sel.map(i => ({ node: i, part: index.get(all[i].pd), M: m.matrix(i) }));
    return { parts, inst, workers: nw };
  },
};

// A box as 8 corners and 12 triangles, for parts that could not be meshed.
function boxMesh(b) {
  const pos = new Float32Array(24);
  for (let k = 0; k < 8; k++) { pos[k * 3] = k & 1 ? b[3] : b[0]; pos[k * 3 + 1] = k & 2 ? b[4] : b[1]; pos[k * 3 + 2] = k & 4 ? b[5] : b[2]; }
  const idx = new Uint32Array([0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5]);
  return { pos, idx, tris: 12, size: boxSize(b) };
}

// Mesh part files on a few worker threads. A part that takes too long, crashes its worker or comes
// back empty is reported as failed; the worker is replaced.
function meshAll(jobs, nw, onDone) {
  const queue = jobs.slice(), results = new Map(); let done = 0;
  const TIMEOUT = 240000;
  const spawn = () => new Promise(resolve => {
    const w = new Worker(path.join(here, 'mesher.js'));
    w.once('message', () => resolve(w));
    w.once('error', () => resolve(null));
  });
  const run = (w, job) => new Promise(resolve => {
    let t = null;
    const finish = r => { clearTimeout(t); w.off('message', onMsg); w.off('exit', onExit); w.off('error', onErr); resolve(r); };
    const onMsg = r => { if (r.id === job.id) finish(r); };
    const onExit = () => finish({ error: 'worker stopped', dead: true });
    const onErr = e => finish({ error: String(e && e.message), dead: true });
    w.on('message', onMsg); w.once('exit', onExit); w.once('error', onErr);
    t = setTimeout(() => { w.terminate(); finish({ error: 'took too long', dead: true }); }, TIMEOUT);
    w.postMessage(job);
  });
  let nextId = 1;
  async function lane() {
    let w = null;
    while (queue.length) {
      const job = { ...queue.shift(), id: nextId++ };
      if (!w) w = await spawn();
      if (!w) { results.set(job.pd, { error: 'could not start OpenCascade' }); continue; }
      const r = await run(w, job);
      if (r.dead || r.recycle) {
        if (!r.dead && w.threadId >= 0) await new Promise(res => { const t = setTimeout(() => { w.terminate(); res(); }, 5000); w.once('exit', () => { clearTimeout(t); res(); }); });
        w = null;
      }
      results.set(job.pd, r);
      try { fs.rmSync(job.file, { force: true }); } catch { /* ignore */ }
      onDone(++done, jobs.length);
    }
    if (w) await w.terminate();
  }
  return Promise.all(Array.from({ length: Math.min(nw, queue.length) }, lane)).then(() => results);
}
