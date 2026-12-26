// Weight: what everything weighs that goes into the vehicle, what the vehicle weighs itself and may weigh, where its axles are, and
// what then stands on each of them. The arithmetic is in balance.js. None of the results are saved in the plan.
// In the plan: `lbs` (pounds) on a box, a door or window, a wall, a device, and on what was taken out of a model (`removed`); and S.load,
// the vehicle (see below).
import { byId, S } from '../state.js';
import { fmt } from '../units.js';
import { toward } from '../sides.js';
import { openingMid } from '../model/openings.js';
import { wallU, wh } from '../model/walls.js';
import { boxName } from '../render/boxLook.js';
import { allParts, partsBox, removedOf } from '../step/store.js';
import { circuits } from '../elec/circuits.js';
import { deviceName, KINDS, linkName, SYS } from '../elec/model.js';
import { copper } from '../elec/size.js';
import { frame } from '../elec/surface.js';
import { fittings, isTank, plumbing } from '../water/check.js';
import { perFoot } from '../water/sizes.js';
import { emptyOne, lbsText, madeWeight, onAxles, onSides, onWheels, sum } from './balance.js';

const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k), within = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? v : null);
export const MOST = 1e5;

// ---- the weight of one thing ----
// A weight that was put in by itself: people, clothes, tools, or with a minus something that was taken out of the vehicle.
export const isLoad = d => !!KINDS[d.kind].load;
export const lbsOf = (o, least = 0) => within(o.lbs, least, MOST);   // what was typed, or null
export const devLbs = d => lbsOf(d, isLoad(d) ? -MOST : 0);
// The boxes of a plan file. One whose weight was still worked out from its size keeps it, as if it had been typed.
export const boxesFrom = boxes => boxes.map(b => {
  if (!('made' in b)) return b;
  const { made, ...r } = b, v = lbsOf(b) ?? lbsOf({ lbs: madeWeight(made, b.w, b.d, b.z1 - b.z0) }); if (v !== null) r.lbs = v; return r;
});

// ---- settings: S.settings.load, checked here because they come from plan files ----
// tanks: how full they are (see waterStates). hide: the axles and the balance in the drawing. tags: weights at the names in the drawing.
const STATES = { fresh: 'Fresh full, gray empty', gray: 'Fresh empty, gray full', full: 'Both full', empty: 'Both empty' };
export function loadSet() { const e = S.settings.load || {}; return { tanks: has(STATES, e.tanks) ? e.tanks : 'fresh', hide: e.hide === true, tags: e.tags === true }; }
export function setLoad(change) { S.settings.load = { ...loadSet(), ...change }; }
// The ways the tanks can be filled, as { state: text }, or null without tanks. With one kind of tank it is only full or empty.
export function waterStates() {
  const T = fittings().filter(q => isTank(q.use)), [f, g] = ['fresh', 'gray'].map(u => T.some(t => t.use === u));
  return f && g ? STATES : f ? { fresh: 'Full', empty: 'Empty' } : g ? { gray: 'Full', empty: 'Empty' } : null;
}
export function tanksNow() { const t = loadSet().tanks, all = waterStates(); return !all || t in all ? t : t === 'full' ? Object.keys(all)[0] : 'empty'; }

// ---- the vehicle: S.load ----
// front, rear: what stands on each axle when it is empty, or `empty`: only both together. gross: what it may weigh altogether, and maxFront
// and maxRear: what may stand on each axle. track: from the left to the right wheels. axles: { a: the axis of the plan they are apart
// along, p: where the two are on that, z: how high the middle of the wheels is }.
const AMOUNTS = ['front', 'rear', 'empty', 'gross', 'maxFront', 'maxRear'];
export const LEAST = 24;   // how far apart axles are at least, in inches
export function loadFrom(o) {   // from a plan file, where anything can be wrong
  const v = o.load && typeof o.load === 'object' ? o.load : {}, x = v.axles, out = {};
  for (const k of AMOUNTS) if (within(v[k], 1, MOST)) out[k] = v[k];
  if (within(v.track, 12, 240)) out.track = v.track;
  if (x && (x.a === 'x' || x.a === 'y') && Array.isArray(x.p) && x.p.length === 2 && x.p.every(p => within(p, -1e6, 1e6) !== null) && Math.abs(x.p[0] - x.p[1]) >= LEAST) out.axles = { a: x.a, p: [...x.p], z: within(x.z, -1000, 1000) ?? 0 };
  return Object.keys(out).length ? { load: out } : {};
}
// What it weighs empty, or null. split: whether it is known for each axle.
export function emptyWeight() { const v = S.load || {}, split = !!(v.front && v.rear); return { split, lbs: split ? v.front + v.rear : v.empty || null }; }

