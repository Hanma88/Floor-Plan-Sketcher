// Wiring: the wires, the devices on them (outlets, lights, switches, fuse panels) and the areas where nobody may drill
// through the floor. This file knows what they are, what a wire is connected to and which of them show. Pipes and ducts work
// the same way: what is only about them is in water/model.js, and "line" here means a wire or a pipe.
// In the plan: S.wires, S.devices and S.zones (each only when there are any), and on a box `role` and `watts`.
import { byId, mode, S } from '../state.js';
import { clamp } from '../geom.js';
import { boxName } from '../render/boxLook.js';
import { tidy as readable } from '../step/parts.js';
import { sizesOf } from '../water/sizes.js';
import { nearestOn } from '../water/slope.js';
import { isPipe, isWet, PIPES, pipeName, pipesAt, pipesShown, settlePipes, water, waterOn, ways } from '../water/model.js';
import { isLoad, loadSet } from '../load/model.js';
import { below, far, len, rejoin } from './route.js';

const has = (o, k) => (typeof k === 'string' || typeof k === 'number') && Object.prototype.hasOwnProperty.call(o, k);

// The kinds of power. volts: to work out the amps (for solar that is set in "All wiring"). Only what is in the same
// group may meet at a battery, a switch or a fuse panel.
export const SYS = {
  12: { name: '12 V', volts: 12, group: '12 V' },
  48: { name: '48 V', volts: 48, group: '48 V' },
  120: { name: '120 V', volts: 120, ac: true, group: 'AC' },
  240: { name: '240 V', volts: 240, ac: true, group: 'AC' },
  pv: { name: 'Solar', group: 'Solar' },
};
// The devices. z: how high they go when they are placed in the plan (null: against the ceiling). role: see load.js. Those for
// water and air have `lines`: the kinds of pipe that go to them. inline: they sit in a pipe. load: only a weight (load/model.js).
export const KINDS = {
  outlet: { name: 'Outlet', z: 18, role: 'load' },
  light: { name: 'Light', z: null, role: 'load' },
  switch: { name: 'Switch', z: 48, role: 'pass' },
  panel: { name: 'Fuse panel', z: 48, role: 'pass', panel: true },
  pump: { name: 'Water pump', z: 3, role: 'load', lines: ['cold', 'hot', 'drain', 'fill'], inline: true },
  valve: { name: 'Valve', z: 3, role: 'none', lines: ['cold', 'hot', 'drain', 'fill', 'vent'], inline: true },
  tap: { name: 'Faucet', z: 36, role: 'none', lines: ['cold', 'hot'] },
  inlet: { name: 'Water inlet', z: 36, role: 'none', lines: ['fill', 'cold', 'vent'] },
  drainout: { name: 'Drain outlet', z: -3, role: 'none', lines: ['drain', 'vent'] },
  register: { name: 'Air outlet', z: null, role: 'none', lines: ['duct'] },
  intake: { name: 'Air return', z: 12, role: 'none', lines: ['duct'] },
  load: { name: 'Weight', z: 24, role: 'none', load: true },
};
// What a box is, electrically. watts: what its number of watts means (none: it doesn't have one).
export const ROLES = {
  none: { name: 'Not electrical' },
  load: { name: 'Uses power', watts: 'Watts it uses' },
  battery: { name: 'Battery' },
  conv: { name: 'Inverter, converter or charger', watts: 'Watts it can deliver' },
  solar: { name: 'Solar panel', watts: 'Watts' },
  panel: { name: 'Fuse panel or bus bar', panel: true },
  supply: { name: 'Shore power or other supply' },
};
// Until it is chosen by hand, the box's name says it.
const BY_NAME = [['conv', /invert|convert|charg|mppt|controller|transformer|\bdc.?dc\b/i], ['panel', /fuse|breaker|bus ?bar|distribut|\b(ac|dc|sub|electric(al)?) ?panel\b/i], ['battery', /batter/i], ['solar', /solar/i], ['supply', /shore|alternator|generator|inlet/i],
  ['load', /fridge|refrigerat|freezer|microwave|heater|furnace|fan\b|pump|stove|cook ?top|\boven\b|induction|kettle|coffee|\btv\b|television|monitor|computer|router|mini.?split|air.?con|\ba\/?c\b|washer|dryer|compressor|stereo|\blights?\b|\blamps?\b/i]];
