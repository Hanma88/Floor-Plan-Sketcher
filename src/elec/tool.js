// The Wiring and Water tools: click from one item to the next and the wire or pipe goes along ceiling, floor and walls. They
// work in the plan, in the side views and in 3D, and a line can be started in one view and finished in another. The same tools
// add devices and "don't drill" areas. Their choices are in `wiring` (state.js).
import { lineTool, mode, S, set, shift, tool, uid, view, wiring } from '../state.js';
import { after, save, snapshot } from '../history.js';
import { setSel } from '../selection.js';
import { setTool } from '../input/tools.js';
import { toW } from '../viewport.js';
import { snap } from '../snap.js';
import { across } from '../input/move.js';
import { draw } from '../render/draw.js';
import { ELEV, elevItems } from '../render/elevation.js';
import { toast } from '../ui/feedback.js';
import { renderPanel } from '../ui/panel.js';
import { scale3D } from '../render/view3d.js';
import { overhead, turn } from '../sides.js';
import { cutIn } from '../water/edit.js';
import { isPipe, kindAt, leaves, outletHeight, pipeName, portAt, setWater, suits, water } from '../water/model.js';
import { deviceName, devicesShown, drills, elec, flatPts, itemOf, KINDS, lineName, linkName, linkTo, nextNumber, roleOf, setElec, typeOf, wattsOf, wirePts } from './model.js';
import { BADGE, drawnWires, halfOf, hidden3D, nearestLeg, onDrawing } from './draw.js';
import { along, axisOf, dropSoon, elbow, far, rejoin, spotAt, tidy, viaWall } from './route.js';
import { caught, ceilingAt, farSide, frame, gap, lying, offSurface, onRoof, runHeight, surfaceAt } from './surface.js';

// Is a line being drawn, and not a device or an area added? Marking where nobody may drill works like drawing a box in the plan, also from
// below, where the frame and the battery can be seen.
export const drawsLine = () => wiring.kind === 'wire' || wiring.kind === 'pipe';
export const zoning = () => lineTool() && wiring.kind === 'zone' && (mode === 'plan' || mode === 'bottom');
const adds = () => (drawsLine() || wiring.kind === 'zone' ? null : wiring.kind);

// ---- what is under the pointer ----
// sys: only a device that a line of that kind can go to.
export function deviceAt(sp, sys = null) {
  let best = null, d = mode === '3d' ? 12 : BADGE + 3; const takes = k => !sys || (isPipe({ sys }) ? !!k.lines && k.lines.includes(sys) : k.role !== 'none');
  for (const o of devicesShown()) { if (!takes(KINDS[o.kind])) continue; const s = onDrawing(o), e = s ? Math.hypot(s.x - sp.x, s.y - sp.y) : Infinity; if (e <= d) { d = e; best = o; } }
  return best;
}
// The nearest line: { w, pts, i, t (where on it), d }. A wide pipe also counts beside its middle, where nothing else is closer. In
// 3D not one that is hidden behind a box.
export function wireAt(sp, tol = 6, not = null) {
  let best = null;
  for (const o of drawnWires()) {
    const r = o.w !== not && nearestLeg(o, sp); if (!r || (best && r.d > best.d)) continue;
    const p = spotAt(o.pts, r); if (r.d <= Math.max(tol, Math.min(14, halfOf(o, p))) && !(mode === '3d' && hidden3D(p))) best = { ...o, ...r };
  }
  return best;
}
// The boxes at a spot in the plan: the one nearest to height z first, and of those the smallest.
const boxesInPlan = (wp, z) => {
  const off = b => Math.round(Math.max(b.z0 - z, z - b.z1, 0) * 50);
  return S.boxes.filter(b => wp.x >= b.x && wp.x <= b.x + b.w && wp.y >= b.y && wp.y <= b.y + b.d).sort((a, b) => off(a) - off(b) || a.w * a.d - b.w * b.d);
};
// In a side view: the nearest one first. What is behind a wall doesn't count.
export function boxesInSide(wp) {
  const L = elevItems(), out = []; for (let i = L.length - 1; i >= 0; i--) { const q = L[i]; if (wp.x < q.h0 || wp.x > q.h1 || -wp.y < q.z0 || -wp.y > q.z) continue; if (q.box) out.push(q.box); else if (q.facing && !S.settings.seeThrough) break; }
  return out;
}
// Which of those a line goes to: { b (null: none of them, just the spot itself), next (the name of the one after it) }. From
// above everything shows through, so there it is first what can have this kind of power, and a cabinet comes after what stands
// in it. Solar panels cover everything under them, so other wires only go there when Tab is pressed: that takes the next one. A
// pipe only goes to a box that is for this kind of water or air, or else to one that is taken with Tab: it runs through the rest.
// The box a line started on comes last, once the pointer is somewhere else. sys: the kind of power. drag: an end is being
// dragged, of a line that has its other end on `other`.
function choose(L, sp, sys, drag, other) {
  const d = wiring.draft, own = drag ? other && other.id : d && d.at[0].link && (d.at.length > 1 || Math.hypot(sp.x - d.sp.x, sp.y - d.sp.y) > 8) ? d.at[0].link.id : null, pv = sys === 'pv';
  const rank = b => { const r = b && roleOf(b); return !b ? 3 : b.id === own ? 9 : isPipe({ sys }) ? (suits(b, sys) ? 0 : 4) : !overhead() ? 0 : r === 'solar' ? (pv ? 0 : 4) : r === 'none' && !wattsOf(b) ? 2 : pv && r !== 'conv' && r !== 'panel' ? 1 : 0; };
  L = [...L, null].map((b, i) => ({ b, i, r: rank(b) })).sort((p, q) => p.r - q.r || p.i - q.i).map(q => q.b); if (drag) return { b: L[0] };
  const key = L.map(b => (b ? b.id : '')).join(); if (wiring.stack !== key) { wiring.stack = key; wiring.nth = 0; }
  const b = L[wiring.nth % L.length], n = L[(wiring.nth + 1) % L.length]; return { b, ...(n ? { next: linkName({ t: 'box', id: n.id }) } : b && d ? { next: 'just this spot' } : {}) };
}
export function nextHere() {
  if (!lineTool() || !drawsLine() || mode === '3d' || !wiring.over || wiring.stack === '') return false;
  wiring.nth++; hoverWiring(wiring.sp); draw(); return true;
}

