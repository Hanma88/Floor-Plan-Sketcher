// The surfaces that wires and pipes run along and devices sit on: the ceiling over a run in the plan, the roof in Top and what is under
// the floor in Bottom, the far wall that a side view looks at, and whatever the pointer is on in the 3D view.
import { byId, drag, mode, S, tool, view, wiring } from '../state.js';
import { proj, rayHit } from '../geom.js';
import { bounds, wh } from '../model/walls.js';
import { computeWallOff, wallBodyWorld } from '../model/topology.js';
import { across } from '../input/move.js';
import { snap, softAlong } from '../snap.js';
import { ELEV } from '../render/elevation.js';
import { pick3D, ray3D } from '../render/view3d.js';
import { solid } from '../step/fit.js';
import { facing, meets, onLine } from '../step/solids.js';
import { cutHeight, looks, sectionAt, snapCorner, snapEdge, world } from '../step/store.js';
import { uncut } from '../ui/cutaway.js';
import { isLevel, overhead, turn } from '../sides.js';
import { drawnGap, isPipe, widthOf } from '../water/model.js';
import { elbow } from './route.js';

// From the surface to the middle of what lies on it. A pipe or duct takes the room it needs: half of how thick it is. That is about
// the line that is dragged, or else the one that is being drawn.
const pipe = () => (drag && drag.w ? isPipe(drag.w) : tool === 'pipe' && wiring.kind === 'pipe');
export const gap = () => (!pipe() ? 0.5 : drag && drag.w ? widthOf(drag.w) / 2 : drawnGap());
const model = () => (S.underlay ? world() : null), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const shownWalls = () => S.walls.filter(w => !w.invis);

// What it all happens in, as { x, y (the middle), w, d }: the imported model, or the walls. Wires go along its outside.
export function frame() {
  const m = model(); if (m) return { x: (m.bb[0] + m.bb[3]) / 2, y: (m.bb[1] + m.bb[4]) / 2, w: m.bb[3] - m.bb[0], d: m.bb[4] - m.bb[1] };
  const p = S.walls.flatMap(w => [w.a, w.b]); if (!p.length) return null;
  const [x0, x1, y0, y1] = [Math.min(...p.map(q => q.x)), Math.max(...p.map(q => q.x)), Math.min(...p.map(q => q.y)), Math.max(...p.map(q => q.y))];
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, d: y1 - y0 };
}

// ---- the ceiling ----
// Under the lowest thing up there between two spots in the plan. It is looked up from ¾ of the model's height, so shelves
// and wheel wells don't count. Without a model it is the top of the walls.
let seen = { key: '', at: new Map() };
function ceiling(a, b) {
  const m = model(); if (!m) { const W = shownWalls(); return (W.length ? Math.max(...W.map(wh)) : S.settings.wallHeight || 96) - (pipe() ? gap() : 0); }
  if (seen.key !== m.key || seen.at.size > 5000) seen = { key: m.key, at: new Map() };
  const g = gap(), e = Math.max(1, g), k = [a.x, a.y, b.x, b.y, e].map(v => v.toFixed(1)).join(); if (seen.at.has(k)) return seen.at.get(k) - g;
  const top = m.bb[5], from = Math.max(cutHeight(), top * 0.75);
  const r = meets(m.items, [Math.min(a.x, b.x) - e, Math.min(a.y, b.y) - e, 0, Math.max(a.x, b.x) + e, Math.max(a.y, b.y) + e, 0], 5, from, top + 1, true);
  const z = r ? r.at : top; seen.at.set(k, z); return z - g;
}
export const ceilingAt = p => ceiling(p, p);
// Is it on the outside, on top (a solar panel)? Then nothing of the model is over it. Without a model: over the walls.
export function onRoof(p) {
  const m = model(); if (!m) return p.z > ceiling(p, p) + 0.01;
  return p.z >= Math.max(cutHeight(), m.bb[5] * 0.75) && !meets(m.items, [p.x - 1, p.y - 1, 0, p.x + 1, p.y + 1, 0], 5, p.z + 0.4, m.bb[5] + 1);
}
// The same on the outside, for Top and Bottom: over the highest thing up there, or under the lowest one down there. Without a model that is
// the top of the walls and the underside of the floor.
let outer = { key: '', at: new Map() };
function outside(a, b) {
  const m = model(), up = mode === 'top', s = up ? 1 : -1, g = gap(); if (!m) { const W = shownWalls(); return !up ? -g : (W.length ? Math.max(...W.map(wh)) : S.settings.wallHeight || 96) + (pipe() ? g : 0); }
  if (outer.key !== m.key || outer.at.size > 5000) outer = { key: m.key, at: new Map() };
  const e = Math.max(1, g), k = [mode, ...[a.x, a.y, b.x, b.y, e].map(v => v.toFixed(1))].join(); if (outer.at.has(k)) return outer.at.get(k) + s * g;
  const r = meets(m.items, [Math.min(a.x, b.x) - e, Math.min(a.y, b.y) - e, 0, Math.max(a.x, b.x) + e, Math.max(a.y, b.y) + e, 0], up ? 2 : 5, up ? m.bb[5] + 1 : m.bb[2] - 1);
  const z = r ? r.at : 0; outer.at.set(k, z); return z + s * g;   // beside it: the floor
}
// The height of a run from a to b in the plan: on the floor, at the height that was typed, or right under the ceiling. In Top and Bottom it
// runs on the outside, or at the height that was typed.
export function runHeight(a, b = a) {
  if (wiring.run === 'at') return wiring.at;
  const out = isLevel(mode); if (wiring.run === 'floor' && !out) return pipe() ? gap() : 0;
  const way = elbow({ x: a.x, y: a.y, z: 0 }, { x: b.x, y: b.y, z: 0 }, 0, frame()), of = out ? outside : ceiling, most = mode === 'top' ? Math.max : Math.min; let h = of(a, a);
  for (let i = 1; i < way.length; i++) h = most(h, of(way[i - 1], way[i]));
  return h;
}

