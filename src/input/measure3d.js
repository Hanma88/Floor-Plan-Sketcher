// Measuring in the 3D view. A click lands on what is under the pointer, also on a pipe, and catches on the corners and edges there:
// of the model, boxes, walls, doors and windows. Two clicks measure from one spot to the other. The same spot twice measures straight
// across, to the first thing on the other side, like a laser measure. With one direction chosen (ways.js) the line goes straight that way,
// until it is level with the second spot. What was measured is kept in S.dims like the other measurements, with view '3d' and ends
// { x, y, z }, and shows only in this view. A slanted one comes with its sides: how far it goes along the plan and up. Each of them is a
// measurement of its own, which can be selected and deleted.
import { defaults, dimDraft, P, S, set, shift, tool, uid, viewTag, W } from '../state.js';
import { clamp, proj } from '../geom.js';
import { after, snapshot } from '../history.js';
import { isSel, selList, setSel } from '../selection.js';
import { fmt } from '../units.js';
import { wh } from '../model/walls.js';
import { buildNodeT, computeWallOff, wallBodyWorld } from '../model/topology.js';
import { draw } from '../render/draw.js';
import { DFONT } from '../render/palette.js';
import { ahead3D, bars3D, eye3D, focal3D, grid3D, hidden3D, hit3D, over3D, project3D, ray3D, scale3D, T3, wayOn3D } from '../render/view3d.js';
import { facing, onBar, onLine, sharpNear } from '../step/solids.js';
import { looks, world } from '../step/store.js';
import { onScreen } from '../elec/draw.js';
import { boxCut, cutPlanes, topCut, uncut, wallCut } from '../ui/cutaway.js';
import { esc, toast } from '../ui/feedback.js';
import { renderPanel } from '../ui/panel.js';
import { axisName, axisOf, noWay, wayAxis } from './ways.js';

const CORNER = 10, EDGE = 8, SAME = 6;   // how near the pointer has to be to a corner, an edge or the first point, in pixels
const NEAR = Math.cos(20 * Math.PI / 180);   // straight across: a surface of the model or a pipe that is this near to upright or level counts as that
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => a.map((v, k) => v - b[k]), len = a => Math.hypot(...a), unit = a => { const L = len(a) || 1; return a.map(v => v / L); }, go = (o, d, t) => o.map((v, k) => v + d[k] * t);
const xyz = p => [p.x, p.y, p.z], pt = p => ({ x: p[0], y: p[1], z: p[2] }), px = (p, sp) => { const q = project3D(p); return q ? Math.hypot(q.x - sp.x, q.y - sp.y) : Infinity; };
const model = () => (S.underlay ? world() : null), ground = m => (m ? Math.min(0, m.bb[2]) : 0);

