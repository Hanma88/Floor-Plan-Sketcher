// What is right and wrong about the water and the air: how long and how big every pipe is and which way it runs, whether water
// can run down it, what is not connected yet, and what the tanks hold. Nothing of this is saved in the plan: it follows from
// the pipes, the boxes, the devices and the settings.
import { S } from '../state.js';
import { fracIn } from '../units.js';
import { intoText } from '../step/fit.js';
import { deviceName, drills, itemOf, KINDS, linkName } from '../elec/model.js';
import { holes, len, spotAt, spots } from '../elec/route.js';
import { trace } from './flow.js';
import { gallonsOf, kindAt, network, pipeName, pipesAt, PIPES, sizeOf, USES, water, waterOf, ways, widthOf } from './model.js';
import { carries, ductFor, POUNDS } from './sizes.js';

const TRAP = 4;   // how far a drain has to go straight down first for a P-trap to fit in it, in inches
const keyOf = l => (itemOf(l) ? `${l.t}:${l.id}` : null), itemAt = k => ({ type: k.slice(0, 3), id: k.slice(4) });   // the key of a box or a device is also its place in a selection
export const list = (L, and = 'and') => (L.length < 3 ? L.join(` ${and} `) : `${L.slice(0, -1).join(', ')} ${and} ${L[L.length - 1]}`);
export const sizeText = v => `${fracIn(v)}"`;
const about = g => (g < 10 ? Math.round(g * 2) / 2 : Math.round(g));
export const gallonText = g => { const n = about(g); return `${fracIn(n)} ${n === 1 ? 'gallon' : 'gallons'}`; };
export const cfmText = n => `${Math.round(n / 5) * 5} cfm`;

// Boxes that are for water or air, as { b, use }.
export const fittings = () => S.boxes.map(b => ({ b, use: waterOf(b) })).filter(q => q.use !== 'none');
export const isTank = use => use === 'fresh' || use === 'gray';

