// Imported STEP models (the underlay): geometry, sections for the plan and the side views, bounds,
// snapping, and saving. S.underlay holds the small settings that undo and autosave track (offsets,
// cut heights, visibility, which models). The triangles live here, outside S, so autosave and undo stay
// fast. They are saved in the .fplan as "stepData" and kept in IndexedDB so crash recovery has them too.
//
// Coordinates: a model point (X, Y, Z) in inches is drawn at plan x = X + dx, plan y = dy - Y
// (plan y points down), height Z + dz. dx, dy, dz are set by the first import and shared by every
// model in the plan, so separate files of one assembly stay lined up.
import { mode, S } from '../state.js';
import { proj, rayHit } from '../geom.js';
import { selBoxes } from '../selection.js';
import { draw } from '../render/draw.js';
import { build3D } from '../render/view3d.js';
import { renderStepPanel } from './panel.js';
import { isLevel } from '../sides.js';
import { meets } from './solids.js';

const geos = new Map();   // geo id -> { parts: [{ n, pos, idx, bb, how }], inst: [{ p, M, g, n, a? }], asm?: [{ n, p }], enc, bytes, corners }: a is the assembly
// a part is in, and asm the assemblies: name and the one above it (-1 for none). Missing in plans from before December 23.
let version = 0;          // changes whenever geometry arrives
export const geoOf = id => geos.get(id);
export const missingGeometry = () => !!S.underlay && S.underlay.sources.some(s => !geos.has(s.geo));

// ---- encoding: positions quantized to 16 bits per part, deflated, base64 ----
const MAGIC = 0x47535046;   // "FPSG"
// How much the models of a plan may take together: bytes when they are unpacked, and corners of triangles, with every part counted as often as
// it is there. A whole vehicle with all its small parts needs about a tenth of that. A few MB of damaged or made-up data could ask for more
// memory than any computer has. An import has the same limits, so what comes in can always be opened again.
const MOST = { bytes: 1.5e9, corners: 6e7 };
// What is left of that beside the models of these sources.
export function roomBeside(sources) {
  const r = { ...MOST }; for (const s of sources) { const g = geos.get(s.geo); if (g) { r.bytes -= g.bytes; r.corners -= g.corners; } } return r;
}
const TOO_BIG = 'This is too detailed to work with. Leave out more small parts, or choose a lower accuracy.';
const deflate = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
async function inflate(bytes, most) {
  const got = []; let n = 0, o = 0;
  for await (const c of new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))) { n += c.length; if (n > most) throw new Error(TOO_BIG); got.push(c); }
  const u8 = new Uint8Array(n); for (const c of got) { u8.set(c, o); o += c.length; } return u8;
}
function toB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function fromB64(s) { const b = atob(s), u8 = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u8[i] = b.charCodeAt(i); return u8; }
const pad4 = n => (n + 3) & ~3;