// ---- what there is to measure ----
// What is seen from o in direction d, as it is drawn: { p, n (the way that surface faces), t (how far away), rough (it can be a little
// out of square) }, or null. What the cutaway leaves out doesn't count, and you look through parts of the model that were made transparent:
// one of those only counts where there is nothing but the ground behind it (clear). any: not the first thing, only whether there is anything.
function look(o, d, far = Infinity, any = false) {
  let s = hit3D(o, d, far) || pipe(o, d, far); if (s && any) return s; if (s && !s.rough) s = pipe(o, d, s.t) || s;
  const m = model(), L = looks(), part = (items, to, clear) => { const f = items.length && onLine(items, o, d, uncut(), to, any)[0]; if (!f) return null; const n = facing(f.it, f.tri); return { t: f.t, p: go(o, d, f.t), n: dot(n, d) > 0 ? n.map(v => -v) : n, rough: true, clear }; };
  s = part(L.solid, s ? s.t : far) || s; const z = ground(m), t = d[2] < 0 && o[2] > z ? (z - o[2]) / d[2] : Infinity, p = t < (s ? s.t : far) && go(o, d, t);
  return (s && !(p && grid3D(p[0], p[1])) ? s : !any && !s && part(L.clear, far, true)) || (p && grid3D(p[0], p[1]) ? { t, p: [p[0], p[1], z], n: [0, 0, 1] } : s);
}
// The first wire, pipe or duct there.
function pipe(o, d, far) { let s = null; for (const [a, b, R] of bars3D()) s = onBar(o, d, a, b, R, s ? s.t : far) || s; return s && { ...s, p: go(o, d, s.t), rough: true }; }
const seenAt = sp => { const { o, d } = ray3D(sp); return look(o, d); };
// Boxes, walls, doors and windows as blocks: from a corner c so far along u, along v (both in the plan) and up. hid: it is cut away.
const block = (c, u, v, size, more) => ({ c, u, v, size, ...more }), X = { x: 1, y: 0 }, Y = { x: 0, y: 1 };
const inPlan = (b, i, j) => [b.c[0] + b.u.x * i + b.v.x * j, b.c[1] + b.u.y * i + b.v.y * j];
function blocks() {
  computeWallOff(); const nodeT = buildNodeT(), cut = cutPlanes(), top = topCut(cut);
  const walls = S.walls.filter(w => !w.invis).map(w => { const B = wallBodyWorld(w, nodeT), h = wh(w), z = Math.min(w.z0 || 0, h); return block([B.p0.x - B.n.x * B.t / 2, B.p0.y - B.n.y * B.t / 2, z], B.u, B.n, [B.L + B.ea + B.eb, B.t, h - z], { w, B, top, hid: wallCut(w, cut) }); });
  const holes = S.openings.flatMap(o => { const q = walls.find(b => b.w.id === o.wallId); if (!q) return []; const { B } = q, [s0, s1] = [o.pos, o.pos + o.width].map(s => clamp(s, 0, B.L) + B.ea), h = q.c[2] + q.size[2], z0 = clamp(o.sill, q.c[2], h), z1 = clamp(o.head, z0, h); return [block([...inPlan(q, s0, 0), z0], q.u, q.v, [s1 - s0, B.t, z1 - z0], { top, hid: q.hid, hole: true })]; });
  return [...S.boxes.map(b => block([b.x, b.y, b.z0], X, Y, [b.w, b.d, b.z1 - b.z0], { top: Infinity, hid: boxCut(b, cut) })), ...walls, ...holes];
}
const cornersOf = b => [0, 1, 2, 3, 4, 5, 6, 7].map(i => [...inPlan(b, i & 1 ? b.size[0] : 0, i & 2 ? b.size[1] : 0), b.c[2] + (i & 4 ? b.size[2] : 0)]);
const edgesOf = C => C.flatMap((p, i) => [1, 2, 4].filter(k => !(i & k)).map(k => [p, C[i | k]]));
// The upright lines where the faces of two walls meet: the inner corner of a room.
function joints(a, b) {
  const z0 = Math.max(a.c[2], b.c[2]), z1 = Math.min(a.c[2] + a.size[2], b.c[2] + b.size[2]), det = a.u.x * b.u.y - a.u.y * b.u.x, out = []; if (z1 - z0 < 0.01 || Math.abs(det) < 1e-3) return out;
  for (const i of [0, 1]) for (const j of [0, 1]) {
    const p = inPlan(a, 0, i * a.size[1]), q = inPlan(b, 0, j * b.size[1]), x = q[0] - p[0], y = q[1] - p[1], s = (x * b.u.y - y * b.u.x) / det, t = (x * a.u.y - y * a.u.x) / det;
    if (s > -0.01 && s < a.size[0] + 0.01 && t > -0.01 && t < b.size[0] + 0.01) { const c = inPlan(a, s, i * a.size[1]); out.push([[...c, z0], [...c, z1]]); }
  }
  return out;
}
// The corners and edges that show near a line of sight (k: inches aside per inch away): [{ E: edges, C: corners, ok(p): is it drawn there? }]
// The ends of other measurements count as corners.
function lines(o, d, k, far, clear) {
  const near = blocks().filter(b => { if (b.hid) return false; const C = cornersOf(b), c = [0, 1, 2].map(a => (C[0][a] + C[7][a]) / 2), r = len(sub(C[7], C[0])) / 2, v = sub(c, o), t = dot(v, d); return t > -r && t - r < far && len(sub(v, d.map(q => q * t))) <= r + k * (t + r); });
  const out = near.map(b => { const C = cornersOf(b); return { C, E: edgesOf(C), ok: p => p[2] <= b.top + 0.01 }; }), walls = near.filter(b => b.w); out.push({ C: measures3D().flatMap(m => [xyz(m.a), xyz(m.b)]), E: [], ok: () => true });
  walls.forEach((a, i) => { for (const b of walls.slice(i + 1)) { const E = joints(a, b); if (E.length) out.push({ C: E.flat(), E, ok: p => p[2] <= a.top + 0.01 }); } });
  const m = model(); if (m) { const r = sharpNear(clear ? m.items : looks().solid, o, d, k, far); out.push({ C: r.corners, E: r.edges, ok: uncut() }); }
  return out;
}

