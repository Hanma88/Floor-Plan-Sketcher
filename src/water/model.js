// Water and air: the pipes and ducts, what a box is for them, and their settings. They work like the wires in elec/: the same
// tool, links and devices. This file has what is different: their kinds and sizes, where on a box they connect, and that
// what water runs down by itself has to fall all the way.
// In the plan: S.pipes (only when there are any), and on a box `water`, `gal` (gallons) and `cfm` (how much air it blows).
import { S, tool, wiring } from '../state.js';
import { clamp } from '../geom.js';
import { boxName } from '../render/boxLook.js';
import { itemOf, jointOf, KINDS } from '../elec/model.js';
import { far, len, rejoin } from '../elec/route.js';
import { lowEnds } from './flow.js';
import { DRIP, gallons, outside, sizesOf, USUAL } from './sizes.js';
import { downhill, nearestOn } from './slope.js';

const has = (o, k) => (typeof k === 'string' || typeof k === 'number') && Object.prototype.hasOwnProperty.call(o, k);

// What is in them. tag: the letter in front of their numbers. about: what it is for. from: what one can start at, for the hint.
export const PIPES = {
  cold: { name: 'Cold', tag: 'C', sold: 'PEX pipe for cold water', about: 'Cold water, from the tank to the pump and the faucets', from: 'a tank, a pump, a sink' },
  hot: { name: 'Hot', tag: 'H', sold: 'PEX pipe for hot water', about: 'Hot water, from the heater to the faucets', from: 'a water heater, a sink, a shower' },
  drain: { name: 'Drain', tag: 'D', sold: 'drain pipe', about: 'Waste water. It gets its slope by itself', from: 'a sink, a shower, a tank' },
  fill: { name: 'Fill', tag: 'F', sold: 'fill hose', about: 'From a water inlet to the fresh water tank', from: 'a water inlet, a tank' },
  vent: { name: 'Vent', tag: 'V', sold: 'vent hose', about: 'Lets air in and out of a tank', from: 'a tank' },
  duct: { name: 'Air duct', tag: 'A', sold: 'air duct', about: 'Warm or cold air', from: 'an air conditioner, an air outlet' },
};
export const isPipe = w => has(PIPES, w.sys);
// What a box is, for water and air. lines: what goes to it.
const TAPS = ['cold', 'hot', 'drain'];
export const USES = {
  none: { name: 'Not for water or air', lines: [] },
  fresh: { name: 'Fresh water tank', lines: ['cold', 'fill', 'vent', 'drain'] },
  gray: { name: 'Gray water tank', lines: ['drain', 'vent'] },
  heater: { name: 'Water heater', lines: TAPS },
  sink: { name: 'Sink', lines: TAPS },
  shower: { name: 'Shower', lines: TAPS },
  washer: { name: 'Washer or dishwasher', lines: TAPS },
  use: { name: 'Something else with water', lines: TAPS },
  pump: { name: 'Water pump', lines: [...TAPS, 'fill'] },
  pass: { name: 'Water filter or manifold', lines: TAPS },
  air: { name: 'Air conditioner or heater', lines: ['duct', 'drain'] },
};
// Until it is chosen by hand, the box's name says it.
const BY_NAME = [['gray', /\b(gr[ae]y|waste|black)\b.*\b(tank|water)|\b(tank|water)\b.*\b(gr[ae]y|waste)\b|\bsump\b/i], ['heater', /water ?heater|hot ?water|\bboiler\b|tankless/i], ['fresh', /\bfresh ?(water|tank)|\btank\b.*\bfresh\b|\bpotable|\bdrinking water|\bwater (storage )?tank/i],
  ['washer', /washer|washing|dishwash/i], ['sink', /\bsink\b|\bbasin\b/i], ['shower', /shower|\bbath(tub|room)?\b/i], ['none', /condens|outdoor unit/i], ['air', /heat ?pump|mini.?split|air.?(con|handler)|\ba\/?c\b|furnace|\bheater\b|\bhvac\b/i], ['pump', /\bpump\b/i], ['pass', /\bfilter\b|manifold|accumulator|expansion tank/i], ['use', /toilet|ice ?maker|bidet/i]];