export async function encodeGeo(g) {
  const head = { parts: g.parts.map(p => ({ n: p.n, nv: p.pos.length / 3, nt: p.idx.length / 3, bb: p.bb, how: p.how })),
    inst: g.inst.map(i => ({ p: i.p, g: i.g, n: i.n, ...(g.asm ? { a: i.a } : {}), M: Array.from(i.M, v => Math.round(v * 1e6) / 1e6) })), ...(g.asm ? { asm: g.asm.map(a => [a.n, a.p]) } : {}) };
  const json = new TextEncoder().encode(JSON.stringify(head));
  let size = 12 + pad4(json.length);
  for (const p of head.parts) size += pad4(p.nv * 6) + pad4(p.nt * 3 * (p.nv <= 65536 ? 2 : 4));
  const buf = new ArrayBuffer(size), dv = new DataView(buf), u8 = new Uint8Array(buf);
  dv.setUint32(0, MAGIC, true); dv.setUint32(4, 1, true); dv.setUint32(8, json.length, true); u8.set(json, 12);
  let o = 12 + pad4(json.length);
  g.parts.forEach((p, k) => {
    const h = head.parts[k], q = new Int16Array(buf, o, h.nv * 3);
    for (let i = 0; i < q.length; i++) { const a = i % 3, lo = p.bb[a], span = p.bb[a + 3] - lo; q[i] = span > 0 ? Math.round((p.pos[i] - lo) / span * 65534) - 32767 : -32767; }
    o += pad4(h.nv * 6);
    const ix = h.nv <= 65536 ? new Uint16Array(buf, o, h.nt * 3) : new Uint32Array(buf, o, h.nt * 3);
    ix.set(p.idx); o += pad4(h.nt * 3 * ix.BYTES_PER_ELEMENT);
  });
  return toB64(await deflate(u8));
}
// room: how much it may take (roomBeside), and what it takes goes off that. Throws when it is too much, or damaged.
export async function decodeGeo(enc, room) {
  const u8 = await inflate(fromB64(enc), room.bytes), buf = u8.buffer, dv = new DataView(buf), damaged = () => { throw new Error('Not STEP model data'); };
  if (dv.getUint32(0, true) !== MAGIC) damaged();
  const jl = dv.getUint32(8, true), head = JSON.parse(new TextDecoder().decode(u8.subarray(12, 12 + jl)));
  const count = v => Number.isInteger(v) && v >= 0, all = (L, n) => Array.isArray(L) && L.length === n && L.every(v => Math.abs(v) < 1e9), name = n => (typeof n === 'string' ? n : '');   // (NaN isn't < 1e9)
  if (!head.parts.every(h => count(h.nv) && count(h.nt) && all(h.bb, 6)) || !head.inst.every(i => all(i.M, 12))) damaged();
  const corners = head.inst.reduce((n, i) => n + (head.parts[i.p]?.nv || 0), 0); if (corners > room.corners) throw new Error(TOO_BIG);
  let o = 12 + pad4(jl);
  const parts = head.parts.map(h => {
    const q = new Int16Array(buf, o, h.nv * 3), pos = new Float32Array(h.nv * 3);
    for (let i = 0; i < q.length; i++) { const a = i % 3, lo = h.bb[a], span = h.bb[a + 3] - lo; pos[i] = lo + (q[i] + 32767) / 65534 * span; }
    o += pad4(h.nv * 6);
    const n = h.nt * 3, idx = h.nv <= 65536 ? Uint32Array.from(new Uint16Array(buf, o, n)) : new Uint32Array(buf.slice(o, o + n * 4));
    o += pad4(n * (h.nv <= 65536 ? 2 : 4)); for (let i = 0; i < n; i++) if (idx[i] >= h.nv) damaged();
    return { n: name(h.n), pos, idx, bb: h.bb, how: h.how };
  });
  const inst = head.inst.map(i => ({ ...i, n: name(i.n), ...('a' in i ? { a: count(i.a) ? i.a : -1 } : {}), M: Float64Array.from(i.M) })), asm = Array.isArray(head.asm) ? { asm: head.asm.map(([n, p]) => ({ n: name(n), p: count(p) ? p : -1 })) } : {};
  room.bytes -= u8.length; room.corners -= corners; return { parts, inst, ...asm, enc, bytes: u8.length, corners };
}

// ---- IndexedDB copy, for crash recovery ----
let dbp = null;
const db = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open('floorplan-step', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('geo');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
}));
const tx = async (mode2, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('geo', mode2), st = t.objectStore('geo'); const out = fn(st); t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }); };
const idbPut = (id, enc) => tx('readwrite', st => st.put(enc, id)).catch(() => {});
const idbGet = id => tx('readonly', st => st.get(id)).catch(() => null);
const idbKeys = () => tx('readonly', st => st.getAllKeys()).catch(() => []);
const idbDel = id => tx('readwrite', st => st.delete(id)).catch(() => {});

