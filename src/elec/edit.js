// Selecting and changing the wiring and the pipes with the Select tool, in the same way in every view: an
// end of the selected line can be put onto something else, the stretch of a line under the pointer moves sideways, and a device
// goes where it is dragged. Several selected items move as a whole, like everything else (move.js).
import { arrOf, byId, drag, mode, multi, S, set, view } from '../state.js';
import { proj } from '../geom.js';
import { isSel, setSel } from '../selection.js';
import { toS, toW } from '../viewport.js';
import { across } from '../input/move.js';
import { along3D } from '../input/edit3d.js';
import { startSideMove } from '../input/elevInput.js';
import { pressItem, startMove } from '../input/pointer.js';
import { ELEV } from '../render/elevation.js';
import { project3D, scale3D } from '../render/view3d.js';
import { overhead, turn } from '../sides.js';
import { renderPanel } from '../ui/panel.js';
import { isPipe, ways } from '../water/model.js';
import { leveled } from '../water/slope.js';
import { devicesShown, flatPts, linesShown, typeOf, wirePts, zonesHere } from './model.js';
import { onDrawing, wireEnds } from './draw.js';
import { axisOf, legsOf, moveLeg, rejoin, spotAt } from './route.js';
import { caught, lying } from './surface.js';
import { deviceAt, land, placeFor, wireAt } from './tool.js';

export const WIRING_DRAGS = ['wEnd', 'wLeg', 'wDev'];
// What of the wiring is at sp: { item, end (0 or 1: the handle of the selected line w), leg (which stretch of a line), t, p
// (where that is, as [x, y, height]) }, or null. A handle covers what its end is on, so a click there means that: only a
// drag moves the end.
export function hitWiring(sp) {
  const e = wireEnds().find(q => Math.hypot(q.s.x - sp.x, q.s.y - sp.y) <= 9);
  if (e) { const o = deviceAt(sp), l = e.w[e.end ? 'b' : 'a']; return { item: o ? { type: 'dev', id: o.id } : l ? { type: l.t, id: l.id } : { type: typeOf(e.w), id: e.w.id }, w: e.w, end: e.end }; }
  const d = deviceAt(sp); if (d) return { item: { type: 'dev', id: d.id }, p: [d.x, d.y, d.z] };
  const w = wireAt(sp, 5); if (!w) return null;
  const p = spotAt(wirePts(w.w), w); return { item: { type: typeOf(w.w), id: w.w.id }, leg: w.i, t: w.t, p: [p.x, p.y, p.z] };
}
// The upper left and the lower right corner of an area on the drawing.
const zoneCorners = z => { const [p, q] = [z, { x: z.x + z.w, y: z.y + z.d }].map(({ x, y }) => turn({ x, y })); return p.y < q.y ? [p, q] : [{ x: p.x, y: q.y }, { x: q.x, y: p.y }]; };
// A "don't drill" area only counts on its outline and its name, so that things can be selected and drawn inside it.
export function hitZone(sp) {
  for (const z of zonesHere()) {
    const [p, q] = zoneCorners(z), a = toS(p), b = toS(q), c = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
    if (c.some((p, i) => proj(sp, p, c[(i + 1) % 4]).d <= 5) || (b.y - a.y >= 20 && sp.x >= a.x && sp.x <= Math.min(b.x, a.x + 70) && sp.y >= a.y && sp.y <= a.y + 20)) return { item: { type: 'zone', id: z.id } };
  }
  return null;
}
// For box select: devices, and lines and areas that are completely inside. (A wire along the ceiling would otherwise always
// come along with the cabinets under it. Its ends follow them anyway.)
export function wiringInRect(hits, inR) {
  const at = p => (mode === 'plan' ? p : { x: ELEV[mode].h(p), y: -ELEV[mode].up(p) });
  return [...devicesShown().filter(d => inR(at(d))).map(d => ({ type: 'dev', id: d.id })), ...linesShown().filter(w => wirePts(w).every(p => inR(at(p)))).map(w => ({ type: typeOf(w), id: w.id })),
    ...zonesHere().filter(z => zoneCorners(z).every(inR)).map(z => ({ type: 'zone', id: z.id }))];
}