export const guessRole = b => (BY_NAME.find(([, re]) => re.test(boxName(b))) || [])[0] || null;
export const roleOf = b => (has(ROLES, b.role) ? b.role : guessRole(b) || (wiresAt('box', b.id).length ? 'load' : 'none'));
export const wattsOf = o => (Number.isFinite(o.watts) && o.watts > 0 ? o.watts : 0);

// ---- settings of the wiring: S.settings.elec, checked here because they come from plan files ----
// hide: all of it. off: kinds of power that are hidden. slack: percent of extra length. drop: the most voltage that may be
// lost, in percent. pv: the voltage of the solar panels.
export function elec() {
  const e = S.settings.elec || {}, num = (v, lo, hi, usual) => (Number.isFinite(v) && v >= lo && v <= hi ? v : usual);
  return { hide: e.hide === true, off: Array.isArray(e.off) ? e.off.filter(k => has(SYS, k)) : [], slack: num(e.slack, 0, 100, 10), drop: num(e.drop, 0.5, 20, 3), pv: num(e.pv, 5, 1000, 40) };
}
export function setElec(change) { S.settings.elec = { ...elec(), ...change }; }
export const voltsOf = sys => SYS[sys].volts || elec().pv;

// ---- what a line's end is on: { t: 'box' or 'dev', id, o: where on the box, from its x, y and bottom }. A pipe can also end on
// another pipe: { t: 'pipe', id, p: where it was on that; it keeps to the nearest spot } ----
export const itemOf = l => (l ? byId((l.t === 'box' ? S.boxes : l.t === 'pipe' ? S.pipes : S.devices) || [], l.id) || null : null);
export const linkTo = (t, o, p) => (t === 'dev' ? { t, id: o.id } : t === 'pipe' ? { t, id: o.id, p: { x: p.x, y: p.y, z: p.z } } : { t, id: o.id, o: { x: clamp(p.x - o.x, 0, o.w), y: clamp(p.y - o.y, 0, o.d), z: clamp(p.z - o.z0, 0, o.z1 - o.z0) } });
export function jointOf(l) {
  const o = itemOf(l); if (!o) return null; if (l.t === 'pipe') return nearestOn(wirePts(o), l.p).p;
  return l.t === 'dev' ? { x: o.x, y: o.y, z: o.z } : { x: o.x + clamp(l.o.x, 0, o.w), y: o.y + clamp(l.o.y, 0, o.d), z: o.z0 + clamp(l.o.z, 0, o.z1 - o.z0) };
}
export const wiresAt = (t, id) => (S.wires || []).filter(w => [w.a, w.b].some(l => l && l.t === t && l.id === id));
// The way a line goes now: when what it is on has moved, its ends follow. A drain has its slope.
export function wirePts(w) {
  if (isPipe(w)) return ways().get(w.id)?.pts || w.pts;
  let pts = w.pts;
  for (const [end, l] of [[0, w.a], [1, w.b]]) { const p = l && jointOf(l); if (p && far(p, pts[end ? pts.length - 1 : 0]) > 1e-6) pts = rejoin(pts, end, p); }
  return pts;
}
// The same without the slope: level and straight up and down.
export const flatPts = w => (isPipe(w) ? ways().get(w.id)?.flat || w.pts : wirePts(w));
// A device that was put on a box (`on`: the box's id) stays on it when the box moves or gets another size, on the side it is on.
// carried: per plan, where those boxes and devices were after the last edit. An opened or restored plan has none yet.
const carried = new WeakMap();
function carryDevices() {
  const old = carried.get(S), now = new Map();
  for (const d of S.devices || []) {
    const b = d.on && byId(S.boxes, d.on), was = old && old.get(d.id); if (!b) { delete d.on; continue; }
    const B = [b.x, b.y, b.z0, b.x + b.w, b.y + b.d, b.z1], P = ['x', 'y', 'z'];
    if (was && was.on === d.on && P.every((k, a) => was.p[a] === d[k]) && B.some((v, i) => v !== was.B[i])) P.forEach((k, a) => { const high = Math.abs(d[k] - was.B[a + 3]) < Math.abs(d[k] - was.B[a]); d[k] = clamp(d[k] + (high ? B[a + 3] - was.B[a + 3] : B[a] - was.B[a]), B[a], B[a + 3]); });
    if (P.some((k, a) => d[k] < B[a] - 1 || d[k] > B[a + 3] + 1)) { delete d.on; continue; }   // it was taken off
    now.set(d.id, { on: d.on, B, p: P.map(k => d[k]) });
  }
  carried.set(S, now);
}
// After every edit: lines keep the way they have now, and an end whose item is gone stays where it was.
export function settleWires() {
  carryDevices(); settlePipes();
  for (const w of S.wires || []) {
    w.pts = wirePts(w);
    for (const k of ['a', 'b']) if (w[k] && !itemOf(w[k])) delete w[k];
  }
  for (const k of ['wires', 'pipes']) if (S[k]) S[k] = S[k].filter(w => w.pts.length > 1 && (len(w.pts) > 0.01 || (w.a && w.b)));
  for (const k of ['wires', 'pipes', 'devices', 'zones']) if (S[k] && !S[k].length) delete S[k];
}
// What of the wiring and the pipes goes along when these items move: the lines and devices among them, devices on a box that
// moves, and lines that are on something that moves at both ends. points: where all of it is now. shift(x, y, z): puts it that
// far from there (from where it was at first, however often it is called).
export function riders(list) {
  const on = (t, id) => list.some(i => i.type === t && i.id === id), D = (S.devices || []).filter(d => on('dev', d.id) || (d.on && on('box', d.on))), W = [];
  const goes = l => on(l.t, l.id) || (l.t === 'dev' && D.some(d => d.id === l.id)) || (l.t === 'pipe' && W.some(w => w.id === l.id)), all = [...(S.wires || []), ...(S.pipes || [])];
  for (let n = -1; n !== W.length;) { n = W.length; for (const w of all) if (!W.includes(w) && (on(typeOf(w), w.id) || (w.a && w.b && goes(w.a) && goes(w.b)))) W.push(w); }   // again: a pipe can be on one that goes along
  const by = (p, x, y, z) => ({ x: p.x + x, y: p.y + y, z: p.z + z });
  const devs = D.map(d => ({ d, p: by(d, 0, 0, 0) })), wires = W.map(w => ({ w, pts: w.pts.map(p => by(p, 0, 0, 0)), tees: [w.a, w.b].filter(l => l && l.t === 'pipe').map(l => ({ l, p: l.p })) }));
  return { devs, wires, points: [...devs.map(q => q.p), ...wires.flatMap(q => q.pts)], shift(x, y, z = 0) { for (const q of devs) Object.assign(q.d, by(q.p, x, y, z)); for (const q of wires) { q.w.pts = q.pts.map(p => by(p, x, y, z)); for (const { l, p } of q.tees) l.p = by(p, x, y, z); } } };
}