// ---- where the pointer catches ----
// On a corner, else on an edge, else on the surface there: { p, kind: 'corner', 'edge', 'square' or 'face' }, or null when nothing is
// there. from: the first point. A second one on an edge or a surface goes square to that when it nearly is, as long as walls would be
// kept straight too ("Angles" in the settings, and Shift). free: exactly what is under the pointer.
function spotAt(sp, free, from) {
  const { o, d } = ray3D(sp), s = look(o, d); if (free) return s && { ...s, kind: 'face' };
  const k = CORNER * 1.05 / focal3D(), far = s ? s.t * (1 + k / Math.max(0.06, Math.abs(dot(s.n, d)))) + 0.5 : Infinity, pull = from && S.settings.angle !== 'free' && !shift, found = [];
  for (const { C, E, ok } of lines(o, d, k, far, s && s.clear)) {
    const add = (kind, p, e, max) => { if (e <= max && ok(p)) found.push({ kind, p, e }); };
    for (const p of C) add('corner', p, px(p, sp), CORNER);
    for (const [p, q] of E) {
      const r = ahead3D(p, q); if (!r) continue; const w = sub(q, p), [a, b] = r.map(t => go(p, w, t)), A = project3D(a), B = project3D(b); if (!A || !B) continue;
      const n = proj(sp, A, B); if (n.d > EDGE) continue;
      add('edge', go(a, sub(b, a), wayOn3D(a, b, clamp(n.t, 0, 1))), n.d, EDGE);
      if (pull) for (const c of [0, 1, 2]) { const t = (from[c] - p[c]) / w[c]; if (Math.abs(w[c]) > 0.2 * len(w) && t >= 0 && t <= 1) { const g = go(p, w, t); g[c] = from[c]; add('square', g, px(g, sp), EDGE); } }
    }
  }
  // The nearest one that isn't hidden behind something. What lies behind the surface under the pointer mostly is, so that comes last.
  const eye = eye3D(), shows = p => { const v = sub(p, eye), L = len(v); return !look(eye, v.map(q => q / L), L - 0.06, true); }, rank = { corner: 0, square: 1, edge: 2 }, front = c => !s || dot(sub(c.p, s.p), s.n) > -0.1;
  found.sort((a, b) => rank[a.kind] - rank[b.kind] || a.e - b.e);
  const best = [...found.filter(front).slice(0, 30), ...found.filter(c => !front(c)).slice(0, 10)].find(c => shows(c.p));
  if (best) return best;
  return s && ((pull && level(s, from, sp)) || { ...s, kind: 'face' });
}
// A spot on a surface, moved along it to where it is square to the first point: in as many directions as are near enough.
function level(s, from, sp) {
  const near = p => c => Math.abs(p[c] - from[c]) * scale3D(p) <= EDGE && Math.abs(s.n[c]) < 0.95, steep = (w, c) => Math.abs(w[c]) > 0.3, [c, c2] = [0, 1, 2].filter(near(s.p)).sort((a, b) => Math.abs(s.p[a] - from[a]) - Math.abs(s.p[b] - from[b])); if (c === undefined) return null;
  const e = [0, 1, 2].map(k => (k === c ? 1 : 0)), w = e.map((v, k) => v - s.n[k] * s.n[c]), v = [s.n[1] * e[2] - s.n[2] * e[1], s.n[2] * e[0] - s.n[0] * e[2], s.n[0] * e[1] - s.n[1] * e[0]], to = (p, u, k) => { const g = go(p, u, (from[k] - p[k]) / u[k]); g[k] = from[k]; return g; };
  if (!steep(w, c)) return null; let p = to(s.p, w, c); if (c2 !== undefined && steep(v, c2)) { p = to(p, v, c2); p[c] = from[c]; }
  const q = project3D(p), h = q && px(p, sp) <= EDGE * 1.5 && seenAt(q); return h && len(sub(h.p, p)) < 0.05 ? { ...s, p, kind: 'square' } : null;   // it is still on that surface
}