function changed() { version++; renderStepPanel(); if (mode === '3d') build3D(false); draw(); }
// Add geometry that was just imported (already encoded, then decoded, so it matches the saved file).
export function addGeometry(id, g) { geos.set(id, g); idbPut(id, g.enc); changed(); }
// Reading shapes takes a moment, up to a second for a whole vehicle. Until then they are on their way, not missing, and what needs all of
// them waits (geometryReady): a plan saved right after it was opened would lose them. When the app starts, the plan file and the copy in
// IndexedDB are both asked for them. Each shape is still read only once, and when one of the two doesn't have it, the other is asked.
const runs = new Set(), reading = new Map();   // what is being read: the lists, and for each geo id the promise that it was tried
export const geometryComing = () => runs.size > 0;
export async function geometryReady() { while (runs.size) await Promise.all(runs); }
async function read(list) {   // [geo id, where to get it from]
  const run = (async () => {
    const room = roomBeside(S.underlay ? S.underlay.sources : []);
    for (const [id, get] of list) {
      if (reading.has(id)) await reading.get(id);
      if (geos.has(id)) continue;
      const one = (async () => { const enc = await get(); if (enc) geos.set(id, await decodeGeo(enc, room)); })().catch(() => { /* drawn as missing */ });
      reading.set(id, one); await one; reading.delete(id);
    }
  })();
  runs.add(run); try { renderStepPanel(); await run; } finally { runs.delete(run); }
  changed();
}
// From the file of the plan that is open now: { geoId: encoded }.
export async function loadStepData(data) {
  const used = new Set(S.underlay ? S.underlay.sources.map(s => s.geo) : []);
  const list = Object.entries(data).filter(([id, enc]) => typeof enc === 'string' && used.has(id) && !geos.has(id)); if (!list.length) { changed(); return; }
  await read(list.map(([id, enc]) => [id, () => enc])); for (const [id, enc] of list) if (geos.has(id)) idbPut(id, enc);
}
// For the plan file: the encoded geometry of every model the plan uses.
export function stepDataOf(u) {
  if (!u) return null;
  const out = {}; for (const s of u.sources) { const g = geos.get(s.geo); if (g) out[s.geo] = g.enc; }
  return Object.keys(out).length ? out : null;
}
// At startup and after a crash: bring back geometry for the plan from IndexedDB, and drop what no plan uses.
export async function restoreGeometry() {
  const want = new Set(S.underlay ? S.underlay.sources.map(s => s.geo) : []), list = [...want].filter(id => !geos.has(id));
  if (list.length) await read(list.map(id => [id, () => idbGet(id)]));
  for (const k of await idbKeys()) if (!want.has(k) && !geos.has(k)) idbDel(k);
}

// The shapes that the models of a plan have in IndexedDB, as they are there, without reading them: { geoId: encoded }.
export async function keptShapes(u) {
  const out = {}; for (const s of (u && u.sources) || []) { const enc = await idbGet(s.geo); if (enc) out[s.geo] = enc; }
  return Object.keys(out).length ? out : null;
}