// ---- names ----
export const typeOf = w => (isPipe(w) ? 'pipe' : 'wire');   // as in a selection
export const nextNumber = L => Math.max(0, ...(L || []).map(o => o.n)) + 1;
const own = o => (typeof o.label === 'string' ? o.label.trim() : '');
export const wireName = w => own(w) || `Wire ${w.n}`;
export const lineName = w => (isPipe(w) ? pipeName(w) : wireName(w));
export const deviceName = d => own(d) || `${KINDS[d.kind].name} ${d.n}`;
export const zoneName = z => own(z) || 'Don\'t drill';
export function linkName(l) { const o = itemOf(l); return !o ? 'Loose end' : l.t === 'dev' ? deviceName(o) : l.t === 'pipe' ? pipeName(o) : boxName(o) || (o.name ? readable(o.name) : 'Box without a name'); }

// ---- what shows ----
export const wiresShown = () => { const e = elec(); return e.hide ? [] : (S.wires || []).filter(w => !e.off.includes(w.sys)); };
export const linesShown = () => [...pipesShown(), ...wiresShown()];
// A device is hidden with its group (wiring, water and air, or weight), and when all of its lines are.
export function devicesShown() {
  const e = elec(), u = water(), on = (s, L) => !s.hide && (!L.length || L.some(w => !s.off.includes(w.sys)));
  return (S.devices || []).filter(d => { if (isLoad(d)) return !loadSet().hide; const W = wiresAt('dev', d.id); return isWet(d) ? on(u, pipesAt('dev', d.id)) || (W.length > 0 && on(e, W)) : on(e, W); });
}
export const zonesShown = () => (elec().hide && !waterOn() ? [] : S.zones || []);
export const zonesHere = () => (mode === 'plan' || mode === 'bottom' ? zonesShown() : []);   // where they can be drawn and changed: the floor from above, and from below
export const wiringSpots = () => [...linesShown().flatMap(wirePts), ...devicesShown()];
// Does a line go below the floor where that is not allowed? r: half of how thick it is.
export const drills = (pts, r = 0) => (S.zones || []).some(z => below(pts, { x: z.x - r, y: z.y - r, w: z.w + 2 * r, d: z.d + 2 * r }));