// ---- in the flat views: where the pointer catches ----
// near: a point whose coordinates also pull, so that a run stays straight. In the plan the faces of walls catch. In Top and Bottom both
// are points of the plan too, and so is what this returns.
export function caught(wp, near) {
  const tol = 10 / view.scale, off = pipe() ? gap() : 0, keep = p => { if (S.settings.snap && near) for (const k of ['x', 'y']) if (Math.abs(p[k] - near[k]) <= Math.min(3, 8 / view.scale)) p[k] = near[k]; return p; };
  if (mode !== 'plan') { const q = snap(overhead() ? turn(wp) : wp, null).p; return keep({ ...(overhead() ? turn(q) : q) }); }
  if (off && S.underlay) { const q = beside(wp, tol, off); if (q) return keep(q); }
  computeWallOff();
  const faces = shownWalls().flatMap(w => { const B = wallBodyWorld(w), t = B.t / 2; return [t, -t].map(s => { const k = s + Math.sign(s) * off, [a, b] = [B.p0, B.p1].map(p => ({ x: p.x + B.n.x * k, y: p.y + B.n.y * k })), r = proj(wp, a, b), on = off ? { d: Math.max(0, r.d - off) } : r; return { a, b, u: B.u, d: on.d, q: r.q }; }); }).filter(f => f.d < tol).sort((f, g) => f.d - g.d);
  if (!faces.length) return keep({ ...snap(wp, null).p });
  const f = faces[0];
  for (const g of faces.slice(1)) {   // the corner between two walls
    const h = Math.abs(f.u.x * g.u.y - f.u.y * g.u.x) > 0.1 && rayHit(f.a, f.u, { x: g.a.x - g.u.x * 1e4, y: g.a.y - g.u.y * 1e4 }, { x: g.b.x + g.u.x * 1e4, y: g.b.y + g.u.y * 1e4 });
    if (h && Math.hypot(h.p.x - wp.x, h.p.y - wp.y) < tol + off) return h.p;
  }
  return keep(softAlong(f.q, f.u) || { ...f.q });
}
// A spot beside the outline of the model, on the inside, as far away as the pipe is thick.
function beside(wp, tol, off) {
  const f = frame(), c = snapCorner(wp, tol * 0.7); if (c) return { x: c.x + off * Math.sign(f.x - c.x), y: c.y + off * Math.sign(f.y - c.y) };
  const e = snapEdge(wp, tol); if (!e) return null;
  const L = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) || 1, n = { x: (e.a.y - e.b.y) / L, y: (e.b.x - e.a.x) / L }, s = n.x * (f.x - e.q.x) + n.y * (f.y - e.q.y) < 0 ? -off : off; return { x: e.q.x + n.x * s, y: e.q.y + n.y * s };
}
// The height for a pipe that is put at the floor or the ceiling in a side view: it lies on that.
export function lying(p) { const g = gap(), c = ceilingAt(p); return p.z > -0.5 && p.z < g ? g : p.z > c && p.z < c + 2 * g + 1 ? c : p.z; }