export const guessWater = b => (BY_NAME.find(([, re]) => re.test(boxName(b))) || [])[0] || null;
export const pipesAt = (t, id) => (S.pipes || []).filter(w => [w.a, w.b].some(l => l && l.t === t && l.id === id));
export const waterOf = b => (has(USES, b.water) ? b.water : guessWater(b) || (pipesAt('box', b.id).length ? 'use' : 'none'));
export const suits = (b, sys) => USES[waterOf(b)].lines.includes(sys);
export const isWet = d => !!KINDS[d.kind].lines;   // a device for water or air
export const hasWater = () => !!S.pipes || (S.devices || []).some(isWet);
// What a line's end is on: the kind of a device, what a box is, 'tee' on another line, or null.
export const kindAt = l => { const o = itemOf(l); return !o ? null : l.t === 'dev' ? o.kind : l.t === 'box' ? waterOf(o) : 'tee'; };
// What a tank holds: the maker's number when that was typed, else from the size of the box.
export const typedGallons = b => (Number.isFinite(b.gal) && b.gal > 0 ? b.gal : 0);
export const gallonsOf = b => typedGallons(b) || gallons(b.w, b.d, b.z1 - b.z0);

// ---- settings: S.settings.water, checked here because they come from plan files ----
// hide: all of it. off: the kinds that are hidden. slack: percent of extra length. fall: inches per foot. wrap: how thick the
// insulation around ducts is.
export const FALLS = [0.125, 0.25, 0.5];
export function water() {
  const e = S.settings.water || {}, num = (v, lo, hi, usual) => (Number.isFinite(v) && v >= lo && v <= hi ? v : usual);
  return { hide: e.hide === true, off: Array.isArray(e.off) ? e.off.filter(k => has(PIPES, k)) : [], slack: num(e.slack, 0, 100, 10), fall: FALLS.includes(e.fall) ? e.fall : 0.25, wrap: num(e.wrap, 0, 4, 1) };
}
export function setWater(change) { S.settings.water = { ...water(), ...change }; }

// ---- sizes ----
export const usualSize = w => (w.sys === 'drain' && [w.a, w.b].some(l => kindAt(l) === 'air') ? DRIP : USUAL[w.sys]);
export const sizeOf = w => (sizesOf(w.sys).includes(w.size) ? w.size : usualSize(w));
export const widthOf = w => outside(w.sys, sizeOf(w), water().wrap);
// From a wall, the floor or the ceiling to the middle of the pipe that is being drawn.
export const drawnGap = () => outside(wiring.sys, wiring.sizes[wiring.sys] || USUAL[wiring.sys], water().wrap) / 2;

// ---- where on a box a line connects when that is clicked in the plan, where heights can't be seen ----
const PASS = ['pump', 'valve', 'pass'];
// Does the water leave the box there? other: what the other end is on (see kindAt). first: the line was drawn from this box.
export function leaves(b, sys, other, first) {
  const u = waterOf(b); if (u === 'fresh') return sys !== 'cold' || other !== 'inlet';
  return u !== 'gray' || sys !== 'drain' || other === 'drainout' || (first && (other === null || PASS.includes(other)));
}
// from: where the line comes from. A click near a side means that side; one in the middle leaves it to the way there.
export function portAt(b, p, sys, out, from = null) {
  const h = b.z1 - b.z0, u = waterOf(b), low = Math.min(2, h / 4), top = h - low, tall = h > 14;   // a sink that isn't tall is only the bowl
  const z = { fresh: { cold: out ? low : top, drain: low, fill: top, vent: h }, gray: { drain: out ? low : top, vent: h }, heater: { cold: low, drain: low, hot: top }, sink: { cold: tall ? h - 4 : h, hot: tall ? h - 4 : h, drain: tall ? h - 8 : 0 }, shower: { cold: Math.min(42, h / 2), hot: Math.min(42, h / 2), drain: 0 }, air: { drain: low } }[u]?.[sys] ?? h / 2;
  const q = { x: clamp(p.x, b.x, b.x + b.w), y: clamp(p.y, b.y, b.y + b.d), z: b.z0 + z }; if (u === 'sink' || u === 'shower') return q;
  const sides = [['x', b.x], ['x', b.x + b.w], ['y', b.y], ['y', b.y + b.d]].map(([k, v]) => { const s = { ...q, [k]: v }; return { s, d: Math.abs(v - p[k]) + (from ? 0.35 * Math.hypot(s.x - from.x, s.y - from.y) : 0) }; });
  return sides.sort((s, t) => s.d - t.d)[0].s;
}

// How high a drain outlet goes when it is put in the plan: under the floor, and as low as the bottom of a gray water tank, or
// that couldn't run empty.
export const outletHeight = () => Math.min(KINDS.drainout.z, ...S.boxes.filter(b => waterOf(b) === 'gray').map(b => b.z0));

