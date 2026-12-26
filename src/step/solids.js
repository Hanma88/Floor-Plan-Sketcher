// Boxes against the model's triangles: what is inside a box, how much would have to come off it to clear that, and
// what it would touch first when it moves. And lines of sight: what they meet, and the corners and edges they pass by.
// Plain geometry, nothing about the app.
// A box is [x0, y0, z0, x1, y1, z1] in plan coordinates (z = height), and so its side i is the low side of axis i
// (0 x, 1 y, 2 height) or, for i >= 3, the high side of axis i - 3. items: the model's parts from world() in store.js.

// Bounds of every run of 64 triangles. Triangles of one face follow each other in the mesh, so most runs are small
// and can be skipped at once.
const RUN = 64, runs = new WeakMap();
function runsOf(it) {
  let r = runs.get(it); if (r) return r;
  const P = it.pos, I = it.idx, n = Math.ceil(I.length / 3 / RUN); r = new Float32Array(n * 6);
  for (let k = 0; k < n; k++) {
    const o = k * 6; for (let a = 0; a < 3; a++) { r[o + a] = Infinity; r[o + a + 3] = -Infinity; }
    for (let t = k * RUN * 3, e = Math.min(I.length, t + RUN * 3); t < e; t++) for (let a = 0; a < 3; a++) {
      const v = P[I[t] * 3 + a]; if (v < r[o + a]) r[o + a] = v; if (v > r[o + a + 3]) r[o + a + 3] = v;
    }
  }
  runs.set(it, r); return r;
}
// fn(positions, i0, i1, i2) for every triangle whose bounds touch box B. B may shrink on the way.
function each(items, B, fn) {
  const off = (b, o) => b[o] > B[3] || b[o + 3] < B[0] || b[o + 1] > B[4] || b[o + 4] < B[1] || b[o + 2] > B[5] || b[o + 5] < B[2];
  for (const it of items) {
    if (off(it.bb, 0)) continue;
    const P = it.pos, I = it.idx, R = runsOf(it);
    for (let k = 0, o = 0; o < R.length; k++, o += 6) {
      if (off(R, o)) continue;
      for (let t = k * RUN * 3, e = Math.min(I.length, t + RUN * 3); t < e; t += 3) {
        const i = I[t] * 3, j = I[t + 1] * 3, l = I[t + 2] * 3; let out = false;
        for (let a = 0; a < 3 && !out; a++) out = (P[i + a] > B[a + 3] && P[j + a] > B[a + 3] && P[l + a] > B[a + 3]) || (P[i + a] < B[a] && P[j + a] < B[a] && P[l + a] < B[a]);
        if (!out) fn(P, i, j, l);
      }
    }
  }
}
// The part of a triangle inside B, left in `poly` (x, y, z, x, …). Returns how many corners it has, 0 for none.
let poly = new Float64Array(48), next = new Float64Array(48);
function cut(n, a, v, s) {   // keep the side of the plane "axis a = v" that s points to
  let m = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const di = s * (poly[i * 3 + a] - v), dj = s * (poly[j * 3 + a] - v);
    if ((di >= 0) !== (dj >= 0)) { const t = dj / (dj - di); for (let k = 0; k < 3; k++) next[m * 3 + k] = poly[j * 3 + k] + t * (poly[i * 3 + k] - poly[j * 3 + k]); next[m * 3 + a] = v; m++; }
    if (di >= 0) { for (let k = 0; k < 3; k++) next[m * 3 + k] = poly[i * 3 + k]; m++; }
  }
  [poly, next] = [next, poly]; return m;
}
function clip(P, i, j, l, B) {
  for (let a = 0; a < 3; a++) { poly[a] = P[i + a]; poly[a + 3] = P[j + a]; poly[a + 6] = P[l + a]; }
  let n = 3;
  for (let a = 0; a < 3 && n; a++) {
    if (Math.min(P[i + a], P[j + a], P[l + a]) < B[a]) n = cut(n, a, B[a], 1);
    if (n && Math.max(P[i + a], P[j + a], P[l + a]) > B[a + 3]) n = cut(n, a, B[a + 3], -1);
  }
  return n;
}