// ---- in a side view: how far back ----
// The place in the plan that a point (h from left to right, height z) of a side view stands for: on what is behind the
// slice, the inside of the far wall (it has `face` then: the axis that wall faces along). `last` keeps its depth when that
// is about the same (within `keep`), so that a wire doesn't follow every rib. At the floor the wall is looked for just above
// it, or the ribs of the floor itself would be in the way.
export function farSide(h, z, last, keep = 6) {
  const hv = across(), k = hv.x ? 1 : 0, dir = ELEV[mode].dir, s = k ? dir.y : dir.x, m = model(), D = k ? 'y' : 'x', q = !m && bounds();
  const start = m ? sectionAt(mode).at : q ? (k ? q.minY + q.maxY : q.minX + q.maxX) / 2 : 0, p = { x: hv.x ? h * hv.x : start, y: hv.y ? h * hv.y : start, z }, g = gap(), e = Math.max(1, g), u = Math.abs(z) < e + 1 ? e + 1 : z; let at = null;
  if (m) { const r = meets(m.items, [p.x - e, p.y - e, u - e, p.x + e, p.y + e, u + e], s > 0 ? k + 3 : k, start, s > 0 ? m.bb[k + 3] + 1 : m.bb[k] - 1, true); if (r) at = r.at; }
  else {
    computeWallOff();
    for (const w of shownWalls()) {
      const B = wallBodyWorld(w), t = B.t / 2; if (z < Math.min(w.z0 || 0, wh(w)) || z > wh(w)) continue;
      for (const e of [t, -t]) { const [a, b] = [B.p0, B.p1].map(c => ({ x: c.x + B.n.x * e, y: c.y + B.n.y * e })), r = rayHit(p, dir, a, b); if (r && r.L > 0 && (at === null || s * (r.p[D] - at) < 0)) at = r.p[D]; }
    }
  }
  p[D] = at === null ? (last ? last[D] : start) : at - s * g; if (at !== null) p.face = D;
  if (last && Math.abs(p[D] - last[D]) <= keep) p[D] = last[D];
  return p;
}

// ---- in 3D ----
// What the pointer is on: { p (on the surface), n (the way that faces), box (if it is one) }, or null. What the cutaway
// leaves out doesn't count, and parts of the model that were made transparent only when there is nothing behind them.
export function surfaceAt(sp) {
  const { o, d } = ray3D(sp), h = pick3D(sp), m = model(), back = n => (dot(n, d) > 0 ? n.map(v => -v) : n); let best = null, t = Infinity;
  if (h) { t = dot(h.p.map((v, k) => v - o[k]), d); best = { p: h.p, ...sideOf(h, back) }; }
  for (const L of m ? [looks().solid, looks().clear] : []) {
    if (L === looks().clear && best) break;
    const f = onLine(L, o, d, uncut())[0]; if (f && f.t < t) best = { p: o.map((v, k) => v + d[k] * f.t), n: back(facing(f.it, f.tri)) };
  }
  if (!best && d[2] < 0) { const z = m ? Math.min(0, m.bb[2]) : 0; if (o[2] > z) best = { p: o.map((v, k) => v + d[k] * (z - o[2]) / d[2]), n: [0, 0, 1] }; }
  return best;
}
// Which way the picked side of a box or a wall faces.
function sideOf({ item, p }, back) {
  if (item.type === 'box') { const box = byId(S.boxes, item.id), B = solid(box), i = [0, 1, 2, 3, 4, 5].reduce((a, b) => (Math.abs(p[b % 3] - B[b]) < Math.abs(p[a % 3] - B[a]) ? b : a)); return { box, n: [0, 1, 2].map(k => (k === i % 3 ? (i < 3 ? -1 : 1) : 0)) }; }
  const o = item.type === 'open' && byId(S.openings, item.id), w = byId(S.walls, o ? o.wallId : item.id); computeWallOff();
  const B = wallBodyWorld(w), s = (p[0] - B.p0.x) * B.n.x + (p[1] - B.p0.y) * B.n.y, on = Math.abs(Math.abs(s) - B.t / 2) < 0.3 || o;
  return { n: back(on ? [B.n.x, B.n.y, 0] : p[2] > (w.z0 || 0) + 0.1 && Math.abs((p[0] - B.p0.x) * B.u.x + (p[1] - B.p0.y) * B.u.y - B.L / 2) < B.L / 2 - 0.1 ? [0, 0, 1] : [B.u.x, B.u.y, 0]) };
}
export const offSurface = f => { const g = gap(), [x, y, z] = f.p.map((v, k) => v + f.n[k] * g); return { x, y, z: Math.abs(f.p[2]) < 1 && f.n[2] > 0.7 ? (pipe() ? g : 0) : z }; };