// What everything stands in: all of the model, also what is hidden or was taken out of it (so that doesn't move the middle), or the walls.
let hull = { key: '', at: null };
export function body() {
  const m = allParts(); if (!m) return frame(); if (hull.key === m.key) return hull.at;
  const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const { bb } of m.items) { b[0] = Math.min(b[0], bb[0]); b[1] = Math.min(b[1], bb[1]); b[2] = Math.max(b[2], bb[3]); b[3] = Math.max(b[3], bb[4]); }
  hull = { key: m.key, at: { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, w: b[2] - b[0], d: b[3] - b[1] } }; return hull.at;
}
// Where the axles are: { a (the axis of the plan from front to back), s (1: the front is where that is larger, or -1), front, rear (on that axis),
// base (how far apart), z (the middle of the wheels), across (the other axis), r (which way is right on it), mid (halfway between the
// wheels), track }. null when they aren't set, or when they don't go from the side named
// Front to the one named Back (any more). The front axle is the one nearer to the front, so naming the sides again turns them around.
export function axles() {
  const x = S.load && S.load.axles, b = x && body(), F = toward('front'), R = toward('right'); if (!b || x.a !== F.a) return null;
  const [front, rear] = [...x.p].sort((p, q) => F.s * (q - p));
  return { a: x.a, s: F.s, front, rear, base: Math.abs(front - rear), z: x.z, across: R.a, r: R.s, mid: b[R.a], track: S.load.track || usualTrack(b) };
}
// How far apart the left and right wheels usually are, for a vehicle that wide: nearly always about that.
export const usualTrack = b => Math.round((toward('right').a === 'x' ? b.w : b.d) * 0.85 * 2) / 2;
// Where the vehicle starts at the front, on the axis of the plan from front to back.
export const frontEdge = b => { const F = toward('front'); return b[F.a] + F.s * (F.a === 'x' ? b.w : b.d) / 2; };
export const axlesAskew = () => !!(S.load && S.load.axles && S.load.axles.a !== toward('front').a);
// The spot of the plan that is so far behind the front axle and so far right of the middle.
export const spotOf = (X, back, right) => ({ [X.a]: X.front - X.s * back, [X.across]: X.mid + X.r * right });

// How much of a weight at p stands on each axle and on each side: { front, rear, left, right }.
export const standing = (X, lbs, p) => ({ ...onAxles({ lbs, back: lbs * (X.front - p[X.a]) * X.s }, X.base), ...onSides({ lbs, right: lbs * (p[X.across] - X.mid) * X.r }, X.track) });