// Everything of the model inside B, as flat pieces: pts holds their corners, ends where each piece stops (in corners).
// null when there is nothing.
export function inside(items, B) {
  const pts = [], ends = [];
  each(items, B, (P, i, j, l) => { const n = clip(P, i, j, l, B); if (n < 3) return; for (let k = 0; k < n * 3; k++) pts.push(poly[k]); ends.push(pts.length / 3); });
  return ends.length ? { pts, ends } : null;
}
// How much would have to come off each side of B to get clear of those pieces: as little as possible, and from as few
// sides as possible. The piece that is hardest to clear decides first.
export function trims({ pts, ends }, B) {
  const need = []; let c = 0;
  for (const e of ends) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (; c < e; c++) for (let a = 0; a < 3; a++) { const v = pts[c * 3 + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
    const d = [hi[0] - B[0], hi[1] - B[1], hi[2] - B[2], B[3] - lo[0], B[4] - lo[1], B[5] - lo[2]]; need.push([Math.min(...d), d]);
  }
  need.sort((p, q) => q[0] - p[0]);
  const t = [0, 0, 0, 0, 0, 0];
  for (const [, d] of need) {
    let side = 0; for (let i = 0; i < 6; i++) if (d[i] - t[i] < d[side] - t[side]) side = i;
    if (d[side] > t[side]) t[side] = d[side];
  }
  return t;
}
// The parts that a line from o in direction d goes through, nearest first: { it, t (where, in lengths of d), tri (which
// triangle, as its place in it.idx) }.
// ok(p): does the model count at that point? far: how far the line goes. any: whichever is found first will do, not the nearest of
// each part (is there anything at all?).
export function onLine(items, o, d, ok = () => true, far = Infinity, any = false) {
  const out = [], pad = 1e-3, p = [0, 0, 0];
  const miss = (b, k) => { let from = 0, to = far; for (let a = 0; a < 3; a++) { if (Math.abs(d[a]) < 1e-12) { if (o[a] < b[k + a] - pad || o[a] > b[k + a + 3] + pad) return true; continue; } const u = (b[k + a] - pad - o[a]) / d[a], v = (b[k + a + 3] + pad - o[a]) / d[a]; from = Math.max(from, Math.min(u, v)); to = Math.min(to, Math.max(u, v)); } return from > to; };
  for (const it of items) {
    if (miss(it.bb, 0)) continue;
    const P = it.pos, I = it.idx, R = runsOf(it); let best = far, tri = -1;
    for (let k = 0, r = 0; r < R.length; k++, r += 6) {
      if (miss(R, r)) continue;
      for (let t = k * RUN * 3, e = Math.min(I.length, t + RUN * 3); t < e; t += 3) {
        const i = I[t] * 3, j = I[t + 1] * 3, l = I[t + 2] * 3;
        const ax = P[j] - P[i], ay = P[j + 1] - P[i + 1], az = P[j + 2] - P[i + 2], bx = P[l] - P[i], by = P[l + 1] - P[i + 1], bz = P[l + 2] - P[i + 2];
        const qx = d[1] * bz - d[2] * by, qy = d[2] * bx - d[0] * bz, qz = d[0] * by - d[1] * bx, det = ax * qx + ay * qy + az * qz; if (Math.abs(det) < 1e-12) continue;
        const sx = o[0] - P[i], sy = o[1] - P[i + 1], sz = o[2] - P[i + 2], u = (sx * qx + sy * qy + sz * qz) / det; if (u < 0 || u > 1) continue;
        const cx = sy * az - sz * ay, cy = sz * ax - sx * az, cz = sx * ay - sy * ax, v = (d[0] * cx + d[1] * cy + d[2] * cz) / det; if (v < 0 || u + v > 1) continue;
        const at = (bx * cx + by * cy + bz * cz) / det; if (!(at > 0) || at >= best) continue;
        for (let a = 0; a < 3; a++) p[a] = o[a] + d[a] * at;
        if (ok(p)) { best = at; tri = t; if (any) return [{ it, t: at, tri: t }]; }
      }
    }
    if (tri >= 0) out.push({ it, t: best, tri });
  }
  return out.sort((a, b) => a.t - b.t);
}
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const L = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / L, a[1] / L, a[2] / L]; };
// Which way a triangle of a part faces (tri: as in onLine). It can be either of the two ways.
export function facing(it, tri) {
  const P = it.pos, [i, j, l] = [0, 1, 2].map(k => it.idx[tri + k] * 3), e = [0, 1, 2].map(k => P[j + k] - P[i + k]), f = [0, 1, 2].map(k => P[l + k] - P[i + k]);
  return unit([e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]);
}
// Where a line from o in direction d (one inch long) meets a round bar from a to b with radius R: { t (how far), n (which way it faces
// there) }, or null. Only from outside.
export function onBar(o, d, a, b, R, far = Infinity) {
  const w = minus(b, a), L = Math.hypot(...w), u = unit(w), m = minus(o, a), du = dot(d, u), mu = dot(m, u), q = d.map((v, k) => v - u[k] * du), s = m.map((v, k) => v - u[k] * mu), A = dot(q, q), B = dot(q, s), C = dot(s, s) - R * R; let best = null;
  const hit = (t, n) => { if (t > 0 && t < (best ? best.t : far)) best = { t, n }; };
  if (A > 1e-12 && B * B >= A * C) { const t = (-B - Math.sqrt(B * B - A * C)) / A, z = mu + du * t; if (z >= 0 && z <= L) hit(t, s.map((v, k) => (v + q[k] * t) / R)); }
  if (Math.abs(du) > 1e-9) { const end = du > 0 ? 0 : L, t = (end - mu) / du, r = s.map((v, k) => v + q[k] * t); if (dot(r, r) <= R * R) hit(t, u.map(v => (end ? v : -v))); }
  return best;
}
// The corners and sharp edges of the model that a line of sight passes by, from o in direction d (one inch long): all that are not
// more than k inches aside for every inch away, and not farther than `far`. { edges: [[p, q], …], corners: [p, …] } It can give some
// that are farther aside as well, and those can be wrong: whoever asks has to look how near they are.
// An edge is sharp where two faces meet at more than 35 degrees, or where one ends. Round things are made of flat pieces that meet
// at up to 29 degrees (the mesher's angularDeflection), and those don't count. A corner is where a sharp edge ends, bends as
// much, or meets another one.
const SHARP = Math.cos(35 * Math.PI / 180);
export function sharpNear(items, o, d, k, far = Infinity) {
  const edges = [], corners = [], b = new Float64Array(6);
  const aside = (B, q) => {   // is all of a box too far from the line?
    let mid = 0, half = 0, from = 0, to = far;
    for (let a = 0; a < 3; a++) { mid += ((B[q + a] + B[q + a + 3]) / 2 - o[a]) * d[a]; half += (B[q + a + 3] - B[q + a]) / 2 * Math.abs(d[a]); }
    if (mid + half < 0 || mid - half > far) return true;
    const r = k * Math.min(mid + half, far) + 1e-3;
    for (let a = 0; a < 3; a++) {
      const lo = B[q + a] - r - o[a], hi = B[q + a + 3] + r - o[a]; if (Math.abs(d[a]) < 1e-12) { if (lo > 0 || hi < 0) return true; continue; }
      from = Math.max(from, Math.min(lo / d[a], hi / d[a])); to = Math.min(to, Math.max(lo / d[a], hi / d[a]));
    }
    return from > to;
  };
  for (const it of items) {
    if (aside(it.bb, 0)) continue;
    // Each face has its own copy of a corner that it shares: here they are one, when they are closer than about 1/200".
    const P = it.pos, I = it.idx, R = runsOf(it), at = [], known = new Map(), ids = new Map(), sides = new Map(), ends = new Map(), z = it.bb, step = Math.max(0.005, (z[3] - z[0]) / 2e5, (z[4] - z[1]) / 2e5, (z[5] - z[2]) / 2e5);
    const id = i => {
      let n = known.get(i); if (n !== undefined) return n;
      const key = (Math.round((P[i] - z[0]) / step) * 200003 + Math.round((P[i + 1] - z[1]) / step)) * 200003 + Math.round((P[i + 2] - z[2]) / step); n = ids.get(key);
      if (n === undefined) { ids.set(key, n = at.length); at.push([P[i], P[i + 1], P[i + 2]]); } known.set(i, n); return n;
    };
    for (let r = 0, n = 0; n < R.length; r++, n += 6) {
      if (aside(R, n)) continue;
      for (let t = r * RUN * 3, e = Math.min(I.length, t + RUN * 3); t < e; t += 3) {
        const i = I[t] * 3, j = I[t + 1] * 3, l = I[t + 2] * 3;
        for (let a = 0; a < 3; a++) { b[a] = Math.min(P[i + a], P[j + a], P[l + a]); b[a + 3] = Math.max(P[i + a], P[j + a], P[l + a]); }
        if (aside(b, 0)) continue;
        const v = [id(i), id(j), id(l)]; if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
        for (let c = 0; c < 3; c++) {   // per edge: which way each of its triangles goes on from there
          const x = v[c], y = v[(c + 1) % 3], u = unit(minus(at[y], at[x])), w = minus(at[v[(c + 2) % 3]], at[x]), s = dot(w, u), key = x < y ? x * 1e6 + y : y * 1e6 + x, g = sides.get(key), q = unit([w[0] - u[0] * s, w[1] - u[1] * s, w[2] - u[2] * s]);
          if (g) g.push(q); else sides.set(key, [q]);
        }
      }
    }
    for (const [key, g] of sides) {
      if (g.length === 2 && dot(g[0], g[1]) < -SHARP) continue;
      const x = Math.floor(key / 1e6), y = key % 1e6; edges.push([at[x], at[y]]);
      for (const [p, q] of [[x, y], [y, x]]) { const u = unit(minus(at[q], at[p])), g2 = ends.get(p); if (g2) g2.push(u); else ends.set(p, [u]); }
    }
    for (const [p, g] of ends) if (g.length !== 2 || dot(g[0], g[1]) > -SHARP) corners.push(at[p]);
  }
  return { edges, corners };
}
// The first thing side i of B meets, going outward from position `from` (not further than `to`): { at, p (a point there) }
// or null. Only the other two axes of B matter. facing: skip what runs along the way instead of across it (a wall is no
// ceiling).
export function meets(items, B, i, from, to = i < 3 ? -Infinity : Infinity, facing = false) {
  const a = i % 3, dir = i < 3 ? -1 : 1, L = B.slice(), b = (a + 1) % 3, c = (a + 2) % 3; let best = null;
  L[a] = Math.min(from, to); L[a + 3] = Math.max(from, to);
  each(items, L, (P, x, y, z) => {
    if (facing) {
      const e = [0, 1, 2].map(k => P[y + k] - P[x + k]), f = [0, 1, 2].map(k => P[z + k] - P[x + k]);
      const na = e[b] * f[c] - e[c] * f[b], nb = e[c] * f[a] - e[a] * f[c], nc = e[a] * f[b] - e[b] * f[a];
      if (na * na < nb * nb + nc * nc) return;
    }
    const n = clip(P, x, y, z, L); if (!n) return;
    let v = poly[a]; for (let k = 1; k < n; k++) if (dir * (poly[k * 3 + a] - v) < 0) v = poly[k * 3 + a];
    if (best && dir * (v - best.at) >= 0) return;
    const p = [0, 0, 0]; let m = 0;
    for (let k = 0; k < n; k++) if (Math.abs(poly[k * 3 + a] - v) < 1e-3) { m++; for (let q = 0; q < 3; q++) p[q] += poly[k * 3 + q]; }
    best = { at: v, p: p.map(s => s / m) }; L[a + (dir > 0 ? 3 : 0)] = v;
  });
  return best;
}