// ---- dragging ----
const dragEnd = ({ w, end }, pre) => ({ type: 'wEnd', pre, w, end, was: w[end ? 'b' : 'a'] || null, pts: w.pts, from: { ...w.pts[end ? w.pts.length - 1 : 0] } });
// In the flat views. h: from hitWiring or hitZone.
export function pressWiring(e, h, sp, wp) {
  const pre = JSON.stringify(S), { item } = h;
  pressItem(e, item, sp, wp, { go: () => {
    if (h.end !== undefined) { set.drag(dragEnd(h, pre)); return; }
    const plan = mode === 'plan', whole = item.type === 'zone' || (multi.length > 1 && isSel(item.type, item.id)) || (item.type === 'dev' && !overhead());
    if (whole) { if (plan) startMove(item, wp); else startSideMove(item, wp, pre); return; }
    setSel([item]); set.drag(startDrag(h, pre, sp, wp)); renderPanel();
  } });
}
// One device, or one stretch of a line. A drain starts from the heights it really has. In 3D sp is where the pointer is by now, and wp where it was pressed.
export function startDrag(h, pre, sp, wp) {
  if (h.end !== undefined) return dragEnd(h, pre);
  if (h.item.type === 'dev') { const o = byId(S.devices, h.item.id), s = onDrawing(o, view), q = mode === '3d' ? wp : sp; return { type: 'wDev', pre, o, off: s ? { x: q.x - s.x, y: q.y - s.y } : { x: 0, y: 0 } }; }
  const w = byId(arrOf(h.item.type), h.item.id), pts = isPipe(w) ? leveled(flatPts(w), wirePts(w)) : w.pts, a = pts[h.leg], b = pts[h.leg + 1], own = axisOf(a, b), p = spotAt(pts, { i: h.leg, t: h.t });
  const look = { plan: 'z', top: 'z', bottom: 'z', front: 'y', back: 'y', left: 'x', right: 'x' }[mode]; let axes = ['x', 'y', 'z'].filter(k => k !== own && k !== look);
  if (mode === '3d') {   // the one that is most in the direction the pointer goes
    const at = project3D([p.x, p.y, p.z]), way = k => { const q = project3D(['x', 'y', 'z'].map(c => p[c] + (c === k ? 1 : 0))); return at && q ? { x: q.x - at.x, y: q.y - at.y } : { x: 0, y: 0 }; };
    const along = k => { const v = way(k), L = Math.hypot(v.x, v.y); return L < 0.15 * scale3D([p.x, p.y, p.z]) ? 0 : Math.abs(v.x * (sp.x - wp.x) + v.y * (sp.y - wp.y)) / L; };
    axes = [axes.reduce((k, c) => (along(c) > along(k) ? c : k))];
  }
  const g = isPipe(w) && ways().get(w.id), [hi, lo] = g && g.gravity ? [g.low ? 0 : pts.length - 1, g.low ? pts.length - 1 : 0].map(i => pts[i].z) : [];   // water stays between where it starts and where it ends
  return { type: 'wLeg', pre, w, pts, i: h.leg, own, axes, p, ...(hi >= lo ? { hi, lo } : {}) };
}
// Where the coordinate of a stretch goes along axis k for a pointer at sp. It lines up with other lines.
function goal(k, sp) {
  const hv = overhead() || mode === '3d' ? null : across(), D = drag; let v, scale = view.scale, raw;
  if (mode === '3d') { const P = [D.p.x, D.p.y, D.p.z]; scale = scale3D(P); raw = v = D.p[k] + along3D(P, ['x', 'y', 'z'].indexOf(k), sp); }
  else {
    const read = p => (!hv ? p[k] : k === 'z' ? 0 - p.y : p.x * hv[k]), wp = hv ? toW(sp) : turn(toW(sp)), near = !hv ? D.p : { x: ELEV[mode].h(D.p), y: -D.p.z }; raw = read(wp); v = read(caught(wp, near));
  }
  const keep = c => (k === 'z' && 'hi' in D ? Math.max(D.lo, Math.min(D.hi, c)) : c);
  if (!S.settings.snap) return keep(raw); if (k === 'z' && isPipe(D.w)) v = lying({ ...D.p, z: v });
  let d = v === raw ? 8 / scale : Math.abs(v - raw);
  for (const o of linesShown()) {
    if (o === D.w) continue;
    for (const l of legsOf(wirePts(o))) {
      if ('xyz'[l.k] !== D.own || 'xyz'[l.k] === k) continue;
      const c = [['y', 'z'], ['x', 'z'], ['x', 'y']][l.k][0] === k ? l.u : l.v, e = Math.abs(c - raw); if (e <= 8 / scale && e <= d) { d = e; v = c; }
    }
  }
  return keep(v);
}
export function dragWiring(sp, free) {
  const d = drag;
  if (d.type === 'wDev') { const f = placeFor({ x: sp.x - d.off.x, y: sp.y - d.off.y }, d.o.kind, d.o); if (!f) return; Object.assign(d.o, f.p); if (f.box) d.o.on = f.box.id; else delete d.o.on; }
  else if (d.type === 'wEnd') {
    const next = d.end ? d.pts[d.pts.length - 2] : d.pts[1], at = land(sp, { from: { p: d.from }, free, ...(overhead() ? { z: d.from.z, over: next.z } : {}), not: d.w, other: d.w[d.end ? 'a' : 'b'], was: d.was }); if (!at) return;
    const k = d.end ? 'b' : 'a'; if (at.link) d.w[k] = at.link; else delete d.w[k];
    d.w.pts = rejoin(d.pts, d.end, at.p);
  } else d.w.pts = moveLeg(d.pts, d.i, Object.fromEntries(d.axes.map(k => [k, goal(k, sp) - d.p[k]])), [!d.w.a, !d.w.b]);
}