// ---- everything that has a weight, or could have one ----
// The water in the tanks. Gray water was fresh before, so there is never more of it than that.
function waterIn(state) {
  const T = plumbing().tanks, fits = t => t.usable ?? t.gallons, all = use => T.filter(t => t.use === use).reduce((n, t) => n + fits(t), 0), fresh = all('fresh'), gray = all('gray');
  const part = t => (state === 'full' || t.use === state ? (t.use === 'gray' ? fits(t) / t.gallons * (state === 'gray' && fresh ? Math.min(1, fresh / gray) : 1) : 1) : 0);
  return T.filter(t => t.gallons > 0 && part(t) > 0).map(t => ({ t, part: part(t), lbs: t.pounds * part(t) }));
}
// The copper of the wires (two for direct current, three for AC), and the pipes with the water in them: { lbs, p (their middle) }.
function linesWeight() {
  let lbs = 0; const p = { x: 0, y: 0, z: 0 };
  const add = (pts, w) => { let L = 0; const m = { x: 0, y: 0, z: 0 }; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z); L += l; for (const k in m) m[k] += (a[k] + b[k]) / 2 * l; } if (L && w) { lbs += w; for (const k in p) p[k] += m[k] / L * w; } };
  for (const r of circuits().values()) add(r.pts, copper(r.size && r.size.use ? r.size.use : r.w.gauge) * r.feet * (SYS[r.w.sys].ac ? 3 : 2));
  for (const r of plumbing().lines.values()) add(r.pts, perFoot(r.w.sys, r.size) * r.feet);
  for (const k in p) p[k] /= lbs || 1; return { lbs, p };
}
const middle = b => ({ x: b.x + b.w / 2, y: b.y + b.d / 2, z: (b.z0 + b.z1) / 2 });
// All of it: { kind, o (the box and so on), item (its place in a selection, or null), name, lbs (null: not known; what was taken out has a minus),
// must (it still has to get one), about (worked out, not typed), p (its middle) }. kinds: box, open, wall, dev, out (taken out of the
// model; also src and k, its place there), lines, and water.
const thing = (kind, o, item, name, lbs, p, more) => ({ kind, o, item, name, lbs, p, must: false, about: false, ...more });
const waterThings = state => waterIn(state).map(({ t, part, lbs }) => thing('water', t.b, { type: 'box', id: t.b.id }, `Water in ${t.name}`, lbs, { ...middle(t.b), z: t.b.z0 + (t.b.z1 - t.b.z0) * part / 2 }, { about: true, gallons: t.gallons * part }));
function dryThings() {
  const out = [], put = (...a) => out.push(thing(...a));
  for (const b of S.boxes) {   // a box that was made from a part of the model is in the weight of the vehicle already
    const lbs = lbsOf(b), own = !b.name || !!boxName(b); if (lbs !== null || own) put('box', b, { type: 'box', id: b.id }, linkName({ t: 'box', id: b.id }), lbs, middle(b), { must: !b.name });
  }
  for (const d of S.devices || []) { const lbs = devLbs(d); if (lbs !== null || isLoad(d)) put('dev', d, { type: 'dev', id: d.id }, deviceName(d), lbs, { x: d.x, y: d.y, z: d.z }, { must: isLoad(d) }); }
  for (const o of S.openings) { const w = byId(S.walls, o.wallId), m = w && !w.invis && openingMid(o); if (m) put('open', o, { type: 'open', id: o.id }, `${o.kind === 'window' ? 'Window' : 'Door'}, ${fmt(o.width)} wide`, lbsOf(o), { ...m, z: (o.sill + o.head) / 2 }); }
  for (const w of S.walls) { const lbs = lbsOf(w); if (lbs !== null) put('wall', w, { type: 'wall', id: w.id }, `Wall, ${fmt(wallU(w).L)} long`, lbs, { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2, z: ((w.z0 || 0) + wh(w)) / 2 }); }
  const L = linesWeight(); if (L.lbs >= 0.5) put('lines', null, null, 'Wires and pipes', L.lbs, L.p, { about: true });
  const all = body(); (S.underlay ? S.underlay.sources : []).forEach((s, src) => removedOf(s).forEach((r, k) => {
    const lbs = lbsOf(r), b = partsBox(s, r.i), p = b ? { x: (b[0] + b[3]) / 2, y: (b[1] + b[4]) / 2, z: (b[2] + b[5]) / 2 } : { x: all ? all.x : 0, y: all ? all.y : 0, z: 0 };
    put('out', r, null, String(r.n || 'Part'), lbs === null ? null : -lbs, p, { src, k });
  }));
  return out;
}