// ---- world-space triangles of everything visible ----
// What was taken out of a model (step/parts.js): [{ n: name, i: [part numbers, places in the geometry's inst] }].
export const removedOf = s => (Array.isArray(s.removed) ? s.removed.filter(r => r && Array.isArray(r.i)) : []);
// And what was made transparent, in the same way. That is only how it looks in 3D: everywhere else those parts are as they were.
export const clearOf = s => (Array.isArray(s.clear) ? s.clear.filter(r => r && Array.isArray(r.i)) : []);
// Every part where it is in the plan, also hidden and removed ones, by part number (null when it has no shape). They are
// kept, so hiding or removing parts only changes which of them are used.
const placed = new Map(); let serial = 0;   // geo id -> { at, id, items }
function placedOf(u, s) {
  const g = geos.get(s.geo), at = [u.dx, u.dy, u.dz].join(), k = placed.get(s.geo); if (!g) return null; if (k && k.at === at) return k;
  const items = g.inst.map((it, i) => {
    const p = g.parts[it.p]; if (!p) return null;
    const M = it.M, src = p.pos, pos = new Float32Array(src.length), b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let j = 0; j < src.length; j += 3) {
      const x = src[j], y = src[j + 1], z = src[j + 2];
      const X = M[0] * x + M[3] * y + M[6] * z + M[9] + u.dx, Y = u.dy - (M[1] * x + M[4] * y + M[7] * z + M[10]), Z = M[2] * x + M[5] * y + M[8] * z + M[11] + u.dz;
      pos[j] = X; pos[j + 1] = Y; pos[j + 2] = Z;
      if (X < b[0]) b[0] = X; if (Y < b[1]) b[1] = Y; if (Z < b[2]) b[2] = Z; if (X > b[3]) b[3] = X; if (Y > b[4]) b[4] = Y; if (Z > b[5]) b[5] = Z;
    }
    return b[0] <= b[3] ? { pos, idx: p.idx, bb: b, geo: s.geo, i, g: it.g } : null;
  });
  const made = { at, id: ++serial, items }; placed.set(s.geo, made); return made;
}
// What some parts of one model cover, by part number, wherever they are and also when they were removed: [x0, y0, z0, x1, y1, z1], or null.
export function partsBox(s, list) {
  const k = S.underlay && placedOf(S.underlay, s), L = k ? list.map(i => k.items[i]).filter(Boolean) : [];
  return L.length ? [0, 1, 2, 3, 4, 5].map(i => Math[i < 3 ? 'min' : 'max'](...L.map(it => it.bb[i]))) : null;
}
// All parts of all models: { key (changes when they are other parts, or in another place), items }, or null.
export function allParts() {
  const L = S.underlay ? S.underlay.sources.map(s => placedOf(S.underlay, s)).filter(Boolean) : [], items = L.flatMap(l => l.items.filter(Boolean));
  return items.length ? { key: L.map(l => l.id).join(), items } : null;
}
let worldKey = '', worldCache = null;
function keyOf(u) { return version + '|' + JSON.stringify([u.dx, u.dy, u.dz, u.hidden, u.sources.map(s => [s.geo, s.groups.map(g => (g.hidden ? 1 : 0)).join(''), removedOf(s).map(r => r.i)])]); }
// Changes when the model looks different from the side (not when it only moves, like when the floor is set).
export const lookKey = () => (S.underlay ? keyOf({ ...S.underlay, dx: 0, dy: 0, dz: 0, hidden: false }) : '');
export function world() {
  const u = S.underlay; if (!u || u.hidden) return null;
  const key = keyOf(u); if (key === worldKey) return worldCache;
  const items = []; let bb = null;
  for (const s of u.sources) {
    const all = placedOf(u, s), gone = new Set(removedOf(s).flatMap(r => r.i)); if (!all) continue;
    for (const it of all.items) {
      if (!it || gone.has(it.i) || (s.groups[it.g] && s.groups[it.g].hidden)) continue;
      const b = it.bb; items.push(it);
      bb = !bb ? b.slice() : [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.min(bb[2], b[2]), Math.max(bb[3], b[3]), Math.max(bb[4], b[4]), Math.max(bb[5], b[5])];
    }
  }
  worldKey = key; worldCache = items.length ? { items, bb, key } : null;
  sliceCache.clear();
  return worldCache;
}

// The same, also when the model is switched off (for the pictures of its sides). Hidden groups and removed parts stay out.
export function worldShown() {
  const u = S.underlay; if (!u || !u.hidden) return world();
  u.hidden = false; try { return world(); } finally { u.hidden = true; }
}

// The visible parts as the 3D view shows them: { solid, clear (the ones made transparent), key }.
let looksNow = { solid: [], clear: [], key: '' };
export function looks() {
  const w = S.underlay ? world() : null, key = w ? w.key + JSON.stringify(S.underlay.sources.map(s => clearOf(s).map(r => r.i))) : ''; if (looksNow.key === key) return looksNow;
  const by = new Map(w ? S.underlay.sources.map(s => [s.geo, new Set(clearOf(s).flatMap(r => r.i))]) : []), clear = it => by.get(it.geo).has(it.i);
  return looksNow = { solid: w ? w.items.filter(it => !clear(it)) : [], clear: w ? w.items.filter(clear) : [], key };
}