// Where something put at sp would go: { p, flat (on something level, or part of a level run), face (on a wall: the axis that it
// faces along), link (to the item there), on (the spot { w, i, t } on another line), name, next (the name of the next item at
// the same spot), run (it runs along the ceiling, the floor, …: what was chosen for that), port (the app chose the height on the box, because heights can't be seen from above or below), main (it goes into a pipe:
// the axis that runs along there) }, or null when there is nothing there (in 3D).
// from: the last point of the line so far. free: Ctrl (in 3D also Alt) is held, so items are ignored: a line can bend on top of one.
// For an end that is dragged: not (its line), other (what the other end is on), was (what this end was on), z (the height to
// keep in the plan) and over (the height of the run it comes from). Top and Bottom work like the plan, only the runs go somewhere else.
export function land(sp, { from = null, free = false, z = null, over = null, not = null, other = null, was = null } = {}) {
  const sys = not ? not.sys : wiring.sys, wet = isPipe({ sys }), last = from && from.p, plan = overhead(), dev = free ? null : deviceAt(sp, sys);
  if (dev) return { p: { x: dev.x, y: dev.y, z: dev.z }, link: linkTo('dev', dev), name: deviceName(dev) };
  const wp = plan ? turn(toW(sp)) : toW(sp), near = wireAt(sp, 6, not), along = near && (free || (from && from.on && from.on.w === near.w));
  // On another line it runs along with that. A pipe goes into one of its own kind instead: that is where it ends.
  const onWire = () => {
    const pts = flatPts(near.w);
    if (wet && near.w.sys === sys && !along && !(not && [near.w.a, near.w.b].some(l => l && l.t === 'pipe' && l.id === not.id))) { const p = spotAt(wirePts(near.w), near); return { p, link: linkTo('pipe', near.w, p), main: axisOf(pts[near.i], pts[near.i + 1]), name: `into ${pipeName(near.w)}` }; }
    return { p: spotAt(pts, near), flat: axisOf(pts[near.i], pts[near.i + 1]) !== 'z', on: { w: near.w, i: near.i, t: near.t }, name: `along ${lineName(near.w)}` };
  };
  if (along) return onWire();
  const box = (b, p) => { const link = linkTo('box', b, p); return { p: { x: b.x + link.o.x, y: b.y + link.o.y, z: b.z0 + link.o.z }, link, name: linkName(link) }; };
  if (mode === '3d') {
    const f = surfaceAt(sp); if (f && f.box && !free && (!wet || suits(f.box, sys))) return box(f.box, { x: f.p[0], y: f.p[1], z: f.p[2] });
    if (near) return onWire(); if (!f) return null;
    const p = offSurface(f), n = f.n.map(Math.abs), k = n.indexOf(Math.max(...n)), tol = Math.min(3, 8 / scale3D(f.p));
    if (last && S.settings.snap) ['x', 'y', 'z'].forEach((a, i) => { if (Math.abs(p[a] - last[a]) <= (i === k ? 3 : tol)) p[a] = last[a]; });
    return { p, flat: n[2] > 0.7, ...(n[2] > 0.7 ? {} : { face: n[0] > n[1] ? 'x' : 'y' }) };
  }
  // Where the line came down for a beam, or went under the frame, the height of the spot alone is another one: the same spot again is that spot.
  const again = q => from && from.run === runs() && Math.hypot(q.x - last.x, q.y - last.y) < 0.05, run = q => (z !== null ? z : again(q) ? last.z : from ? runFrom(from, q) : runHeight(q)), h = plan ? over ?? run(wp) : 0, { b, ...also } = free ? { b: null } : choose(plan ? boxesInPlan(wp, h) : boxesInSide(wp), sp, sys, !!not, other);
  if (b && plan && wet) { const d = wiring.draft, p = portAt(b, wp, sys, leaves(b, sys, kindAt(not ? other : from && d ? d.at[0].link : null), !from), last); if (was && was.t === 'box' && was.id === b.id) p.z = b.z0 + was.o.z; return { ...box(b, p), port: true, ...also }; }
  if (b) { const { face, ...p } = plan ? { ...wp, z: h } : farSide(wp.x, -wp.y, last, 1.5); return { ...box(b, p), ...also }; }
  if (near) return { ...onWire(), ...also };
  if (plan) { const q = caught(wp, last), up = sys === 'vent' && last && z === null && wiring.run === 'floor' ? last.z : -Infinity; return { p: { ...q, z: Math.max(run(q), up) }, flat: true, run: runs(), ...also }; }   // a vent doesn't come back down from its tank
  const E = ELEV[mode], q = caught(wp, last && { x: E.h(last), y: -last.z }), { face, ...p } = farSide(q.x, 0 - q.y, last, from && from.link ? 1.5 : 6), g = wet ? gap() : 0; if (wet) p.z = lying(p);
  const flat = Math.abs(p.z) <= 3 + g || p.z >= ceilingAt(p) - 3;
  return { p, flat, ...(flat || !face ? {} : { face }), ...also };
}
// What was chosen for runs, and where.
const runs = () => [mode, wiring.run, wiring.at].join();
// The height for a run from a to a spot in the plan: it goes on at the height it has if that is about right. A little lower than it could
// be is fine under a ceiling or a floor, and a little higher on a roof.
const runFrom = (a, to) => { const h = runHeight(a.p, to), room = (h - a.p.z) * (mode === 'top' ? -1 : 1); return a.flat && room >= -1 && room <= 6 ? a.p.z : h; };
// The way from one of those places to the next. In the plan and between two items it runs at the height that is set; from an
// item to a spot on a wall it goes along that wall, at the height of the spot; along a wall it goes up first and then across.
// Between two things on the roof it stays up there. A vent doesn't go lower than it has to: water would stay in it. A drain to
// something under the floor goes down right where it starts and runs under the floor, where it has room to slope. When nobody may
// drill there, it goes along the floor first, no further than it has to. A pipe leaves another one at a right angle. Shift: straight there.
export function wayTo(a, b) {
  if (shift) return tidy([a.p, b.p]);
  if (a.on && b.on && a.on.w === b.on.w) return along(flatPts(a.on.w), a.on, b.on);
  if (a.link && b.face) return viaWall(a.p, b.p, b.face); if (b.link && a.face) return viaWall(b.p, a.p, a.face).reverse();
  let z = a.link && b.link && onRoof(a.p) && onRoof(b.p) ? Math.max(a.p.z, b.p.z) : b.run ? b.p.z : b.link && (a.link || overhead()) ? runFrom(a, b.p) : a.flat && !b.flat ? a.p.z : b.flat && !a.flat ? b.p.z : (mode === 'bottom' ? Math.min : Math.max)(a.p.z, b.p.z);
  if (wiring.sys === 'vent') z = Math.max(z, Math.min(a.p.z, b.p.z));
  const low = Math.min(a.p.z, b.p.z), other = { x: 'y', y: 'x' }, lead = other[a.main] || b.main, way = elbow(a.p, b.p, z, frame(), lead);
  if (wiring.sys !== 'drain' || wiring.run !== 'floor' || low >= 0 || z < 0) return way;
  const ok = p => !drills(p, gap()), under = elbow(a.p, b.p, low, frame(), lead); return ok(under) || !ok(way) ? under : dropSoon(way, b.p, low, frame(), ok) || way;
}