// ---- the way they really go ----
// S.pipes has every line as it was drawn, level and straight up and down. ways() has, for each id, { flat: that way now, when
// what it is on has moved; pts: with the slope of a drain; low: which end is the low one (drains and fill lines), gravity,
// pumped, gets (see flow.js); short, floor, spare (see slope.js) }.
const joined = (w, l) => { const o = itemOf(l); return !!o && (l.t !== 'pipe' || (o !== w && o.sys === w.sys)); };
// The lines of one kind and what they connect, as flow.js wants them: { lines, kinds: Map of a key to what that is, passes(key):
// does water go on through it }.
export function network(sys) {
  const kinds = new Map(), end = (w, l) => { if (!joined(w, l)) return {}; if (l.t === 'pipe') return { tee: l.id, s: nearestOn(itemOf(l).pts, l.p).s }; const on = `${l.t}:${l.id}`; kinds.set(on, kindAt(l)); return { on }; };
  const lines = (S.pipes || []).filter(w => w.sys === sys).map(w => ({ id: w.id, len: len(w.pts), z: [w.pts[0].z, w.pts[w.pts.length - 1].z], ends: [end(w, w.a), end(w, w.b)] }));
  return { lines, kinds, passes: k => PASS.includes(kinds.get(k)) };
}
const GOALS = { drain: { drainout: 0, gray: 1e5 }, fill: { fresh: 0 } };
function directions() {
  const out = new Map();
  for (const sys of Object.keys(GOALS)) {
    const { lines, kinds, passes } = network(sys), goal = GOALS[sys], isGoal = k => has(goal, kinds.get(k)), keys = [...kinds.keys()]; if (!lines.length) continue;
    const r = lowEnds(lines, { goals: new Map(keys.filter(isGoal).map(k => [k, goal[kinds.get(k)]])), sources: new Set(keys.filter(k => !isGoal(k) && !passes(k))), passes, rank: e => (e.tee ? 3 : !e.on ? 1 : isGoal(e.on) ? 4 : passes(e.on) ? 2 : 0), pushes: k => ['pump', 'washer'].includes(kinds.get(k)) });
    for (const [id, d] of r) out.set(id, d);
  }
  return out;
}
let last = { sig: [], map: new Map() };
function signature(P) {
  const e = water(), out = [e.fall, e.wrap];
  for (const w of P) {
    out.push(w.id, w.sys, w.size); for (const p of w.pts) out.push(p.x, p.y, p.z);
    for (const l of [w.a, w.b]) { const o = itemOf(l), q = l && (l.o || l.p); out.push(l ? l.id : null); if (q) out.push(q.x, q.y, q.z); if (o) out.push(o.kind, o.water, o.label, o.x, o.y, o.z, o.w, o.d, o.z0, o.z1); }
  }
  return out;
}
export function ways() {
  const P = S.pipes || [], sig = signature(P); if (last.sig.length === sig.length && last.of === S && sig.every((v, i) => v === last.sig[i])) return last.map;
  const D = directions(), fall = water().fall / 12, map = new Map(), busy = new Set();
  const make = w => {
    if (map.has(w.id)) return map.get(w.id);
    busy.add(w.id); let flat = w.pts;
    for (const [end, l] of [[0, w.a], [1, w.b]]) {
      if (!joined(w, l)) continue; const o = itemOf(l), p = l.t === 'pipe' ? nearestOn(busy.has(o.id) ? o.pts : make(o).pts, l.p).p : jointOf(l);   // busy: two that end on each other
      if (far(p, flat[end ? flat.length - 1 : 0]) > 1e-6) flat = rejoin(flat, end, p);
    }
    const d = D.get(w.id), r = { flat, pts: flat, low: null, gets: false, pumped: false, ...d, gravity: !!d && !d.pumped, short: 0, floor: false, spare: 0 };
    if (r.gravity) { const q = downhill(r.low ? flat : flat.slice().reverse(), fall, widthOf(w) / 2); Object.assign(r, q, { pts: r.low ? q.pts : q.pts.reverse() }); }
    busy.delete(w.id); map.set(w.id, r); return r;
  };
  for (const w of P) make(w);
  last = { sig, map, of: S }; return map;
}
// After every edit: each line keeps the way it has now, and an end stays where it was when what it was on is gone.
export function settlePipes() {
  const P = S.pipes || [], W = ways(), now = P.map(w => W.get(w.id).flat.map(p => ({ ...p })));
  P.forEach((w, i) => { w.pts = now[i]; [['a', 0], ['b', now[i].length - 1]].forEach(([k, e]) => { if (!joined(w, w[k])) delete w[k]; else if (w[k].t === 'pipe') w[k].p = { ...now[i][e] }; }); });
}

// ---- names, and what shows ----
export const pipeName = w => (typeof w.label === 'string' && w.label.trim()) || `${PIPES[w.sys].name} ${w.n}`;
export const pipeTag = w => PIPES[w.sys].tag + w.n;
export const pipesShown = () => { const e = water(); return e.hide ? [] : (S.pipes || []).filter(w => !e.off.includes(w.sys)); };
export const waterOn = () => !water().hide && (hasWater() || tool === 'pipe');