// ---- from a plan file, where anything can be wrong ----
const num = v => Number.isFinite(v) && Math.abs(v) < 1e6;
const point = p => (p && num(p.x) && num(p.y) && num(p.z) ? { x: p.x, y: p.y, z: p.z } : null);
const more = o => ({ ...(typeof o.label === 'string' && o.label.trim() ? { label: o.label.slice(0, 60) } : {}), ...(wattsOf(o) ? { watts: o.watts } : {}) });
const link = l => (!l || typeof l.id !== 'string' ? null : l.t === 'dev' ? { t: 'dev', id: l.id } : l.t === 'box' && point(l.o) ? { t: 'box', id: l.id, o: point(l.o) } : l.t === 'pipe' && point(l.p) ? { t: 'pipe', id: l.id, p: point(l.p) } : null);
function list(a, make, same = () => true) {
  const out = [], ids = new Set();
  for (const o of Array.isArray(a) ? a : []) {
    const v = o && typeof o === 'object' && typeof o.id === 'string' && !ids.has(o.id) && make(o); if (!v) continue;
    const like = out.filter(q => same(q, v)); if ('n' in v && (!Number.isInteger(v.n) || v.n < 1 || like.some(q => q.n === v.n))) v.n = nextNumber(like);
    ids.add(o.id); out.push(v);
  }
  return out;
}
export function elecFrom(o) {
  const line = (w, also) => {
    const pts = Array.isArray(w.pts) ? w.pts.map(point) : [], [a, b] = [w.a, w.b].map(link).map(l => (l && l.t === 'pipe' && !isPipe(w) ? null : l)); if (pts.length < 2 || pts.some(p => !p)) return null;
    return { id: w.id, n: w.n, sys: String(w.sys), pts, ...(a ? { a } : {}), ...(b ? { b } : {}), ...also };
  };
  const all = {
    wires: list(o.wires, w => (has(SYS, w.sys) ? line(w, { ...more(w), ...(typeof w.gauge === 'string' ? { gauge: w.gauge } : {}) }) : null)),
    pipes: list(o.pipes, w => (has(PIPES, w.sys) ? line(w, { ...more({ label: w.label }), ...(sizesOf(w.sys).includes(w.size) ? { size: w.size } : {}) }) : null), (p, q) => p.sys === q.sys),
    devices: list(o.devices, d => (has(KINDS, d.kind) && point(d) ? { id: d.id, kind: d.kind, n: d.n, ...point(d), ...(typeof d.on === 'string' ? { on: d.on } : {}), ...more(d), ...(num(d.lbs) ? { lbs: d.lbs } : {}) } : null), (p, q) => p.kind === q.kind),
    zones: list(o.zones, z => (num(z.x) && num(z.y) && num(z.w) && num(z.d) && z.w > 0 && z.d > 0 ? { id: z.id, x: z.x, y: z.y, w: z.w, d: z.d, ...(typeof z.label === 'string' && z.label.trim() ? { label: z.label.slice(0, 60) } : {}) } : null)),
  };
  return Object.fromEntries(Object.entries(all).filter(([, L]) => L.length));
}
