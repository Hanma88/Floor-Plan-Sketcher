// What every wire carries and what size it needs, worked out from what it connects. Nothing of this is saved in the plan:
// it follows from the wires, the devices and boxes with their watts, and the settings.
import { S } from '../state.js';
import { drills, elec, itemOf, KINDS, linkName, ROLES, roleOf, SYS, voltsOf, wattsOf, wireName, wirePts } from './model.js';
import { len, legsOf, shared } from './route.js';
import { fuses, loads } from './load.js';
import { GAUGES, sizeWire } from './size.js';

const TOGETHER = 24;   // wires that run side by side for longer than this (inches) keep each other warm
const keyOf = l => (itemOf(l) ? l.t + ':' + l.id : null), list = L => (L.length < 3 ? L.join(' and ') : `${L.slice(0, -1).join(', ')} and ${L[L.length - 1]}`);

let last = { key: '', map: new Map() };
// For each wire id: { w, pts, inches (measured), feet (with slack), beside (how many others run along with it), volts, load
// (from load.js), size (from size.js, null without a load), total (voltage lost from the supply to its far end, in
// percent), from and to (its ends, the supply first, as { link, name }), guard (its fuse: { at: the name of where that is, or
// on: the wire that has it }), drills, notes: [{ t, bad }], bad }.
export function circuits() {
  const W = S.wires || [], e = elec(); if (!W.length) return new Map();
  const key = JSON.stringify([W, S.devices, S.zones, S.boxes, S.settings.elec]); if (last.key === key) return last.map;

  const nodes = new Map();   // what the wires are on
  for (const w of W) for (const l of [w.a, w.b]) {
    const o = itemOf(l), k = keyOf(l); if (!o || nodes.has(k)) continue;
    const role = l.t === 'dev' ? KINDS[o.kind].role : roleOf(o), panel = l.t === 'dev' ? !!KINDS[o.kind].panel : !!ROLES[role].panel;
    nodes.set(k, { name: linkName(l), role: role === 'panel' ? 'pass' : role, watts: wattsOf(o), panel });
  }
  const ends = W.map(w => ({ id: w.id, sys: w.sys, a: keyOf(w.a), b: keyOf(w.b), watts: wattsOf(w) })), load = loads(nodes, ends), fuse = fuses(nodes, ends, load), endsOf = new Map(ends.map(x => [x.id, x]));
  const way = new Map(W.map(w => { const pts = wirePts(w), inches = len(pts); return [w.id, { pts, inches, feet: inches * (1 + e.slack / 100) / 12, legs: legsOf(pts) }]; }));

  // Wires in a row at one voltage lose it together. Each is sized for the longest whole way it is part of, so that the
  // sum stays within the limit.
  const supply = w => endsOf.get(w.id)[load.get(w.id).feed < 0 ? 'b' : 'a'], other = w => endsOf.get(w.id)[load.get(w.id).feed < 0 ? 'a' : 'b'];
  const goesOn = (k, sys) => { const n = k && nodes.get(k); return !!n && (n.role === 'pass' || n.role === 'load' || (sys === 'pv' && n.role === 'solar')); };
  const longest = (w, up, of, seen = new Set([w.id])) => {   // the most of `of` over the wires that come before (up) or after this one
    const k = up ? supply(w) : other(w); if (!load.get(w.id).feed || !goesOn(k, w.sys)) return 0; let most = 0;
    for (const x of W) if (!seen.has(x.id) && x.sys === w.sys && load.get(x.id).feed && (up ? other(x) : supply(x)) === k) most = Math.max(most, of(x) + longest(x, up, of, new Set([...seen, x.id])));
    return most;
  };
  const feet = w => way.get(w.id).feet, map = new Map(), first = W.filter(w => !fuse.get(w.id).on);   // those with a fuse of their own come first
  for (const w of [...first, ...W.filter(w => !first.includes(w))]) {
    const g = way.get(w.id), l = load.get(w.id), volts = voltsOf(w.sys), beside = W.filter(x => x !== w && shared(g.legs, way.get(x.id).legs) > TOGETHER).length;
    const size = l.watts > 0 ? sizeWire({ watts: l.watts, volts, ac: !!SYS[w.sys].ac, solar: w.sys === 'pv', feet: g.feet, reach: longest(w, true, feet) + g.feet + longest(w, false, feet), circuits: 1 + beside, maxDrop: e.drop, behind: map.get(fuse.get(w.id).on)?.size?.fuse || 0, chosen: GAUGES.includes(w.gauge) ? w.gauge : null }) : null;
    const [p, q] = l.feed < 0 ? [w.b, w.a] : [w.a, w.b], end = k => ({ link: k || null, name: linkName(k) });
    const f = fuse.get(w.id), guard = f.on ? { on: W.find(x => x.id === f.on) } : { at: f.end ? linkName(f.end > 0 ? w.a : w.b) : w.sys === 'pv' ? 'the controller' : 'the supply' };
    map.set(w.id, { w, ...g, volts, load: l, beside, size, from: end(p), to: end(q), guard, drills: drills(g.pts), notes: [] });
  }
  for (const r of map.values()) { const own = x => map.get(x.id).size?.drop || 0; r.total = r.size && r.size.drop !== null ? r.size.drop + longest(r.w, true, own) : null; }

  // What needs a look.
  const groups = new Map(); for (const w of W) for (const k of new Set([keyOf(w.a), keyOf(w.b)])) if (k) groups.set(k, (groups.get(k) || new Set()).add(SYS[w.sys].group));
  for (const r of map.values()) {
    const { w, load: l, size: z } = r, note = (t, bad = false) => r.notes.push({ t, bad });
    if (r.drills) note('Goes below the floor in a “Don’t drill” area', true);
    for (const k of new Set([keyOf(w.a), keyOf(w.b)])) {
      const n = k && nodes.get(k), G = k && groups.get(k); if (!n) continue;
      if (G.size > 1 && (n.role === 'battery' || n.role === 'pass' || k.startsWith('dev:'))) note(`${list([...G])} meet at ${n.name}`, true);
      if (n.role === 'none') note(k.startsWith('dev:') ? `${n.name} doesn’t need power` : `${n.name} is set to “not electrical”`);
    }
    if (z && z.gauge === null) note(z.because === 'load' ? 'Too much for one wire. Split the load, or use a higher voltage' : 'Too long for this load: every wire size loses too much voltage. Use a higher voltage or a shorter way', true);
    else if (z && z.weak) note(`${z.use} AWG is too thin. It needs ${z.gauge} AWG`, true);
    if (l.asks) note(`Up to ${Math.round(l.asks).toLocaleString()} W is asked for here, but only ${Math.round(l.watts).toLocaleString()} W can come through`, true);
    if (!w.a || !w.b) note(!w.a && !w.b ? 'Neither end is connected' : 'One end isn’t connected to anything');
    else if (!l.fed) note(w.sys === 'pv' ? 'No solar panel on it yet' : 'Not connected to a battery or other supply yet');
    if (l.needs.length) { const N = [...l.needs].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); note(`Add the watts of ${list(N.length > 4 ? [...N.slice(0, 3), `${N.length - 3} more`] : N)}`); }
    r.bad = r.notes.some(n => n.bad);
  }
  last = { key, map }; return map;
}

// ---- as text ----
export const wattsText = W => `${Math.round(W).toLocaleString()} W`;
export const ampsText = A => `${A < 10 ? Math.round(A * 10) / 10 : Math.round(A)} A`;
export const feetText = f => `${f < 10 ? Math.ceil(f * 2) / 2 : Math.ceil(f)}'`;
export const fuseWord = r => (SYS[r.w.sys].ac ? 'breaker' : 'fuse');
export const fuseText = r => (!r.size || r.size.fuse === null ? '' : r.guard.on ? `${wireName(r.guard.on)}’s ${fuseWord(r)} (${r.size.fuse} A)` : `${r.size.fuse} A ${fuseWord(r)} at ${r.guard.at}`);