let last = { key: '', got: null };
const NONE = { lines: new Map(), tanks: [], look: [] };
// { lines: Map of a pipe's id to { w, pts, low, gets, gravity, pumped, short, floor, spare (see ways() in model.js), inches
//   (measured), feet (with the extra), size, from, to (its ends, the way the water or air goes, as { end (0 or 1), link, name, p }), drop (how
//   far a drain goes straight down first), drills, holes (through the floor), flow (cfm, for a duct), notes: [{ t, bad }], bad },
//   tanks: [{ b, use, name, gallons, pounds, usable (how much fits before it comes back up, null: all of it) }],
//   look: what needs a look, the worst first: [{ item, tag, name, t, bad }] }.
export function plumbing() {
  const P = S.pipes || [], fit = fittings(); if (!P.length && !fit.some(q => isTank(q.use))) return NONE;
  const key = JSON.stringify([P, S.devices, S.zones, S.boxes, S.settings.water, S.settings.prec, S.settings.fmt]); if (last.key === key) return last.got;

  const e = water(), W = ways(), lines = new Map(), things = new Map(), add = (k, t, bad = false) => { if (!things.has(k)) things.set(k, []); things.get(k).push({ t, bad }); };
  // Where each kind comes from, back along the pipes.
  const nets = new Map(Object.keys(PIPES).map(k => [k, network(k)])), from = (sys, kinds) => { const n = nets.get(sys); return trace(n.lines, new Map([...n.kinds].filter(([, k]) => kinds.includes(k)).map(([k]) => [k, 0])), k => !n.passes(k)); };
  const T = { cold: from('cold', ['fresh', 'inlet']), hot: from('hot', ['heater']), vent: from('vent', ['fresh', 'gray']), duct: from('duct', ['air']) };
  for (const w of P) {
    const g = W.get(w.id), inches = len(g.pts), t = T[w.sys], n = g.pts.length - 1, back = g.low !== null ? g.low === 0 : (t.at(w.id, 1) ?? Infinity) < (t.at(w.id, 0) ?? Infinity);
    const end = k => ({ end: k, link: k ? w.b || null : w.a || null, name: linkName(k ? w.b : w.a), p: g.pts[k ? n : 0] }), pts = back ? g.pts.slice().reverse() : g.pts;
    let i = 0; while (i < n && Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y) < 0.01 && pts[i + 1].z < pts[i].z) i++;
    lines.set(w.id, { w, ...g, inches, feet: inches * (1 + e.slack / 100) / 12, size: sizeOf(w), from: end(back ? 1 : 0), to: end(back ? 0 : 1), drop: pts[0].z - pts[i].z, drills: drills(g.pts, widthOf(w) / 2), holes: holes(g.pts), flow: 0, notes: [], bad: false });
  }

  // ---- air: how much goes through each duct ----
  // What a unit blows is shared by its outlets, and what it takes in by its returns.
  for (const { b } of fit.filter(q => q.use === 'air' && q.b.cfm > 0)) for (const kind of ['register', 'intake']) {
    const n = nets.get('duct'), T1 = trace(n.lines, new Map([[`box:${b.id}`, 0]]), k => !n.passes(k)), ends = [...n.kinds].filter(([k, v]) => v === kind && T1.to(k) !== undefined).map(([k]) => k);
    for (const k of ends) for (const id of T1.way(k)) lines.get(id).flow += b.cfm / ends.length;
  }

  // ---- the pipes, one by one ----
  const high = r => r.w[r.low ? 'a' : 'b'], low = r => r.w[r.low ? 'b' : 'a'];
  for (const r of lines.values()) {
    const { w } = r, note = (t, bad = false) => { r.notes.push({ t, bad }); if (bad) r.bad = true; }, uses = [w.a, w.b].map(kindAt), raise = r.from.link && r.from.link.t !== 'pipe' ? r.from.name : 'where it starts', goal = r.to.link ? r.to.name : 'its other end';
    if (r.drills) note('Goes below the floor in a “Don’t drill” area', true);
    if (r.short) {   // and what would help. Through the floor sooner: from a spot before its hole where that is allowed
      const hole = r.holes[0], free = p => p.z > 0 && Math.hypot(p.x - hole.x, p.y - hole.y) > 3 && !drills([-1, -2].map(z => ({ ...p, z })), widthOf(w) / 2);
      const sooner = r.floor && hole && Array.from(spots(r.pts, 1), s => spotAt(r.pts, s)).some(free), on = !r.floor && r.to.link ? r.to.link.t : '';
      note(`Too low by ${intoText(r.short)}: ${r.floor ? 'there isn’t enough height above the floor for it to slope' : `water can’t run up to ${goal}`}. ${list([`Raise ${raise}`, sooner && 'go down through the floor sooner', on === 'box' && `connect it lower on ${goal}`, on === 'dev' && `lower ${goal}`, 'put a pump in it'].filter(Boolean), 'or')}`, true);
    }
    [w.a, w.b].forEach((l, i) => {
      if (!l || l.t !== 'box') return; const u = uses[i], what = PIPES[w.sys].name.toLowerCase();
      if (u === 'none') note(`${linkName(l)} is set to “not for water or air”`); else if (!USES[u].lines.includes(w.sys)) note(`A ${what}${w.sys === 'duct' ? '' : ' line'} doesn’t go to a ${USES[u].name.toLowerCase()}: ${linkName(l)}`, isTank(u) && w.sys !== 'duct');
    });
    const led = w.sys in T ? T[w.sys].at(w.id, 0) !== undefined || T[w.sys].at(w.id, 1) !== undefined : r.gets;
    if (!w.a && !w.b) note('Neither end is connected');
    else if ((!w.a || !w.b) && w.sys !== 'vent') note('One end isn’t connected to anything');
    else if (w.sys === 'drain' && uses.includes('fresh') && !r.gets) note('Waste water can’t go to the fresh water tank', true);
    else if (!led) note({ cold: 'Not connected to a fresh water tank or a water inlet yet', hot: 'Not connected to a water heater yet', drain: 'Doesn’t lead to a gray water tank or a drain outlet yet', fill: 'Doesn’t lead to a fresh water tank yet', vent: 'Not connected to a tank', duct: 'Not connected to an air conditioner or heater yet' }[w.sys]);
    if (w.sys === 'drain' && r.gravity) {
      const into = [...lines.values()].filter(o => o !== r && o.gravity && o.size > r.size && low(o) && (low(o).t === 'pipe' ? low(o).id === w.id : ['valve', 'pass'].includes(kindAt(low(o))) && keyOf(low(o)) === keyOf(high(r))));
      if (into.length) note(`Narrower than ${list(into.map(o => pipeName(o.w)))}, which ${into.length > 1 ? 'run' : 'runs'} into it. Use at least ${sizeText(Math.max(...into.map(o => o.size)))}`);
      if (!r.short && r.drop < TRAP - 0.05 && ['sink', 'shower'].includes(kindAt(high(r)))) note(`Goes down only ${intoText(r.drop)} at ${r.from.name}. A P-trap needs about ${TRAP}": use a waterless trap, which can lie in the pipe`);
    }
    if (w.sys === 'vent') for (const [l, p] of [[w.a, r.pts[r.pts.length - 1]], [w.b, r.pts[0]]]) if (l && isTank(kindAt(l)) && p.z < itemOf(l).z1 - 0.05) note(`Ends lower than the top of ${linkName(l)}, so water can come out of it`);
    if (r.flow && carries(r.size) * 1.05 < r.flow) { const d = ductFor(r.flow); note(`${sizeText(r.size)} is small for ${cfmText(r.flow)}: it would be loud. ${d ? `Use ${sizeText(d)}` : 'Use more than one duct'}`); }
  }

  // ---- what is still missing at the boxes and devices ----
  const at = (t, id) => pipesAt(t, id).map(w => lines.get(w.id)), needs = (k, L) => { if (L.length) add(k, `Still needs ${list(L)}`); }, warm = fit.some(q => q.use === 'heater');
  if (P.length) for (const { b, use } of fit) {
    const k = `box:${b.id}`, on = [...at('box', b.id), ...(S.devices || []).filter(d => d.on === b.id).flatMap(d => at('dev', d.id))], has = sys => on.some(r => r.w.sys === sys);
    if (use === 'fresh') needs(k, [has('fill') || from('cold', ['inlet']).to(k) !== undefined ? '' : 'a line to fill it', has('vent') ? '' : 'a vent', has('cold') ? '' : 'a cold line'].filter(Boolean));
    if (use === 'gray') { const D = on.filter(r => r.w.sys === 'drain'), out = r => high(r) && high(r).id === b.id; needs(k, [D.some(r => !out(r)) ? '' : 'a drain into it', D.some(out) ? '' : 'a line to empty it', has('vent') ? '' : 'a vent'].filter(Boolean)); }
    const want = { heater: ['cold', 'hot'], sink: ['cold', ...(warm ? ['hot'] : []), 'drain'], shower: ['cold', ...(warm ? ['hot'] : []), 'drain'], washer: ['cold', 'drain'] }[use] || [];
    needs(k, want.filter(sys => !has(sys)).map(sys => (sys === 'drain' ? 'a drain' : `a ${sys} line`)));
  }
  for (const d of S.devices || []) {
    const { lines: kinds, inline } = KINDS[d.kind], L = kinds && pipesAt('dev', d.id); if (!L) continue;
    if (inline ? L.length < 2 : !L.length) add(`dev:${d.id}`, `Still needs ${inline ? (L.length ? 'a line on its other side' : 'a line on each side') : `a ${d.kind === 'drainout' ? 'drain' : kinds[0] === 'duct' ? 'duct' : `${kinds[0]} line`}`}`);
  }
  // Water from the tank has to pass a pump. (Through an inlet it comes with its own pressure.)
  const cold = nets.get('cold'), T2 = from('cold', ['fresh']), dry = [...cold.kinds].filter(([k, u]) => !['fresh', 'inlet', 'pump', 'valve', 'pass'].includes(u) && T2.to(k) !== undefined && !T2.past(k).some(q => cold.kinds.get(q) === 'pump')).map(([k]) => k);
  for (const { b, use } of fit) if (use === 'fresh') { const L = dry.filter(k => T2.past(k).includes(`box:${b.id}`)); if (L.length) add(`box:${b.id}`, `There is no pump between it and ${list(L.map(k => linkName({ t: k.slice(0, 3), id: k.slice(4) })))}`); }

  // ---- the tanks ----
  const tanks = fit.filter(q => isTank(q.use)).map(({ b, use }) => { const gallons = gallonsOf(b); return { b, use, name: linkName({ t: 'box', id: b.id }), gallons, pounds: gallons * POUNDS, usable: null }; }), sum = use => tanks.filter(t => t.use === use).reduce((s, t) => s + t.gallons, 0);
  for (const t of tanks) if (t.use === 'gray') {
    // It is full when the water stands as high as the lowest drain that runs into it by itself: there it would come back up.
    const n = nets.get('drain'), T1 = trace(n.lines, new Map([[`box:${t.b.id}`, 0]]), k => !n.passes(k)); let least = null;
    for (const [k, u] of n.kinds) {
      if (!['sink', 'shower', 'use'].includes(u) || T1.to(k) === undefined) continue; const L = T1.way(k).map(id => lines.get(id)), r = L[0]; if (!r || L.some(o => !o.gravity || o.short)) continue;
      const z = r.from.p.z; if (!least || z < least.z) least = { z, name: r.from.name };
    }
    const part = least ? Math.max(0, Math.min(1, (least.z - t.b.z0) / (t.b.z1 - t.b.z0))) : 1;
    if (part < 0.95) { t.usable = t.gallons * part; add(`box:${t.b.id}`, `Water comes back up in ${least.name} once this holds about ${gallonText(t.usable)}, because that drains lower than the top of the tank`); }
  }
  const fresh = sum('fresh'), gray = sum('gray'), first = tanks.find(t => t.use === 'gray'); if (first && fresh && gray < fresh * 0.95) add(`box:${first.b.id}`, `Holds less than the fresh water: ${gallonText(gray)}, and that is ${gallonText(fresh)}`);

  const worst = notes => notes.find(n => n.bad) || notes[0], look = [...lines.values()].filter(r => r.notes.length).map(r => ({ item: { type: 'pipe', id: r.w.id }, tag: PIPES[r.w.sys].tag + r.w.n, name: pipeName(r.w), ...worst(r.notes) }));
  for (const [k, notes] of things) { const d = k.startsWith('dev:') && itemOf({ t: 'dev', id: k.slice(4) }); look.push({ item: itemAt(k), tag: '', name: d ? deviceName(d) : linkName({ t: 'box', id: k.slice(4) }), ...worst(notes) }); }
  last = { key, got: { lines, tanks, things, look: look.sort((a, b) => b.bad - a.bad) } }; return last.got;
}
// The notes of a box or a device.
export const notesOf = (t, id) => plumbing().things?.get(`${t}:${id}`) || [];
