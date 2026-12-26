// Streaming reader for big STEP files (ISO 10303-21: AP203, AP214, AP242). One pass over the file
// reads the assembly tree, units, placements and an approximate size for every part, without building
// any geometry (a file of several GB takes about 20 s and 1.5 GB of memory). extract() then writes one small
// STEP file per chosen part, which OpenCascade can mesh on its own (mesher.js).
// Runs in the STEP utility process (host.js), never in the main process or the page.
import fs from 'node:fs';
import path from 'node:path';
import { cleanName, normName } from './names.js';

const CHUNK = 32 << 20;
// What a file may ask for at most. A whole vehicle with every bolt stays far below all of it, but a damaged file, or one made to do harm, can
// ask in a few lines for more than any computer has.
const MOST = { parts: 500000, line: 2 ** 30, name: 200, groups: 2000, work: 3e8 };
const yieldNow = () => new Promise(r => setImmediate(r));

// Entities whose text is kept (assembly structure, names, units). Everything else is reduced to
// its type code and the ids it refers to, or to its numbers for points and directions.
const KEEP = new Set(['PRODUCT', 'PRODUCT_DEFINITION', 'PRODUCT_DEFINITION_FORMATION', 'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE',
  'PRODUCT_DEFINITION_SHAPE', 'SHAPE_DEFINITION_REPRESENTATION', 'NEXT_ASSEMBLY_USAGE_OCCURRENCE', 'CONTEXT_DEPENDENT_SHAPE_REPRESENTATION',
  'SHAPE_REPRESENTATION_RELATIONSHIP', 'ITEM_DEFINED_TRANSFORMATION', 'LENGTH_MEASURE_WITH_UNIT']);
// Styling entities: their references are not needed and not followed.
const NOREFS = new Set(['PRESENTATION_STYLE_ASSIGNMENT', 'STYLED_ITEM', 'OVER_RIDING_STYLED_ITEM', 'SURFACE_STYLE_USAGE', 'SURFACE_SIDE_STYLE',
  'SURFACE_STYLE_FILL_AREA', 'FILL_AREA_STYLE', 'FILL_AREA_STYLE_COLOUR', 'COLOUR_RGB', 'DRAUGHTING_PRE_DEFINED_COLOUR', 'CURVE_STYLE',
  'MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION', 'PRESENTATION_LAYER_ASSIGNMENT', 'SURFACE_STYLE_RENDERING_WITH_PROPERTIES']);
const isRep = n => n.endsWith('SHAPE_REPRESENTATION') && !n.startsWith('CONTEXT');
const keepComplex = n => n.includes('UNIT') || n.includes('CONTEXT') || n.includes('REPRESENTATION_RELATIONSHIP');
const SI = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 100, DECA: 10, DECI: .1, CENTI: .01, MILLI: .001, MICRO: 1e-6, NANO: 1e-9 };

// ---- small helpers over kept record text: "NAME(a,b,(c,d),'x')" ----
function args(s) {
  const out = []; if (!s) return out;
  const i = s.indexOf('('); let d = 0, st = i + 1, q = false;
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (q) { if (c === "'") q = false; continue; }
    if (c === "'") q = true;
    else if (c === '(') d++;
    else if (c === ')') { if (d === 0) { out.push(s.slice(st, j).trim()); break; } d--; }
    else if (c === ',' && d === 0) { out.push(s.slice(st, j).trim()); st = j + 1; }
  }
  return out;
}
const ref = a => (a && a[0] === '#' ? +a.slice(1) : 0);
// STEP strings are ISO 8859-1 with \X2\hhhh\X0\ escapes for other characters.
const str = a => (a && a[0] === "'" ? a.slice(1, -1).replace(/''/g, "'")
  .replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_, h) => (h.match(/.{4}/g) || []).map(x => String.fromCharCode(parseInt(x, 16))).join(''))
  .replace(/\\X\\([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : '');
const sub = (s, name) => { const m = new RegExp('(^|[^A-Z_])' + name + '\\s*\\(').exec(s || ''); return m ? s.slice(m.index + m[1].length) : null; };

// ---- 3D math: a placement is 12 numbers [x axis, y axis, z axis, origin], in inches ----
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const IDM = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
export function mul(A, B) {   // A after B
  const o = new Array(12);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = A[r] * B[c * 3] + A[3 + r] * B[c * 3 + 1] + A[6 + r] * B[c * 3 + 2];
  for (let r = 0; r < 3; r++) o[9 + r] = A[r] * B[9] + A[3 + r] * B[10] + A[6 + r] * B[11] + A[9 + r];
  return o;
}
function inv(A) {   // inverse of a rigid placement
  const o = [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8], 0, 0, 0];
  for (let r = 0; r < 3; r++) o[9 + r] = -(o[r] * A[9] + o[3 + r] * A[10] + o[6 + r] * A[11]);
  return o;
}
export function xfBox(M, b) {   // box around a transformed box
  const o = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 8; k++) {
    const p = [k & 1 ? b[3] : b[0], k & 2 ? b[4] : b[1], k & 4 ? b[5] : b[2]];
    for (let r = 0; r < 3; r++) { const v = M[r] * p[0] + M[3 + r] * p[1] + M[6 + r] * p[2] + M[9 + r]; if (v < o[r]) o[r] = v; if (v > o[3 + r]) o[3 + r] = v; }
  }
  return o;
}
const uni = (a, b) => (!a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3]), Math.max(a[4], b[4]), Math.max(a[5], b[5])]);
export const boxSize = b => Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
// Real numbers, and no farther away than a plan can have them.
const sound = b => b.every(v => Math.abs(v) < 1e9);