// How far below the floor boxes may go: down to the model's lowest point, or 0 without a model.
export const lowZ = () => { const w = S.underlay && worldShown(); return w ? Math.min(0, w.bb[2]) : 0; };
// The same for a water tank, a pump and so on: those can also hang under the floor of a plan without a model.
export const lowTank = () => (S.underlay ? lowZ() : -48);

// ---- sections: cut every triangle with a plane ----
// axis 2 = level cut at height v (segments in plan x, y); axis 1 = plan y = v (x, height); axis 0 = plan x = v (y, height).
const sliceCache = new Map();
function slice(axis, v) {
  const w = world(); if (!w) return null;
  const k = axis + ':' + v; if (sliceCache.has(k)) return sliceCache.get(k);
  const a = axis === 0 ? 1 : 0, b = axis === 2 ? 1 : 2;
  let out = new Float32Array(1 << 16), n = 0;
  const emit = (P, i, di, j, dj) => {
    if (n + 2 > out.length) { const o2 = new Float32Array(out.length * 2); o2.set(out); out = o2; }
    const t = di / (di - dj); out[n++] = P[i + a] + t * (P[j + a] - P[i + a]); out[n++] = P[i + b] + t * (P[j + b] - P[i + b]);
  };
  for (const it of w.items) {
    if (it.bb[axis] > v || it.bb[axis + 3] < v) continue;
    const P = it.pos, I = it.idx;
    for (let t = 0; t < I.length; t += 3) {
      const i0 = I[t] * 3, i1 = I[t + 1] * 3, i2 = I[t + 2] * 3;
      const d0 = P[i0 + axis] - v, d1 = P[i1 + axis] - v, d2 = P[i2 + axis] - v;
      const s0 = d0 >= 0, s1 = d1 >= 0, s2 = d2 >= 0;
      if (s0 === s1 && s1 === s2) continue;
      if (s0 !== s1) emit(P, i0, d0, i1, d1);
      if (s1 !== s2) emit(P, i1, d1, i2, d2);
      if (s2 !== s0) emit(P, i2, d2, i0, d0);
    }
  }
  const segs = out.slice(0, n);
  sliceCache.set(k, segs);
  if (sliceCache.size > 24) sliceCache.delete(sliceCache.keys().next().value);
  return segs;
}
export const cutHeight = () => (S.underlay && Number.isFinite(S.underlay.cut) ? S.underlay.cut : 48);
export const planSection = (z = cutHeight()) => slice(2, z);
// Where the side-view sections are: fy (Front/Back views cut along plan y = fy), lx (Left/Right at plan x = lx).
export function sectionLines() {
  const w = world(); if (!w) return null;
  const u = S.underlay;
  return { fy: Number.isFinite(u.fy) ? u.fy : (w.bb[1] + w.bb[4]) / 2, lx: Number.isFinite(u.lx) ? u.lx : (w.bb[0] + w.bb[3]) / 2, bb: w.bb };
}
// Where Top and Bottom cut the model, as a height: the one that was set (underlay.tz, underlay.bz), or else just under the sheet of the
// roof, where its bows are, and just under the floor, where the frame is. Those are looked up from a grid of spots: the usual height of the
// first thing from above, or from below. The plan's height when the model has no roof or floor.
let levels = { key: '' };
export function levelCut(view) {
  const u = S.underlay, up = view === 'top', own = up ? u.tz : u.bz; if (Number.isFinite(own)) return own;
  const w = world(); if (levels.key !== w.key) levels = { key: w.key };
  if (levels[view] === undefined) {
    const b = w.bb, half = (b[2] + b[5]) / 2, long = b[3] - b[0] >= b[4] - b[1], at = [];
    for (let i = 1; i < 10; i++) for (const j of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const [p, q] = long ? [i / 10, j] : [j, i / 10], x = b[0] + (b[3] - b[0]) * p, y = b[1] + (b[4] - b[1]) * q, B = [x - 0.5, y - 0.5, 0, x + 0.5, y + 0.5, 0];
      const m = meets(w.items, B, up ? 2 : 5, up ? b[5] + 1 : b[2] - 1); if (!m || (up ? m.at < half : m.at > half)) continue;
      at.push({ at: m.at, inner: up ? meets(w.items, B, 5, half).at : 0 });
    }
    at.sort((p, q) => p.at - q.at); const usual = at.length > 8 ? at[at.length >> 1].at : null;
    levels[view] = usual === null ? cutHeight() : up ? Math.max(...at.filter(p => Math.abs(p.at - usual) < 3).map(p => p.inner)) - 0.5 : usual - 1.5;
  }
  return Math.max(w.bb[2] + 0.1, Math.min(w.bb[5] - 0.1, levels[view]));
}
// Does the model hide what is between the points a and b of the plan, from height `low` to `high`, when it is seen from above (Top) or from
// below? So: is it under the roof, or over the floor? Some spots of it are looked at (parts of the way from a to b), and most of them
// decide: something outside that only reaches under an edge isn't hidden, and neither is a tank with a small part below it.
const ALL_OVER = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]], ALONG = [0.25, 0.5, 0.75].map(t => [t, t]);
let over = { key: '', at: new Map() };
export function behind(view, a, b, low, high, line = false) {
  const w = world(); if (!w) return false;
  if (over.key !== w.key || over.at.size > 5000) over = { key: w.key, at: new Map() };
  const up = view === 'top', k = [view, line, ...[a.x, a.y, b.x, b.y].map(v => v.toFixed(2))].join(); let at = over.at.get(k);
  if (!at) {
    at = (line ? ALONG : ALL_OVER).map(([p, q]) => { const x = a.x + (b.x - a.x) * p, y = a.y + (b.y - a.y) * q, m = meets(w.items, [x - 0.5, y - 0.5, 0, x + 0.5, y + 0.5, 0], up ? 2 : 5, up ? w.bb[5] + 1 : w.bb[2] - 1); return m ? m.at : up ? -Infinity : Infinity; });
    over.at.set(k, at);
  }
  return at.filter(v => (up ? v > high + 0.05 : v < low - 0.05)).length * 2 > at.length;
}
// Where a side view cuts the model: through the middle of the selected box, so the outline is right for that spot
// (through what several selected boxes have in common); otherwise at the section line. at: a plan position (y or x), in Top and Bottom
// a height.
export function sectionAt(view) {
  const L = sectionLines(); if (!L) return null;
  const a = isLevel(view) ? 2 : view === 'front' || view === 'back' ? 1 : 0;
  let lo = -Infinity, hi = Infinity;
  for (const b of selBoxes()) { const p = [b.x, b.y, b.z0][a]; lo = Math.max(lo, p); hi = Math.min(hi, a === 2 ? b.z1 : p + (a ? b.d : b.w)); }
  const mid = (lo + hi) / 2;   // NaN when no box is selected
  if (hi > lo && mid > L.bb[a] && mid < L.bb[a + 3]) return { at: mid, box: true, from: L.bb[a] };
  return { at: a === 2 ? levelCut(view) : a ? L.fy : L.lx, box: false, from: L.bb[a] };
}
// Section for a side view, as (left to right, up) pairs in that view's directions.
export function sideSection(view) {
  const cut = sectionAt(view); if (!cut) return null;
  const segs = slice(isLevel(view) ? 2 : view === 'front' || view === 'back' ? 1 : 0, cut.at); if (!segs) return null;
  if (view === 'front' || view === 'left' || view === 'bottom') return segs;
  const k = 'm' + view + ':' + cut.at;
  if (!sliceCache.has(k)) { const m = segs.slice(); for (let i = view === 'top' ? 1 : 0; i < m.length; i += 2) m[i] = -m[i]; sliceCache.set(k, m); }
  return sliceCache.get(k);
}