// ---- straight across ----
// The surface that p is on: { n, into (a way that goes on along it, from an edge or a corner), rough }, or null. At an edge it is the one on
// the side of sp. face: p isn't on an edge.
function surface(p, sp, face) {
  const q = project3D(p); if (!q) return null; const L = Math.hypot(sp.x - q.x, sp.y - q.y), a = L > 0.5 ? Math.atan2(sp.y - q.y, sp.x - q.x) : 0;
  for (const s of [face ? q : L > 0.5 && L < 2 ? sp : null, ...[0, 0.5, -0.5, 1].map(k => ({ x: q.x + 2 * Math.cos(a + k * Math.PI), y: q.y + 2 * Math.sin(a + k * Math.PI) }))]) {
    const h = s && seenAt(s); if (h && Math.abs(dot(sub(p, h.p), h.n)) < 0.1 && len(sub(p, h.p)) * scale3D(p) < 60) { const v = sub(h.p, p); return { n: h.n, into: len(v) > 1e-6 ? unit(v) : [0, 0, 0], rough: h.rough }; }
  }
  return null;
}
// From p away from the surface it is on, to the first thing there: the model, a box, a wall, a pipe or the ground. What is cut away
// counts too: with the roof out of the way you can still measure up to it. Doors and windows count as wall, but in one it goes from
// side to side. Null when there is nothing.
function across(p, sp, face) {
  const s = surface(p, sp, face); if (!s) return null;
  const big = s.n.reduce((b, v, k) => (Math.abs(v) > Math.abs(s.n[b]) ? k : b), 0), n = Math.abs(s.n[big]) > (s.rough ? NEAR : 0.9999) ? s.n.map((v, k) => (k === big ? Math.sign(v) : 0)) : s.n;
  const m = model(), o = go(go(p, n, 0.1), s.into, 0.05), f = m && onLine(m.items, o, n)[0], q = pipe(o, n, f ? f.t : Infinity); let t = q ? q.t + 0.1 : f ? f.t + 0.1 : Infinity;
  for (const b of blocks()) {
    const v = [o[0] - b.c[0], o[1] - b.c[1]], at = [v[0] * b.u.x + v[1] * b.u.y, v[0] * b.v.x + v[1] * b.v.y, o[2] - b.c[2]], w = [n[0] * b.u.x + n[1] * b.u.y, n[0] * b.v.x + n[1] * b.v.y, n[2]]; let from = -Infinity, to = Infinity, out = 0;   // out: which way it leaves
    for (const k of [0, 1, 2]) { if (Math.abs(w[k]) < 1e-9) { if (at[k] < 0 || at[k] > b.size[k]) from = Infinity; continue; } const g = -at[k] / w[k], h = (b.size[k] - at[k]) / w[k]; from = Math.max(from, Math.min(g, h)); if (Math.max(g, h) < to) { to = Math.max(g, h); out = k; } }
    if (b.hole ? from <= 0 && to > 0 && out !== 1 : from > 0 && from <= to) t = Math.min(t, (b.hole ? to : from) + 0.1);
  }
  const z = ground(m); if (n[2] < 0 && p[2] > z + 0.05) t = Math.min(t, (z - p[2]) / n[2]);
  return t < Infinity ? go(p, n, t) : null;
}