export async function readStep(file, progress = () => {}) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  // Every STEP file says at its start that it is one. Without that there is no need to read several GB of something else.
  const first = Buffer.alloc(Math.min(size, 65536)); fs.readSync(fd, first, 0, first.length, 0);
  if (!first.includes('ISO-10303-21')) { fs.closeSync(fd); throw new Error('This is not a STEP file.'); }
  // The lines are numbered, some programs leave gaps, and there is a place for every number up to the highest one.
  const maxId = Math.min(2 ** 30, Math.max(2 ** 26, size * 4));

  // ---- growable typed storage, indexed by entity id ----
  let cap = Math.max(1 << 16, Math.ceil(size / 80));
  let typ = new Uint8Array(cap), off = new Int32Array(cap);
  const growIds = id => { let n = cap; while (n <= id) n *= 2; const t = new Uint8Array(n); t.set(typ); typ = t; const o = new Int32Array(n); o.set(off); off = o; cap = n; };
  let refs = new Int32Array(1 << 22), nref = 1;
  const pushRef = v => { if (nref >= refs.length) { const r = new Int32Array(refs.length * 2); r.set(refs); refs = r; } refs[nref++] = v; };
  let xyz = new Float64Array(3 << 20), nxyz = 0;   // point and direction coordinates, radii
  const pushNum = v => { if (nxyz >= xyz.length) { const r = new Float64Array(xyz.length * 2); r.set(xyz); xyz = r; } xyz[nxyz++] = v; };

  // ---- entity type codes ----
  // Up to 250 entity types get their own code; any others share code 255.
  const codes = new Map(), names = new Array(256).fill('OTHER'); let nextCode = 1;
  const code = n => { let c = codes.get(n); if (c === undefined) { c = nextCode < 251 ? nextCode++ : 255; if (c < 255) names[c] = n; codes.set(n, c); } return c; };
  const K = {};
  for (const n of ['CARTESIAN_POINT', 'DIRECTION', 'VERTEX_POINT', 'EDGE_CURVE', 'CIRCLE', 'ELLIPSE', 'AXIS2_PLACEMENT_3D', 'POLYLINE', 'POLY_LOOP',
    'SURFACE_CURVE', 'SEAM_CURVE', 'TRIMMED_CURVE', 'ADVANCED_FACE', 'FACE_SURFACE', 'CLOSED_SHELL', 'OPEN_SHELL', 'FACE_OUTER_BOUND', 'FACE_BOUND']) K[n] = code(n);
  const noRef = new Uint8Array(256);
  const txt = new Map(), header = [];
  let records = 0;

  // ---- record parser ----
  let P = 0;   // read cursor shared by the number parser
  function num(b, e) {
    while (P < e && (b[P] <= 32 || b[P] === 44 || b[P] === 40)) P++;
    let neg = false; if (b[P] === 45) { neg = true; P++; } else if (b[P] === 43) P++;
    let m = 0, ex = 0, c;
    while (P < e && (c = b[P]) >= 48 && c <= 57) { m = m * 10 + (c - 48); P++; }
    if (b[P] === 46) { P++; while (P < e && (c = b[P]) >= 48 && c <= 57) { m = m * 10 + (c - 48); ex--; P++; } }
    if (b[P] === 69 || b[P] === 101) { P++; let en = false; if (b[P] === 45) { en = true; P++; } else if (b[P] === 43) P++; let x = 0; while (P < e && (c = b[P]) >= 48 && c <= 57) { x = x * 10 + (c - 48); P++; } ex += en ? -x : x; }
    const v = ex === 0 ? m : ex > 0 ? m * 10 ** ex : m / 10 ** -ex;
    return neg ? -v : v;
  }
  function complexName(b, i, e) {
    let d = 0, j = i; const ns = [];
    while (j < e) {
      const c = b[j];
      if (c === 39) { j++; while (j < e && b[j] !== 39) j++; }
      else if (c === 40) d++; else if (c === 41) d--;
      else if (d === 1 && c >= 65 && c <= 90) { let k = j; while (k < e && ((b[k] >= 65 && b[k] <= 90) || b[k] === 95 || (b[k] >= 48 && b[k] <= 57))) k++; ns.push(b.latin1Slice(j, k)); j = k; continue; }
      j++;
    }
    return '(' + ns.sort().join(' ') + ')';
  }
  let inData = false, ended = false;
  function rec(b, s, e) {
    while (s < e && b[s] <= 32) s++;
    if (!inData) {
      const t = b.latin1Slice(s, Math.min(e, s + 4096));
      if (t.startsWith('DATA')) inData = true; else if (header.length < 20) header.push(t);
      return;
    }
    if (b[s] !== 35) { if (b.latin1Slice(s, Math.min(e, s + 16)) === 'END-ISO-10303-21') ended = true; return; }
    let i = s + 1, id = 0; while (b[i] >= 48 && b[i] <= 57) { id = id * 10 + b[i] - 48; i++; }
    if (id > maxId) throw new Error('This file is damaged: one of its lines has a number that is far too high.');
    if (!id) return;
    while (i < e && b[i] !== 61) i++; i++; while (i < e && b[i] <= 32) i++;
    if (id >= cap) growIds(id);
    records++;
    let name, k = i, complex = false;
    if (b[i] === 40) { complex = true; name = complexName(b, i, e); }
    else { while (k < e && b[k] !== 40 && b[k] > 32) k++; name = b.latin1Slice(i, k); }
    const c = code(name); typ[id] = c;
    if (c === K.CARTESIAN_POINT || c === K.DIRECTION) {   // ('name',(x,y[,z]))
      P = k; while (P < e && b[P] !== 39) P++; P++; while (P < e && b[P] !== 39) P++; P++;
      while (P < e && b[P] !== 40) P++; P++;
      off[id] = nxyz; const x = num(b, e), y = num(b, e); while (P < e && b[P] <= 32) P++; const z = b[P] === 44 ? num(b, e) : 0;
      pushNum(x); pushNum(y); pushNum(z); return;
    }
    off[id] = nref; const at = nref; pushRef(0);
    if (c === K.AXIS2_PLACEMENT_3D) {   // ('',#location,#axis|$,#ref_direction|$)
      let j = k + 1, d = 0, arg = 0; const out = [0, 0, 0, 0];
      while (j < e) {
        const ch = b[j];
        if (ch === 39) { j++; while (j < e && b[j] !== 39) j++; }
        else if (ch === 44 && d === 0) arg++; else if (ch === 40) d++; else if (ch === 41) d--;
        else if (ch === 35 && arg >= 1 && arg <= 3) { let v = 0; j++; while (b[j] >= 48 && b[j] <= 57) { v = v * 10 + b[j] - 48; j++; } out[arg] = v > maxId ? 0 : v; continue; }
        j++;
      }
      pushRef(out[1]); pushRef(out[2]); pushRef(out[3]); refs[at] = 3; return;
    }
    if (!noRef[c] && !NOREFS.has(name)) {
      let j = k, n = 0;
      while (j < e) {
        const ch = b[j];
        if (ch === 39) { j++; while (j < e && b[j] !== 39) j++; j++; continue; }
        if (ch === 35) { let v = 0; j++; while (b[j] >= 48 && b[j] <= 57) { v = v * 10 + b[j] - 48; j++; } pushRef(v > maxId ? 0 : v); n++; continue; }
        j++;
      }
      refs[at] = n;
    } else if (c !== 255) noRef[c] = 1;
    if (c === K.CIRCLE || c === K.ELLIPSE) {   // (name, #placement, radius [, radius2]); radius index follows the refs
      P = k; while (P < e) { const ch = b[P]; if (ch === 39) { P++; while (P < e && b[P] !== 39) P++; } else if (ch === 35) break; P++; }
      while (P < e && b[P] !== 44) P++;
      pushRef(nxyz); pushNum(num(b, e)); if (c === K.ELLIPSE) { P++; pushNum(num(b, e)); }
    }
    if (complex ? keepComplex(name) : (KEEP.has(name) || isRep(name) || name.endsWith('UNIT'))) txt.set(id, b.latin1Slice(i, e));
  }

  // ---- stream the file ----
  try {
    let buf = Buffer.allocUnsafe(CHUNK + (8 << 20)), carry = 0, pos = 0, lastP = 0, inStr = false;
    for (;;) {
      if (carry > MOST.line) throw new Error('This file is damaged: one of its lines doesn\'t end.');
      if (carry + CHUNK > buf.length) { const nb = Buffer.allocUnsafe(carry + CHUNK); buf.copy(nb, 0, 0, carry); buf = nb; }
      const n = fs.readSync(fd, buf, carry, CHUNK, pos); if (n <= 0) break; pos += n;
      const end = carry + n; let s = 0;
      for (let i = carry; i < end; i++) { const c = buf[i]; if (c === 39) inStr = !inStr; else if (c === 59 && !inStr) { rec(buf, s, i); s = i + 1; } }
      carry = end - s; buf.copy(buf, 0, s, end);
      if (pos - lastP > size / 100 || pos >= size) { lastP = pos; progress({ phase: 'read', done: pos, total: size }); await yieldNow(); }
    }
  } finally { fs.closeSync(fd); }
  if (!inData || !records) throw new Error('This is not a STEP file (no DATA section).');

  // ---- lookups over the stored data ----
  const R = id => { const o = off[id], n = refs[o]; return refs.subarray(o + 1, o + 1 + n); };
  const T = id => names[typ[id]] || '';   // (a file can refer to lines that it doesn't have)
  const byType = new Map();
  for (const id of txt.keys()) { const n = T(id); let a = byType.get(n); if (!a) byType.set(n, a = []); a.push(id); }
  const list = n => byType.get(n) || [];

  // Units: inches per model unit for a representation context.
  const unitCache = new Map();
  function unitInches(u, deep = 0) {
    const s = txt.get(u) || ''; if (!s.includes('LENGTH_UNIT') || deep > 4) return 0;
    const si = sub(s, 'SI_UNIT'); if (si) { const a = args(si); return (SI[(a[0] || '').replace(/\./g, '')] || 1) / 0.0254; }
    const cb = sub(s, 'CONVERSION_BASED_UNIT');
    if (cb) { const a = args(cb); const m = txt.get(ref(a[1])) || ''; const mv = /\(\s*([-+0-9.E]+)\s*\)/i.exec(m); const base = unitInches(ref(args(m)[1]), deep + 1); return mv && base ? parseFloat(mv[1]) * base : 0; }
    return 0;
  }
  function lengthFactor(ctx) {
    if (unitCache.has(ctx)) return unitCache.get(ctx);
    let f = 1 / 25.4; const g = sub(txt.get(ctx), 'GLOBAL_UNIT_ASSIGNED_CONTEXT');
    if (g) for (const m of g.slice(0, g.indexOf(')')).match(/#\d+/g) || []) { const v = unitInches(+m.slice(1)); if (v > 0 && v < 1e9) { f = v; break; } }
    unitCache.set(ctx, f); return f;
  }
  const repCtx = rep => { const r = R(rep); return r[r.length - 1]; };
  function placement(id, f) {
    const r = R(id); const p = off[r[0]];
    const loc = [xyz[p] * f, xyz[p + 1] * f, xyz[p + 2] * f];
    let z = [0, 0, 1], x = [1, 0, 0];
    if (r[1]) { const q = off[r[1]]; z = unit([xyz[q], xyz[q + 1], xyz[q + 2]]); }
    if (r[2]) { const q = off[r[2]]; x = [xyz[q], xyz[q + 1], xyz[q + 2]]; } else if (Math.abs(z[0]) > 0.9) x = [0, 1, 0];
    const d = dot(x, z); x = unit([x[0] - d * z[0], x[1] - d * z[1], x[2] - d * z[2]]);
    return [...x, ...cross(z, x), ...z, ...loc];
  }

  // ---- approximate bounds of a representation (or one entity): vertices, polylines, closed conics ----
  const stamp = new Int32Array(cap); let stampN = 0;
  let stack = new Int32Array(1 << 16);
  function repBounds(rep, start) {
    stampN++; let sp = 0; const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const add = (x, y, z) => { if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (z < bb[2]) bb[2] = z; if (x > bb[3]) bb[3] = x; if (y > bb[4]) bb[4] = y; if (z > bb[5]) bb[5] = z; };
    const addPt = p => { const o = off[p]; add(xyz[o], xyz[o + 1], xyz[o + 2]); };
    const push = v => { if (sp >= stack.length) { const s2 = new Int32Array(stack.length * 2); s2.set(stack); stack = s2; } stack[sp++] = v; };
    if (start) push(start); else { const r0 = R(rep); for (let i = 0; i < r0.length - 1; i++) push(r0[i]); }   // the last ref is the context
    let nf = 0;
    while (sp > 0) {
      const id = stack[--sp]; if (!id || stamp[id] === stampN) continue; stamp[id] = stampN;
      const c = typ[id]; if (!c) continue;
      if (c === K.VERTEX_POINT) { addPt(R(id)[0]); continue; }
      if (c === K.CARTESIAN_POINT || c === K.DIRECTION || c === K.AXIS2_PLACEMENT_3D) continue;
      if (c === K.POLYLINE || c === K.POLY_LOOP) { for (const p of R(id)) addPt(p); continue; }
      if (c === K.EDGE_CURVE) { const r = R(id); push(r[0]); push(r[1]); if (r[0] === r[1]) closedCurve(r[2], add, addPt); continue; }
      const n = names[c];
      if ((n.includes('SURFACE') && !n.includes('MODEL')) || n === 'LINE' || n === 'CIRCLE' || n === 'ELLIPSE' || n.startsWith('B_SPLINE') || n.startsWith('(BOUNDED')) continue;
      if (c === K.ADVANCED_FACE || c === K.FACE_SURFACE) nf++;
      const r = R(id); for (let i = 0; i < r.length; i++) push(r[i]);
    }
    return { bb: bb[0] <= bb[3] ? bb : null, nf };
  }
  function closedCurve(cv, add, addPt) {
    let c = typ[cv], guard = 0;
    while ((c === K.SURFACE_CURVE || c === K.SEAM_CURVE || c === K.TRIMMED_CURVE) && guard++ < 4) { cv = R(cv)[0]; c = typ[cv]; }
    if (c === K.CIRCLE || c === K.ELLIPSE) {
      const M = placement(R(cv)[0], 1), vi = refs[off[cv] + 1 + refs[off[cv]]];
      const r1 = xyz[vi], r2 = c === K.ELLIPSE ? xyz[vi + 1] : r1;
      const ex = [0, 1, 2].map(a => Math.hypot(M[a] * r1, M[3 + a] * r2));
      add(M[9] - ex[0], M[10] - ex[1], M[11] - ex[2]); add(M[9] + ex[0], M[10] + ex[1], M[11] + ex[2]);
    } else if (names[c] && names[c].includes('B_SPLINE_CURVE')) { for (const p of R(cv)) if (typ[p] === K.CARTESIAN_POINT) addPt(p); }
  }

  // ---- assembly structure ----
  const pdName = new Map(), pdOfPdf = new Map();
  for (const n of ['PRODUCT_DEFINITION_FORMATION', 'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE']) for (const id of list(n)) pdOfPdf.set(id, ref(args(txt.get(id))[2]));
  for (const id of list('PRODUCT_DEFINITION')) {
    const a = args(txt.get(id)), pa = args(txt.get(pdOfPdf.get(ref(a[2]))) || '');
    pdName.set(id, (str(pa[1]) || str(pa[0]) || `Part #${id}`).slice(0, MOST.name));
  }
  const pdsDef = new Map(); for (const id of list('PRODUCT_DEFINITION_SHAPE')) pdsDef.set(id, ref(args(txt.get(id))[2]));
  const repOf = new Map();   // product definition -> its shape representation
  for (const id of list('SHAPE_DEFINITION_REPRESENTATION')) { const a = args(txt.get(id)), d = pdsDef.get(ref(a[0])); if (d && pdName.has(d)) repOf.set(d, ref(a[1])); }
  const srr = new Map(), srrIds = new Map();   // representation links (SR <-> BREP rep) and the relationship ids
  const link = (m, a, b) => { let l = m.get(a); if (!l) m.set(a, l = []); l.push(b); };
  for (const id of list('SHAPE_REPRESENTATION_RELATIONSHIP')) {
    const a = args(txt.get(id)), r1 = ref(a[2]), r2 = ref(a[3]);
    link(srr, r1, r2); link(srr, r2, r1); link(srrIds, r1, id); link(srrIds, r2, id);
  }
  const nauoPds = new Map(); for (const [pds, d] of pdsDef) nauoPds.set(d, pds);
  const cdsrOf = new Map(); for (const id of list('CONTEXT_DEPENDENT_SHAPE_REPRESENTATION')) { const a = args(txt.get(id)); cdsrOf.set(ref(a[1]), ref(a[0])); }
  const asmReps = new Set(repOf.values());
  const children = new Map(), isChild = new Set();
  for (const id of list('NEXT_ASSEMBLY_USAGE_OCCURRENCE')) {
    const a = args(txt.get(id)), parent = ref(a[3]), child = ref(a[4]);
    if (!pdName.has(parent) || !pdName.has(child)) continue;
    let M = IDM; const rr = cdsrOf.get(nauoPds.get(id));
    if (rr) {
      const s = txt.get(rr), rra = args(sub(s, 'REPRESENTATION_RELATIONSHIP')), rep1 = ref(rra[2]), rep2 = ref(rra[3]);
      const ia = args(txt.get(ref(args(sub(s, 'REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION'))[0])) || '');
      const i1 = ref(ia[2]), i2 = ref(ia[3]);
      if (i1 && i2 && typ[i1] === K.AXIS2_PLACEMENT_3D && typ[i2] === K.AXIS2_PLACEMENT_3D) {
        const A = placement(i1, lengthFactor(repCtx(rep1))), B = placement(i2, lengthFactor(repCtx(rep2)));
        const childIs1 = repOf.get(child) === rep1 || repOf.get(parent) === rep2;
        M = childIs1 ? mul(B, inv(A)) : mul(A, inv(B));
      }
    }
    link(children, parent, { child, M });
    isChild.add(child);
  }

  // Part-local bounds (inches) for a product definition: its representation plus linked geometry.
  const repCache = new Map(), unitsUsed = new Set();
  function partReps(pd) {
    const sr = repOf.get(pd); if (!sr) return [];
    const seen = new Set([sr]), q = [sr], out = [sr];
    while (q.length) { const r = q.pop(); for (const o of srr.get(r) || []) if (!seen.has(o) && !asmReps.has(o) && !T(o).includes('WIREFRAME')) { seen.add(o); q.push(o); out.push(o); } }
    return out;
  }
  const lbCache = new Map();
  function localBounds(pd) {
    if (lbCache.has(pd)) return lbCache.get(pd);
    let bb = null, nf = 0;
    for (const r of partReps(pd)) {
      if (T(r).includes('WIREFRAME') || !isRep(T(r))) continue;
      let res = repCache.get(r);
      if (!res) { res = repBounds(r); const f = lengthFactor(repCtx(r)); if (res.bb) { res.bb = res.bb.map(v => v * f); unitsUsed.add(f); } repCache.set(r, res); }
      bb = uni(bb, res.bb); nf += res.nf;
    }
    const lb = bb && sound(bb) ? { bb, nf } : null;
    lbCache.set(pd, lb); return lb;
  }

  // ---- the tree of occurrences ----
  const roots = [...new Set([...repOf.keys(), ...children.keys()])].filter(v => !isChild.has(v));
  // An assembly that holds itself is left out where it comes again, or this would never end. And when each level holds the next one twice,
  // a few lines make billions of parts.
  const nodes = [], mats = [], above = new Set();
  function walk(pd, M, parent, depth) {
    if (depth > 64 || above.has(pd)) return;
    if (nodes.length >= MOST.parts) throw new Error(`This file puts more than ${MOST.parts.toLocaleString()} parts together, which is too many for this app.`);
    const i = nodes.length, lb = localBounds(pd), b = lb && xfBox(M, lb.bb), h = b && sound(b);
    nodes.push({ n: pdName.get(pd), p: parent, pd, h: h ? 1 : 0, b: h ? b.map(v => Math.round(v * 1000) / 1000) : 0, f: h ? lb.nf : 0, k: 0, g: -1, dup: -1 });
    mats.push(M);
    if (parent >= 0) nodes[parent].k++;
    above.add(pd); for (const ch of children.get(pd) || []) walk(ch.child, mul(M, ch.M), i, depth + 1); above.delete(pd);
  }
  for (const r of roots) walk(r, IDM, -1, 0);
  if (!nodes.length) throw new Error('No parts were found in this STEP file.');

  // Groups: below the top of the tree (skipping single-child levels), each sub-assembly is a group.
  const kids = nodes.map(() => []); nodes.forEach((n, i) => { if (n.p >= 0) kids[n.p].push(i); });
  const groups = [];
  const labelOf = i => { let j = i; while (kids[j].length === 1 && !nodes[j].h) j = kids[j][0]; return cleanName(nodes[kids[j].length ? j : i].n); };
  const assign = (i, g) => { const st = [i]; while (st.length) { const j = st.pop(); nodes[j].g = g; st.push(...kids[j]); } };
  let top = nodes.map((n, i) => i).filter(i => nodes[i].p < 0), self = -1;
  if (top.length === 1) {
    let j = top[0]; while (kids[j].length === 1 && !nodes[j].h) j = kids[j][0];
    if (kids[j].length && kids[j].length <= MOST.groups) { top = kids[j]; if (nodes[j].h) self = j; } else top = [j];   // (nobody ticks thousands of groups one by one)
  }
  if (top.length > MOST.groups) throw new Error(`This file has ${top.length.toLocaleString()} separate assemblies, which is too many for this app.`);
  for (const i of top) { const g = groups.length; groups.push({ name: labelOf(i), full: nodes[i].n, root: i }); assign(i, g); }
  if (self >= 0) { nodes[self].g = groups.length; groups.push({ name: cleanName(nodes[self].n), full: nodes[self].n, root: self }); }
  for (const n of nodes) if (n.g < 0) n.g = 0;

  // Duplicates in this file: the same part (or a part of the same name) in the same place.
  const cells = new Map(); let dupCount = 0, left = MOST.work;   // (only made-up files have so many different parts in one place that it matters)
  nodes.forEach((n, i) => {
    if (!n.h) return;
    const key = [0, 1, 2].map(a => Math.round((n.b[a] + n.b[a + 3]) * 5)).join(',');   // centre to 0.1"
    const nn = normName(n.n), list2 = left > 0 ? cells.get(key) : null; if (list2) left -= list2.length;
    const twin = list2 && list2.find(j => { const o = nodes[j]; return (o.pd === n.pd || o.nn === nn) && o.b.every((v, a) => Math.abs(v - n.b[a]) <= 0.01); });
    n.nn = nn; if (twin !== undefined && twin !== null) { n.dup = twin; dupCount++; } else if (list2) list2.push(i); else cells.set(key, [i]);
  });

  for (const n of nodes) delete n.nn;

  // ---- header details ----
  const hdr = header.join(';');
  const fileName = args(sub(hdr, 'FILE_NAME') || '');
  const schema = (/FILE_SCHEMA\s*\(\s*\(\s*'([^']*)'/.exec(hdr) || [])[1] || '';
  const unitName = f => Math.abs(f - 1 / 25.4) < 1e-9 ? 'mm' : Math.abs(f - 1) < 1e-9 ? 'inches' : Math.abs(f - 1000 / 25.4) < 1e-6 ? 'metres' : Math.abs(f - 10 / 25.4) < 1e-9 ? 'cm' : Math.abs(f - 12) < 1e-9 ? 'feet' : `${(f * 25.4).toPrecision(4)} mm units`;

  function tree() {
    return {
      name: path.basename(file), size, records, schema,
      system: str(fileName[5]) || str(fileName[4]) || '',
      units: [...unitsUsed].sort((a, b) => b - a).slice(0, 5).map(unitName),
      products: pdName.size, nodes, groups, dupCount, cut: !ended,   // cut: it stops before its end, a copy that wasn't finished for example
    };
  }

  // ---- write one small STEP file per part ----
  // A part file holds the part's representations and everything they refer to, plus a minimal
  // product structure naming the part P<id>. Faces and holes smaller than `defeature` inches are
  // left out, so large detailed parts stay within what OpenCascade can mesh. Parts that would still
  // be too large come back as { tooBig: true } and are shown as boxes.
  const avgRec = size / Math.max(1, records);
  function plan(pd, dft, maxBytes) {
    const reps = partReps(pd).filter(r => !T(r).includes('WIREFRAME'));
    for (let t = dft; ; t = t ? t * 2 : 0.5) {
      const keptRefs = new Map(), listReplace = new Map();
      if (t) for (const rep of reps) {
        const lim = t / lengthFactor(repCtx(rep));
        const ext = id => { const r = repBounds(0, id).bb; return r ? Math.max(r[3] - r[0], r[4] - r[1], r[5] - r[2]) : 0; };
        const r0 = R(rep), q = [...r0.subarray(0, r0.length - 1)], seen = new Set();
        while (q.length) {
          const id = q.pop(); if (seen.has(id) || !typ[id]) continue; seen.add(id); const c = typ[id], n = names[c];
          if (c === K.CLOSED_SHELL || c === K.OPEN_SHELL) {
            const faces = R(id), kept = [];
            for (const f of faces) {
              if (ext(f) < lim) continue;
              kept.push(f);
              // Small holes come out of a face only when they are surely holes: on a flat face, or when the
              // file marks the outer edge. On a pipe or tube (cylinder, torus) both end circles are edges, not holes.
              const fr = R(f), bounds = [...fr.subarray(0, fr.length - 1)];
              if (bounds.length < 2 || !(names[typ[fr[fr.length - 1]]] === 'PLANE' || bounds.some(x => typ[x] === K.FACE_OUTER_BOUND))) continue;
              const ex = bounds.map(b => (typ[b] === K.FACE_OUTER_BOUND ? Infinity : ext(b))), big = ex.indexOf(Math.max(...ex));
              const kb = bounds.filter((b, i) => i === big || ex[i] >= lim);
              if (kb.length < bounds.length) { keptRefs.set(f, [...kb, fr[fr.length - 1]]); listReplace.set(f, kb); }
            }
            if (kept.length && kept.length < faces.length) { keptRefs.set(id, kept); listReplace.set(id, kept); }
          } else if (n === 'MANIFOLD_SOLID_BREP' || n === 'BREP_WITH_VOIDS' || n === 'SHELL_BASED_SURFACE_MODEL' || n === 'ORIENTED_CLOSED_SHELL' || n === 'MAPPED_ITEM' || n === 'REPRESENTATION_MAP' || isRep(n)) {
            for (const r of R(id)) q.push(r);
          }
        }
      }
      // count what the file would hold
      stampN++; const q = [...reps]; let count = 0;
      for (const r of reps) for (const s of srrIds.get(r) || []) q.push(s);
      while (q.length) {
        const id = q.pop(); if (!typ[id] || stamp[id] === stampN) continue; stamp[id] = stampN; count++;
        const c = typ[id]; if (c === K.CARTESIAN_POINT || c === K.DIRECTION) continue;
        for (const r of (keptRefs.get(id) || R(id))) if (r && stamp[r] !== stampN) q.push(r);
      }
      const bytes = count * avgRec;
      if (bytes <= maxBytes || t >= 8) return { pd, reps, keptRefs, listReplace, bytes, defeature: t, tooBig: bytes > maxBytes };
    }
  }

  async function extract(pds, dir, { defeature = 0.5, maxBytes = 48 << 20 } = {}, onProgress = () => {}) {
    fs.mkdirSync(dir, { recursive: true });
    const plans = [];
    for (let i = 0; i < pds.length; i++) {
      plans.push(plan(pds[i], defeature, maxBytes));
      if (i % 20 === 19) { onProgress({ phase: 'prepare', done: i + 1, total: pds.length }); await yieldNow(); }
    }
    const todo = plans.filter(p => !p.tooBig), out = new Map();
    for (const p of plans) out.set(p.pd, { pd: p.pd, tooBig: p.tooBig, defeature: p.defeature });
    // Write in batches, so the number of open files stays reasonable.
    for (let b0 = 0; b0 < todo.length; b0 += 1500) {
      const batch = todo.slice(b0, b0 + 1500);
      await writeBatch(batch, dir, done => onProgress({ phase: 'write', done: b0 / todo.length * size + done * batch.length / todo.length, total: size }));
      for (const p of batch) out.get(p.pd).file = path.join(dir, `P${p.pd}.stp`);
    }
    return pds.map(pd => out.get(pd));
  }

  async function writeBatch(batch, dir, onBytes) {
    const owner = new Int32Array(cap), seen = new Int32Array(cap), shared = new Map();
    const keptRefs = new Map(), listReplace = new Map();
    batch.forEach((p, k0) => {
      const k = k0 + 1;
      for (const [a, b] of p.keptRefs) keptRefs.set(a, b);
      for (const [a, b] of p.listReplace) listReplace.set(a, b);
      const q = [...p.reps]; for (const r of p.reps) for (const s of srrIds.get(r) || []) if (p.reps.includes(otherRep(s, r))) q.push(s);
      while (q.length) {
        const id = q.pop(); if (!typ[id] || seen[id] === k) continue; seen[id] = k;
        if (owner[id] === 0) owner[id] = k; else { let s = shared.get(id); if (!s) { shared.set(id, s = [owner[id]]); owner[id] = -1; } s.push(k); }
        const c = typ[id]; if (c === K.CARTESIAN_POINT || c === K.DIRECTION) continue;
        for (const r of (p.keptRefs.get(id) || R(id))) if (r && seen[r] !== k) q.push(r);
      }
    });
    const fds = new Array(batch.length + 1).fill(0), pend = batch.map(() => []), SEP = Buffer.from(';\n');
    let head = '', hdrDone = false;
    const fdi = fs.openSync(file, 'r');
    let buf = Buffer.allocUnsafe(CHUNK + (8 << 20)), carry = 0, pos = 0, inStr = false;
    const put = (k, a, i, id) => {
      const lr = listReplace.get(id);
      if (lr) {   // NAME('name',(#a,#b,...),...): replace the first list
        const s0 = buf.latin1Slice(a, i), m = /^(#\d+\s*=\s*[A-Z_]+\s*\(\s*'(?:[^']|'')*'\s*,\s*)\(([^)]*)\)/s.exec(s0);
        if (m) { pend[k - 1].push(Buffer.from(m[1] + '(' + lr.map(x => '#' + x).join(',') + ')' + s0.slice(m[0].length), 'latin1'), SEP); return; }
      }
      pend[k - 1].push(buf.subarray(a, i), SEP);   // written out before buf is reused
    };
    try {
      for (;;) {
        if (carry + CHUNK > buf.length) { const nb = Buffer.allocUnsafe(carry + CHUNK); buf.copy(nb, 0, 0, carry); buf = nb; }
        const n = fs.readSync(fdi, buf, carry, CHUNK, pos); if (n <= 0) break; pos += n;
        const end = carry + n; let s = 0;
        for (let i = carry; i < end; i++) {
          const c = buf[i];
          if (c === 39) inStr = !inStr;
          else if (c === 59 && !inStr) {
            let a = s; while (a < i && buf[a] <= 32) a++;
            if (!hdrDone) { const t = buf.latin1Slice(a, i); if (t.startsWith('DATA')) hdrDone = true; else if (!t.startsWith('ENDSEC')) head += t + ';\n'; }
            else if (buf[a] === 35) {
              let j = a + 1, id = 0; while (buf[j] >= 48 && buf[j] <= 57) { id = id * 10 + buf[j] - 48; j++; }
              if (id < cap) { const o = owner[id]; if (o > 0) put(o, a, i, id); else if (o < 0) for (const k of shared.get(id)) put(k, a, i, id); }
            }
            s = i + 1;
          }
        }
        for (let k = 1; k <= batch.length; k++) {
          const p = pend[k - 1]; if (!p.length) continue;
          if (!fds[k]) { fds[k] = fs.openSync(path.join(dir, `P${batch[k - 1].pd}.stp`), 'w'); fs.writeSync(fds[k], head.replace(/FILE_NAME\s*\([^;]*;/, "FILE_NAME('part','',(''),(''),'','','');") + 'ENDSEC;\nDATA;\n'); }
          fs.writeSync(fds[k], Buffer.concat(p)); p.length = 0;
        }
        carry = end - s; buf.copy(buf, 0, s, end);
        onBytes(pos); await yieldNow();
      }
      let nid = cap + 10; const AC = nid++, APD = nid++, PC = nid++, PDC = nid++;
      const ctx = `#${AC}=APPLICATION_CONTEXT('automotive design');\n#${APD}=APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2010,#${AC});\n#${PC}=PRODUCT_CONTEXT('',#${AC},'mechanical');\n#${PDC}=PRODUCT_DEFINITION_CONTEXT('part definition',#${AC},'design');\n`;
      batch.forEach((p, k0) => {
        const fdk = fds[k0 + 1]; if (!fdk) return;
        const [a, f, d, s, r] = [nid, nid + 1, nid + 2, nid + 3, nid + 4];
        fs.writeSync(fdk, ctx + `#${a}=PRODUCT('P${p.pd}','P${p.pd}','',(#${PC}));\n#${f}=PRODUCT_DEFINITION_FORMATION('','',#${a});\n#${d}=PRODUCT_DEFINITION('design','',#${f},#${PDC});\n#${s}=PRODUCT_DEFINITION_SHAPE('','',#${d});\n#${r}=SHAPE_DEFINITION_REPRESENTATION(#${s},#${repOf.get(p.pd)});\nENDSEC;\nEND-ISO-10303-21;\n`);
      });
    } finally {
      fs.closeSync(fdi);
      for (const f of fds) if (f) try { fs.closeSync(f); } catch { /* ignore */ }
    }
  }
  const otherRep = (srrId, r) => { const a = args(txt.get(srrId)); const r1 = ref(a[2]), r2 = ref(a[3]); return r1 === r ? r2 : r1; };

  return {
    tree, extract,
    matrix: i => mats[i],
    localBox: pd => (localBounds(pd) || {}).bb || null,
    name: pd => pdName.get(pd),
  };
}