// ---- what it adds up to ----
const ENDS = ['front', 'rear'], SIDES = ['left', 'right'], OTHER = { front: 'back', rear: 'front', left: 'right', right: 'left' };
export const WHEELS = ENDS.flatMap(e => SIDES.map(s => `${e} ${s}`));   // in the order of onWheels
// The limits that are passed: { id, over (by how much), t }.
function passed({ total, stands, wheels }) {
  const V = S.load || {}, out = [], max = { front: V.maxFront, rear: V.maxRear };
  if (total !== null && V.gross && total > V.gross + 0.5) out.push({ id: 'gross', over: total - V.gross, t: `Altogether it weighs ${lbsText(total - V.gross)} more than the ${lbsText(V.gross)} it may` });
  if (stands) for (const e of ENDS) {
    if (!max[e]) continue; const by = stands[e] - max[e];
    if (by > 0.5) { out.push({ id: e, over: by, t: `The ${e} axle carries ${lbsText(by)} more than the ${lbsText(max[e])} it may. Move something heavy toward the ${OTHER[e]}` }); continue; }
    WHEELS.forEach((n, i) => { const [end, side] = n.split(' '), w = wheels[i]; if (end === e && w > max[e] / 2 + 0.5) out.push({ id: n, over: w - max[e] / 2, t: `The ${n} wheel carries ${lbsText(w)}. Half of what its axle may carry is ${lbsText(max[e] / 2)}. Move something heavy to the ${OTHER[side]} side` }); });
  }
  return out;
}
const WHEN = { fresh: 'With the fresh water full', gray: 'With the fresh water used and the gray tank full', empty: 'With empty tanks' };
function addUp(state, dry) {
  const X = axles(), E = emptyWeight(), all = [...dry, ...waterThings(state)], known = all.filter(t => t.lbs), V = S.load || {};
  const L = known.map(t => ({ lbs: t.lbs, back: X ? (X.front - t.p[X.a]) * X.s : 0, right: X ? (t.p[X.across] - X.mid) * X.r : 0, up: t.p.z })), added = sum(L), total = E.lbs === null ? null : E.lbs + added.lbs;
  const both = X && E.split ? sum([emptyOne(V.front, V.rear, X.base), ...L]) : null, m = both || added, r = { all, total, empty: E.lbs, X, added: added.lbs, water: known.filter(t => t.kind === 'water').reduce((n, t) => n + t.lbs, 0) };
  r.puts = X && added.lbs ? onAxles(added, X.base) : null;          // what the build puts on each axle
  r.stands = both && onAxles(both, X.base);                         // what stands on each axle, with the vehicle
  r.sides = X && (total !== null || added.lbs) ? onSides({ lbs: total ?? added.lbs, right: added.right }, X.track) : null;   // on the wheels of each side (the empty vehicle: half and half)
  r.wheels = both && onWheels(both, X.base, X.track);
  r.at = X && m.lbs > 1 ? spotOf(X, m.back / m.lbs, m.right / m.lbs) : null;   // where it balances: all of it, or only what goes in
  r.whole = !!both; r.up = added.lbs > 1 ? added.up / added.lbs : null;       // the height of the middle of what goes in
  r.over = passed(r); return r;
}
// What there is to say about the weight now. Besides the above: missing (things that still have to get a weight), left (what can still go in),
// look: what needs a look, the worst first: [{ t, bad }].
export function weights() {
  const now = tanksNow(), states = waterStates(), dry = dryThings(), r = addUp(now, dry), V = S.load || {}, look = r.over.map(o => ({ t: o.t, bad: true }));
  // On a trip the water is used up and becomes gray water: that has to be all right too.
  for (const s of !states ? [] : states === STATES ? ['fresh', 'gray'] : Object.keys(states)) if (s !== now) for (const o of addUp(s, dry).over) if (!r.over.some(q => q.id === o.id)) look.push({ t: `${s === 'gray' && !states.fresh ? 'With the gray tank full' : WHEN[s]}: ${o.t[0].toLowerCase()}${o.t.slice(1)}`, bad: true });
  if (r.sides && r.total) for (const s of SIDES) { const k = r.sides[s] / r.total; if (k > 0.52) look.push({ t: `${Math.round(k * 100)}% of the weight is on the ${s} side. Keep the two sides closer to even`, bad: false }); }
  return { ...r, missing: r.all.filter(t => t.must && t.lbs === null), left: r.total !== null && V.gross ? V.gross - r.total : null, look, state: now, states };
}
// Is there anything about weight in the plan? Then "Total weight" shows on the right side. With an imported model it always does.
export const hasWeights = () => !!(S.underlay || S.load || (S.devices || []).some(d => isLoad(d) || devLbs(d) !== null) || [...S.boxes, ...S.walls, ...S.openings].some(o => lbsOf(o) !== null));
// What is written at a device or a box in the drawing: its weight, when that is switched on (always at one that was put in by itself), or ''.
export const devTag = d => { const v = loadSet().tags || isLoad(d) ? devLbs(d) : null; return v === null ? '' : lbsText(v); };
// The name of a box with that.
export const boxTag = b => { const v = loadSet().tags ? lbsOf(b) : null; return [boxName(b), v === null ? '' : lbsText(v)].filter(Boolean).join(' · '); };