// ---- the tool ----
// dimDraft: { a: the first point, face: it is on a surface, not on an edge }. over: where a click would put the next one, { p, kind }; kind
// 'across': straight across from the first point, and none: there is nothing on the other side. to: with one direction chosen, the spot
// under the pointer, which p is level with; short: it is no farther that way than the first point. last: where the pointer is.
let over = null, last = null, lit = null;   // lit: with Select, the id of the measurement under the pointer
export function hoverMeasure(sp, free = false) {   // sp null: it isn't on the picture, or there is another tool now
  if (!sp) lit = null; last = sp && { sp, free }; const a = dimDraft && xyz(dimDraft.a), k = a ? wayAxis() : null; over = sp && spotAt(sp, free, k === null ? a : null); if (!a || !sp) return;
  if ((over && len(sub(over.p, a)) < 0.02) || px(a, sp) <= SAME) { const b = across(a, sp, dimDraft.face); if (k === null || (b && [0, 1, 2].every(i => i === k || Math.abs(b[i] - a[i]) < 0.02))) { over = { kind: 'across', p: b || a, none: !b }; return; } }
  if (k !== null && over) { const p = [...a]; p[k] = over.p[k]; over = { kind: over.kind, p, to: over.p, short: Math.abs(p[k] - a[k]) < 0.02 }; }
}
export function clickMeasure(sp, free) {
  hoverMeasure(sp, free); const o = over, a = dimDraft && dimDraft.a;
  if (!o) { toast('Click on the model, a box, a wall or the floor'); return; }
  if (o.none) { toast('There is nothing straight across from that spot'); return; }
  if (o.short) { toast(noWay()); return; }
  if (!a) { setSel([]); set.dimDraft({ a: pt(o.p), face: o.kind === 'face' }); hoverMeasure(sp, free); renderPanel(); draw(); return; }
  const m = { id: uid(), a, b: pt(o.p), ...viewTag(), ...(o.to && len(sub(o.to, o.p)) > 0.02 ? { to: pt(o.to) } : {}) }, made = withSides(m, S.settings.prec, o.kind === 'across');
  snapshot(); S.dims.push(...made); set.dimDraft(null); pickAll(made); hoverMeasure(sp, free); after();
}
export function dropMeasure() { set.dimDraft(null); if (last) hoverMeasure(last.sp, last.free); draw(); }

