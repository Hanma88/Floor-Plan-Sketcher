// A worker thread in the STEP utility process: turns one part file at a time into triangles with
// OpenCascade (occt-import-js, WebAssembly, LGPL-2.1). Lengths come back in inches.
// The WebAssembly memory only grows, so after a big part the worker exits and host.js starts a new one.
import { parentPort } from 'node:worker_threads';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const init = require('occt-import-js');
let occt = await init();
const RECYCLE_BYTES = 768 << 20;

parentPort.on('message', async job => {
  let out;
  try { out = mesh(job); }
  catch (e) { out = { error: String((e && e.message) || e).slice(0, 200) }; }
  const big = !occt || (occt.HEAPU8 && occt.HEAPU8.length > RECYCLE_BYTES);
  out.id = job.id; out.recycle = !!(big || out.error);
  parentPort.postMessage(out, out.pos ? [out.pos.buffer, out.idx.buffer] : []);
  if (out.recycle) process.exit(0);
});
parentPort.postMessage({ ready: true });

function mesh({ file, deflection = 0.1 }) {
  const buf = fs.readFileSync(file);
  const res = occt.ReadStepFile(new Uint8Array(buf.buffer, buf.byteOffset, buf.length), {
    linearUnit: 'inch', linearDeflectionType: 'absolute_value', linearDeflection: deflection, angularDeflection: 0.5,
  });
  if (!res || !res.success) return { error: 'OpenCascade could not read this part' };
  let nv = 0, nt = 0;
  for (const m of res.meshes) { nv += m.attributes.position.array.length / 3; nt += m.index.array.length / 3; }
  if (!nt) return { empty: true };
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(nt * 3);
  const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  let v0 = 0, i0 = 0;
  for (const m of res.meshes) {
    const p = m.attributes.position.array, ix = m.index.array;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      pos[v0 * 3 + i] = x; pos[v0 * 3 + i + 1] = y; pos[v0 * 3 + i + 2] = z;
      if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (z < bb[2]) bb[2] = z;
      if (x > bb[3]) bb[3] = x; if (y > bb[4]) bb[4] = y; if (z > bb[5]) bb[5] = z;
    }
    for (let i = 0; i < ix.length; i++) idx[i0 + i] = ix[i] + v0;
    v0 += p.length / 3; i0 += ix.length;
  }
  if (!bb.every(v => Math.abs(v) < 1e9)) return { error: 'its size can\'t be right' };
  return { pos, idx, bb, tris: nt };
}