// ---- the tool ----
export function hoverWiring(sp, free = wiring.free) {   // sp null: the pointer isn't on the drawing
  wiring.free = !!free; wiring.sp = sp; const d = wiring.draft, from = d && d.at[d.at.length - 1];
  if (!sp || wiring.kind === 'zone') { wiring.over = null; return; }
  if (adds()) { const f = placeFor(sp, adds()); wiring.over = f && { p: f.p, name: f.box ? `on ${linkName({ t: 'box', id: f.box.id })}` : f.cut ? `in ${pipeName(f.cut.w)}` : f.loose ? `at the end of ${pipeName(f.loose.w)}` : '' }; return; }
  const o = land(sp, { from, free }); wiring.over = o && { ...o, way: from ? wayTo(from, o) : null };
}
// Where a device goes for a click at sp: { p, box (when it is put on one) }, or null. In the plan, and in Top and Bottom, it goes on the wall
// or the side of a box, at the usual height for its kind (or the one it has: d), a light against the ceiling. In a side view and in
// 3D it goes right there. A weight goes where it is put: in a box when there is one at its height. One for water or air goes on the loose end of a pipe that is there (loose: { w, end }), and a pump or a
// valve into the pipe itself (cut: the spot { w, i, t }).
export function placeFor(sp, kind, d = null) {
  const pipe = !d && KINDS[kind].lines && inPipe(sp, KINDS[kind]); if (pipe) return pipe;
  const plan = overhead(), wp = plan ? turn(toW(sp)) : toW(sp), usual = kind === 'drainout' ? outletHeight() : KINDS[kind].z;
  if (mode === '3d') { const f = surfaceAt(sp); return f && (f.box ? { p: { x: f.p[0], y: f.p[1], z: f.p[2] }, box: f.box } : { p: offSurface(f) }); }
  if (KINDS[kind].load && plan) { const p = turn(snap(turn(wp), null).p), z = d ? d.z : usual, b = boxesInPlan(p, z)[0]; return { p: { x: p.x, y: p.y, z }, ...(b && z >= b.z0 && z <= b.z1 ? { box: b } : {}) }; }
  const q = caught(wp, null);
  if (plan) {
    const z = d ? d.z : usual === null ? ceilingAt(q) : usual, b = boxesInPlan(wp, z)[0]; if (!b || z < b.z0 || z > b.z1) return { p: { ...q, z } };
    const side = [['x', b.x], ['x', b.x + b.w], ['y', b.y], ['y', b.y + b.d]].sort((s, t) => Math.abs(s[1] - wp[s[0]]) - Math.abs(t[1] - wp[t[0]]))[0];
    return { p: { ...wp, z, ...(Math.abs(side[1] - wp[side[0]]) * view.scale <= 12 ? { [side[0]]: side[1] } : {}) }, box: b };
  }
  const b = boxesInSide(wp)[0], hv = across(), dir = ELEV[mode].dir; if (!b) { const { face, ...p } = farSide(q.x, 0 - q.y); return { p }; }
  return { p: { x: hv.x ? wp.x * hv.x : dir.x > 0 ? b.x : b.x + b.w, y: hv.y ? wp.x * hv.y : dir.y > 0 ? b.y : b.y + b.d, z: -wp.y }, box: b };   // the side of the box you look at
}
function inPipe(sp, { lines, inline }) {
  const suit = w => isPipe(w) && lines.includes(w.sys); let best = null, d = 10;
  for (const { w, q } of drawnWires()) if (suit(w)) for (const end of [0, 1]) { const n = end ? q.length - 1 : 0, e = q[n] ? Math.hypot(q[n].x - sp.x, q[n].y - sp.y) : Infinity; if (!w[end ? 'b' : 'a'] && e <= d) { d = e; best = { p: { ...wirePts(w)[n] }, loose: { w, end } }; } }
  if (best || !inline) return best;
  const near = wireAt(sp, 8); return near && suit(near.w) ? { p: spotAt(wirePts(near.w), near), cut: { w: near.w, i: near.i, t: near.t } } : null;
}
export function clickWiring(sp, free = false) {
  if (wiring.kind === 'zone') { toast('Switch to Plan or Bottom to mark where nobody may drill'); return; }
  const kind = adds();
  if (kind) {
    const f = placeFor(sp, kind); if (!f) { toast('Click on something in the drawing'); return; }
    snapshot(); const D = S.devices = S.devices || [], o = { id: uid(), kind, n: nextNumber(D.filter(q => q.kind === kind)), x: f.p.x, y: f.p.y, z: f.p.z, ...(f.box ? { on: f.box.id } : {}) };
    D.push(o); if (f.cut) cutIn(f.cut, o); if (f.loose) f.loose.w[f.loose.end ? 'b' : 'a'] = linkTo('dev', o);
    setSel([{ type: 'dev', id: o.id }]); after(); return;
  }
  const d = wiring.draft, from = d && d.at[d.at.length - 1], o = land(sp, { from, free }); if (!o) { toast('Click on something in the drawing'); return; }
  const same = l => l && o.link && l.t === o.link.t && l.id === o.link.id;
  if (!d) {
    wiring.draft = { at: [o], ways: [], sp }; setSel([]); renderPanel();
  } else {
    if (d.at.length === 1 && same(from.link)) return;   // a double-click on the first item
    if (!o.link && far(o.p, from.p) < 0.05) { endWire(); return; }   // the same spot twice: it ends here
    d.at.push(o); d.ways.push(wayTo(from, o)); if (o.link) { endWire(); return; }
  }
  hoverWiring(sp, free); draw();
}
// The line is finished: on an item, or as a loose end (Enter, right-click, or the same spot twice).
export function endWire() {
  const d = wiring.draft; wiring.draft = null; wiring.over = null; if (!d) return;
  if (d.at.length > 1) {
    const a = d.at[0], b = d.at[d.at.length - 1], { sys } = wiring, wet = isPipe(wiring), k = wet ? 'pipes' : 'wires'; let pts = tidy(d.ways.flat());
    for (const [o, l, end] of [[a, b.link, 0], [b, a.link, 1]]) {   // how high it connects can depend on where the other end is
      if (!o.port) continue; const on = itemOf(o.link), p = portAt(on, o.p, sys, leaves(on, sys, kindAt(l), !end)); if (far(p, o.p) > 0.01) { o.link = linkTo('box', on, p); pts = rejoin(pts, end, p); }
    }
    snapshot(); const W = S[k] = S[k] || [], w = { id: uid(), n: nextNumber(wet ? W.filter(q => q.sys === sys) : W), sys, pts, ...(a.link ? { a: a.link } : {}), ...(b.link ? { b: b.link } : {}), ...(wet && wiring.sizes[sys] ? { size: wiring.sizes[sys] } : {}) };
    W.push(w); setSel([{ type: typeOf(w), id: w.id }]); after();
    if (!b.link && sys !== 'vent') toast('Ended here, not connected to anything. Drag its end onto an item to connect it.');
  }
  draw();
}
// Backspace: take back the last click. Returns false when no line is being drawn.
export function backWire() {
  const d = wiring.draft; if (!d) return false;
  if (d.at.length > 1) { d.at.pop(); d.ways.pop(); } else wiring.draft = null;
  hoverWiring(wiring.sp); draw(); return true;
}
// Esc: first let go of the line being drawn, then stop.
export function escWiring() { if (wiring.draft) { wiring.draft = null; hoverWiring(wiring.sp); draw(); } else setTool('select'); }
// One of the tools was turned on, or its choices changed: what it draws has to show. Each has its own choices, and wires, pipes
// and ducts each run where the last one of them ran.
const group = () => (tool === 'wire' ? 'wire' : wiring.sys === 'duct' ? 'duct' : 'pipe');
export function chooseWiring(change = {}) {
  if (wiring.of !== tool) { wiring.kept[wiring.of] = { kind: wiring.kind, sys: wiring.sys }; Object.assign(wiring, wiring.kept[tool], { of: tool, draft: null }); wiring.run = wiring.runs[group()]; }
  const was = group(); Object.assign(wiring, change); if (change.run) wiring.runs[group()] = change.run; else if (group() !== was) wiring.run = wiring.runs[group()];
  const l = change.sys && wiring.draft && wiring.draft.at[0].link, on = l && itemOf(l), wet = isPipe(wiring);
  if (!drawsLine() || (l && wet && (l.t === 'pipe' || !(l.t === 'dev' ? KINDS[on.kind].lines.includes(wiring.sys) : suits(on, wiring.sys))))) wiring.draft = null;   // what it started on is for something else
  if (wiring.kind !== 'zone') set.boxDraft(null); wiring.over = null;
  const e = wet ? water() : elec(); if (e.hide || e.off.includes(wiring.sys)) { (wet ? setWater : setElec)({ hide: false, off: e.off.filter(k => k !== wiring.sys) }); save(); }
}
// A rectangle was drawn over the floor (a and b: opposite corners, in the plan).
export function addZone(a, b) {
  snapshot(); const z = { id: uid(), x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), d: Math.abs(b.y - a.y) };
  (S.zones = S.zones || []).push(z); setSel([{ type: 'zone', id: z.id }]); after();
}