// ---- the measurements ----
export const inSpace = d => d.view === '3d';
const point = p => !!p && ['x', 'y', 'z'].every(k => Number.isFinite(p[k])), whole = d => point(d.a) && point(d.b);
export const measures3D = () => S.dims.filter(inSpace);
// The ways along the plan and up that add up to it: the level ones at the lower end, so that they don't cross the room up in the air. None
// when it is square already: with lengths rounded to r, only one of them is more than nothing.
function legs(a, b, r) {
  const [p, q] = a[2] <= b[2] ? [a, b] : [b, a], way = [p, [q[0], p[1], p[2]], [q[0], q[1], p[2]], q], out = way.slice(1).map((e, i) => [way[i], e]).filter(([s, e]) => Math.round(len(sub(e, s)) / r) > 0);
  return out.length > 1 ? out : [];
}
// A slanted measurement and its sides, which together are a triangle, as measurements. tri: the id of the slanted one. That has it too, as
// a sign that its sides were made: those that were deleted don't come back. bare: it gets none, like one straight across from a slanted wall.
function withSides(d, r, bare) { const L = legs(xyz(d.a), xyz(d.b), r), { id } = d; return L.length ? [{ ...d, tri: id }, ...(bare ? [] : L).map(([a, b]) => ({ id: uid(), a: pt(a), b: pt(b), view: '3d', tri: id }))] : [d]; }
const slanted = d => (d.tri && d.tri !== d.id && S.dims.find(m => m.id === d.tri)) || null;   // the one that d is a side of, if that is still there
export const sidesOf = d => (d.tri ? measures3D().filter(m => m.tri === d.tri) : [d]);   // d and what is left of its triangle
export const pickAll = L => setSel(L.map(d => ({ type: 'dim', id: d.id })));
// From a plan file anything can come: a measurement in 3D needs three numbers for both ends. Slanted ones from before they had sides get them.
export function measuresFrom(o) {
  const r = { ...defaults().settings, ...o.settings }.prec, checked = d => { if (!('to' in d) || point(d.to)) return d; const { to, ...rest } = d; return rest; };
  return Array.isArray(o.dims) ? o.dims.filter(d => d && typeof d === 'object' && (!inSpace(d) || whole(d))).flatMap(d => (!inSpace(d) ? [d] : d.tri ? [checked(d)] : withSides(checked(d), r))) : [];
}
// What the panel says about one, or about several.
const row = (n, t) => `<div class="row"><label>${n}</label><b>${esc(fmt(Math.abs(t)))}</b></div>`, span = d => sub(xyz(d.b), xyz(d.a));
const rows = d => `${row('Measures', len(span(d)))}${['front', 'side', 'up'].map(axisOf).map(k => row(axisName(k), span(d)[k])).join('')}`;
export function measureHtml(d) {
  const v = span(d), k = [0, 1, 2].filter(i => Math.abs(v[i]) > 0.01), one = k.length === 1;
  return one ? `${row('Measures', len(v))}<p class="muted">Straight ${axisName(k[0]).toLowerCase()}${slanted(d) ? ', one side of a slanted measurement' : ''}.</p>` : rows(d);
}
export function measuresHtml(L) {
  const d = L.find(m => m.tri === m.id), all = d && L.length === sidesOf(d).length && L.every(m => m.tri === d.id);
  return all ? `${rows(d)}<p class="muted">The slanted line and its sides are all selected. To take away just one, ${tool === 'select' ? '' : 'press <b>V</b>, '}click it and press <b>Delete</b>.</p>` : `<div class="row"><b>${L.length} measurements selected</b></div>`;
}