// ---- bounds ----
export function planBounds() {
  const w = world(); if (!w) return null;
  return { minX: w.bb[0], maxX: w.bb[3], minY: w.bb[1], maxY: w.bb[4] };
}
// In a side view: h range and height range (front: h = x, back: -x, left: y, right: -y). In Top and Bottom y takes the place of the height.
export function elevBounds(view) {
  const w = world(); if (!w) return null;
  const b = w.bb; if (isLevel(view)) return { minH: b[0], maxH: b[3], minZ: view === 'top' ? -b[4] : b[1], maxZ: view === 'top' ? -b[1] : b[4] };
  const h = view === 'front' ? [b[0], b[3]] : view === 'back' ? [-b[3], -b[0]] : view === 'left' ? [b[1], b[4]] : [-b[4], -b[1]];
  return { minH: h[0], maxH: h[1], minZ: b[2], maxZ: b[5] };
}

// ---- snapping to the outline: the plan section, or in a side view that view's section ----
const CELL = 6;
const indexes = new WeakMap();   // section -> its grid of 6" cells
const isSide = () => mode !== 'plan' && mode !== '3d';
function index(segs) {
  if (!segs || !segs.length) return null;
  if (indexes.has(segs)) return indexes.get(segs);
  const cells = new Map(), key = (i, j) => i * 73856093 ^ j * 19349663;
  for (let s = 0; s < segs.length; s += 4) {
    const i0 = Math.floor(Math.min(segs[s], segs[s + 2]) / CELL), i1 = Math.floor(Math.max(segs[s], segs[s + 2]) / CELL);
    const j0 = Math.floor(Math.min(segs[s + 1], segs[s + 3]) / CELL), j1 = Math.floor(Math.max(segs[s + 1], segs[s + 3]) / CELL);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4096) continue;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); const c = cells.get(k); if (c) c.push(s); else cells.set(k, [s]); }
  }
  const ix = { segs, cells, key }; indexes.set(segs, ix);
  return ix;
}
// Every line in the cells that x0..x1, y0..y1 touches, once.
function inCells(ix, x0, x1, y0, y1, fn) {
  const seen = new Set();
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
    for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++)
      for (const s of ix.cells.get(ix.key(i, j)) || []) if (!seen.has(s)) { seen.add(s); fn(s); }
}
// Side sections hold heights (up), while points on screen have y down: k turns one into the other.
function near(p, r, fn) {
  const side = isSide(), ix = index(side ? sideSection(mode) : planSection()), k = side ? -1 : 1; if (!ix) return;
  inCells(ix, p.x - r, p.x + r, k * p.y - r, k * p.y + r, s => fn({ x: ix.segs[s], y: k * ix.segs[s + 1] }, { x: ix.segs[s + 2], y: k * ix.segs[s + 3] }));
}
// The nearest corner of the section outline within tol, or null.
export function snapCorner(p, tol) {
  let best = null, bd = tol;
  near(p, tol, (a, b) => { for (const q of [a, b]) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = q; } } });
  return best && { x: best.x, y: best.y };
}
// The nearest point q on the section outline within tol, with its line a-b, or null.
export function snapEdge(p, tol) {
  let best = null, bd = tol;
  near(p, tol, (a, b) => { const r = proj(p, a, b); if (r.d < bd) { bd = r.d; best = { q: r.q, a, b }; } });
  return best;
}
// With the angle locked: where the ray from `from` along u meets the outline near length L.
export function snapRay(from, u, L, tol) {
  const cand = { x: from.x + u.x * L, y: from.y + u.y * L };
  let best = null, bd = tol * 3;
  near(cand, tol, (a, b) => { if (proj(cand, a, b).d >= tol) return; const h = rayHit(from, u, a, b); if (h && h.L > 1e-6 && Math.abs(h.L - L) < bd) { bd = Math.abs(h.L - L); best = h.p; } });
  return best;
}