// ---- drawing ----
let shown = [];   // where the measurements are in the picture now: { d, a, b, A, B, r (which part of the line is in front of you), box (around its number), … }
const boxAt = (c, x, y, text) => { c.font = DFONT; const w = c.measureText(text).width + 6; return { x: x - w / 2, y: y - 8, w, h: 16 }; }, meet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function sign(c, r, text, col) { c.font = DFONT; c.fillStyle = P.bg; c.fillRect(r.x, r.y, r.w, r.h); c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, r.x + r.w / 2, r.y + 8.5); }
// A line of the plan in the picture, without the part that is behind you: { A, B, r }, or null.
function lineOf(a, b) { const r = ahead3D(a, b); if (!r) return null; const [A, B] = r.map(t => project3D(go(a, sub(b, a), t))); return A && B ? { A, B, r } : null; }
// Is something in front of a spot on a line? It has to be a few inches: a line along a wall runs partly inside its ribs.
function behind(p, sp) { const { o, d } = ray3D(sp), t = dot(sub(p, o), d) - 3; return !!hit3D(o, d, t) || hidden3D(sp, go(o, d, t)); }
function dashes(c, { A, B }, col, w, dash) { c.save(); c.setLineDash(dash); c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke(); c.restore(); }
const SIDE = [5, 4], GUIDE = [4, 4];   // the sides of a slanted one, and from the end of a line to the spot that it is level with
function guide(c, p, to) { const l = lineOf(p, to); if (l) dashes(c, l, P.align, 1.3, GUIDE); }
function stroke(c, { A, B, r }, col, w) {
  const L = Math.hypot(B.x - A.x, B.y - A.y) || 1, x = (B.x - A.x) / L * 5, y = (B.y - A.y) / L * 5; c.lineCap = 'butt';
  for (const [k, s, f] of [[P.bg, w + 2.6, 0.55], [col, w, 1]]) { const was = c.globalAlpha; c.globalAlpha = was * f; c.strokeStyle = k; c.lineWidth = s; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); if (!r[0]) { c.moveTo(A.x - y, A.y + x); c.lineTo(A.x + y, A.y - x); } if (r[1] === 1) { c.moveTo(B.x - y, B.y + x); c.lineTo(B.x + y, B.y - x); } c.stroke(); c.globalAlpha = was; }
}
// Where the number of a line goes (box): on it, where it can be seen and isn't over another number, or beside a short one. side: a side of
// a slanted one has none when it is so short. first: where it would go if it had to. seen: the line isn't behind something everywhere.
function place(c, l, a, b, text, taken, side) {
  const on = onScreen(l.A, l.B); if (!on) return null; const { A, B, r } = l, w = boxAt(c, 0, 0, text).w, size = Math.hypot(B.x - A.x, B.y - A.y) * (on[1] - on[0]), bare = side && size < 30, short = !side && size < w + 14, flat = Math.abs(B.x - A.x) > Math.abs(B.y - A.y); let first = null, seen = false;
  for (const k of short || bare ? [0.5] : [0.5, 0.35, 0.65, 0.2, 0.8]) {
    const f = on[0] + (on[1] - on[0]) * k, x = A.x + (B.x - A.x) * f, y = A.y + (B.y - A.y) * f, q = boxAt(c, x + (short && !flat ? w / 2 + 6 : 0), y - (short && flat ? 14 : 0), text), room = !bare && !taken.some(t => meet(t, q)); if (!bare) first = first || q; if (seen && !room) continue;
    const e = [0, 1].map(i => go(a, sub(b, a), r[i])); if (behind(go(e[0], sub(e[1], e[0]), wayOn3D(e[0], e[1], f)), { x, y })) continue;
    seen = true; if (room) return { box: q, first, seen };
  }
  return { box: null, first, seen };
}
// The sides of a slanted one while it is being drawn. signs: here go the numbers, to be written when all lines are drawn.
function drawLegs(c, a, b, col, signs) {
  const taken = []; for (const [p, q] of legs(a, b, S.settings.prec)) {
    const l = lineOf(p, q); if (!l) continue; dashes(c, l, col, 1.3, SIDE);
    const on = onScreen(l.A, l.B), text = fmt(len(sub(q, p))); if (!on || Math.hypot(l.B.x - l.A.x, l.B.y - l.A.y) * (on[1] - on[0]) < 30) continue;
    const f = (on[0] + on[1]) / 2, r = boxAt(c, l.A.x + (l.B.x - l.A.x) * f, l.A.y + (l.B.y - l.A.y) * f, text); if (!taken.some(t => meet(t, r))) { taken.push(r); signs.push([r, text, col]); }
  }
}
// With Select, the one under the pointer is drawn thicker.
export function lightUp(id) { if (lit !== id) { lit = id; over3D(); } }
// The measurements over the picture. Those behind something are faint and have no number. The sides of a slanted one are dashed, until that
// one is deleted; one that is selected by itself isn't. live: on screen, not in a saved picture.
export function drawMeasures(c, live) {
  const on = d => live && isSel('dim', d.id), taken = [], signs = [], L = measures3D().filter(whole).map(d => ({ d, on: on(d), side: !!slanted(d) })), alone = selList().length === 1; shown = [];
  for (const s of L.sort((p, q) => q.on - p.on || p.side - q.side)) {   // the selected ones first, so that their numbers get their place
    const { d } = s, a = xyz(d.a), b = xyz(d.b), l = lineOf(a, b); if (!l) continue; const text = fmt(len(sub(b, a))), at = place(c, l, a, b, text, taken, s.side && !(s.on && alone)); if (!at) continue;
    const box = at.box || (s.on && at.first && !taken.some(t => meet(t, at.first)) ? at.first : null); if (box) taken.push(box); shown.push({ ...s, a, b, ...l, box, text, faint: !at.seen && !s.on });
  }
  for (const s of [...shown].reverse()) {
    const col = s.on ? P.accent : P.dim2, thick = s.on || (live && tool === 'select' && s.d.id === lit); c.save(); if (s.faint) c.globalAlpha = 0.3; if (s.on && s.d.to) guide(c, s.b, xyz(s.d.to));
    if (s.side && !(s.on && !sidesOf(s.d).every(on))) dashes(c, s, col, thick ? 2 : 1.3, SIDE); else stroke(c, s, col, thick ? 2.4 : 1.6); if (s.box) signs.push([s.box, s.text, col]); c.restore();
  }
  for (const q of signs) sign(c, ...q);
}
// The measurement at a spot of the picture: { item, p }, or null. Its number counts, and its line where that can be seen: the nearest one,
// because the sides of a slanted one meet.
export function measureAt(sp) {
  const at = shown.map(s => ({ s, n: proj(sp, s.A, s.B), on: !!s.box && sp.x >= s.box.x && sp.x <= s.box.x + s.box.w && sp.y >= s.box.y && sp.y <= s.box.y + s.box.h })).filter(q => q.on || q.n.d < 7).sort((p, q) => q.on - p.on || p.n.d - q.n.d);
  for (const { s, n, on } of at) { const e = s.r.map(t => go(s.a, sub(s.b, s.a), t)), p = go(e[0], sub(e[1], e[0]), wayOn3D(e[0], e[1], clamp(n.t, 0, 1))); if (on || !behind(p, sp)) return { item: { type: 'dim', id: s.d.id }, p }; }
  return null;
}
// What is being measured: the line from the first point to the pointer, and what that catches on, marked as in the other views.
export function drawMeasuring(c) {
  const a = dimDraft && xyz(dimDraft.a), o = over; c.save(); c.lineJoin = 'round';
  if (a && o && !o.none) { const l = lineOf(a, o.p), signs = []; if (o.to) guide(c, o.p, o.to); else if (o.kind !== 'across') drawLegs(c, a, o.p, P.accent, signs); if (l) stroke(c, l, P.accent, 2); for (const q of signs) sign(c, ...q); }
  const A = a && project3D(a), q = o && !o.none && project3D(o.to || o.p); if (A) { c.fillStyle = P.accent; c.beginPath(); c.arc(A.x, A.y, 4, 0, Math.PI * 2); c.fill(); }
  if (q) {
    c.lineWidth = 2; c.beginPath();
    if (o.kind === 'corner') { c.strokeStyle = P.end; c.arc(q.x, q.y, 6, 0, Math.PI * 2); c.stroke(); }
    else if (o.kind === 'edge') { c.strokeStyle = P.onWall; c.moveTo(q.x, q.y - 7); c.lineTo(q.x + 7, q.y); c.lineTo(q.x, q.y + 7); c.lineTo(q.x - 7, q.y); c.closePath(); c.stroke(); }
    else if (o.kind === 'square' || o.kind === 'across') { c.strokeStyle = P.align; c.strokeRect(q.x - 5, q.y - 5, 10, 10); }
    else { c.fillStyle = P.accent; c.arc(q.x, q.y, 3, 0, Math.PI * 2); c.fill(); }
  }
  if (a && o && last && !T3.turning) {   // the length, beside the pointer
    const text = o.none ? 'Nothing straight across from here' : `${fmt(len(sub(o.p, a)))}${o.kind === 'across' ? ' straight across · click again to keep it' : ''}`, { x, y } = last.sp; c.font = DFONT;
    const w = c.measureText(text).width + 12, left = x + 14 + w > W ? x - 14 - w : x + 14, top = y < 30 ? y + 12 : y - 28; c.fillStyle = P.accent; c.fillRect(left, top, w, 20); c.fillStyle = P.handle; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(text, left + 6, top + 10.5);
  }
  c.restore();
}
