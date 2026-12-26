// How much power each wire carries. Plain arithmetic on what is connected to what, without app imports (the tests run it
// in Node).
// nodes: key -> { name, role, watts, panel }. The roles:
//   'load'     uses its watts
//   'battery'  delivers as much as is asked for, and can be charged
//   'supply'   shore power, an alternator and so on: delivers as much as is asked for
//   'solar'    delivers its watts
//   'conv'     an inverter, converter or charger: passes on its watts at most, and takes a little more than it passes on
//   'pass'     a switch or a fuse panel (panel: true)
// wires: { id, sys, a, b (the keys of what is at its ends, or null), watts (typed in by hand: that wins) }.
const PASSES = 0.9;   // the part of what a converter takes that comes out at the other end

// For each wire id: { watts, feed (1: power goes from a to b, -1: from b to a, 0: not known), needs (names of things
// without watts, so the real load is higher), fed (is there a supply at all), asks (what is asked for, when that is more
// than can come through), typed }.
export function loads(nodes, wires) {
  const at = new Map(); for (const w of wires) for (const k of new Set([w.a, w.b])) if (k && nodes.has(k)) { if (!at.has(k)) at.set(k, []); at.get(k).push(w); }
  // What is behind one end of a wire (`via`): what that would take, and what it could deliver.
  const look = (key, via, seen, roots) => {
    const r = { take: 0, gives: false, push: 0, store: false, solar: false, uses: false, needs: [], lacks: [] }, n = nodes.get(key);
    if (!n || seen.has(key)) return r;
    seen.add(key);
    for (const w of at.get(key) || []) {
      if (w === via) continue;
      const s = look(w.a === key ? w.b : w.a, w, seen, roots);
      r.take += s.take; r.push += s.push; for (const k of ['gives', 'store', 'solar', 'uses']) r[k] = r[k] || s[k]; r.needs.push(...s.needs); r.lacks.push(...s.lacks);
    }
    const W = n.watts || 0;
    if (n.role === 'battery') r.gives = r.store = true;
    else if (n.role === 'supply') r.gives = true;
    else if (n.role === 'solar') { r.solar = true; if (W) r.push += W; else r.lacks.push(n.name); }
    else if (n.role === 'load') { r.uses = true; if (W) r.take += W; else r.needs.push(n.name); }
    else if (n.role === 'conv') {
      const back = (r.solar || r.gives) && !r.uses && !r.store;   // only solar panels or another supply behind it: nothing goes that way
      const push = W ? (r.gives ? W : Math.min(W, r.push)) : r.push;
      if (W || back) r.needs = []; else if (!r.needs.length && !r.take) r.needs = [n.name];
      Object.assign(r, { take: back ? 0 : (W || r.take) / PASSES, push, gives: roots || (!W && r.gives), store: !W && r.store, uses: !back });
    } else if (roots && n.panel) r.gives = true;
    return r;
  };
  // All of the solar panels that are joined by solar wires carry their power together.
  const array = w => {
    const seen = new Set(), go = k => { if (!k || seen.has(k)) return; seen.add(k); for (const x of at.get(k) || []) if (x.sys === 'pv') { go(x.a); go(x.b); } }; go(w.a); go(w.b);
    const panels = [...seen].map(k => nodes.get(k)).filter(n => n && n.role === 'solar'), end = nodes.get(w.b), from = nodes.get(w.a);
    return { watts: panels.reduce((s, n) => s + (n.watts || 0), 0), feed: from && from.role === 'solar' ? 1 : end && end.role === 'solar' ? -1 : 0, needs: panels.filter(n => !n.watts).map(n => n.name), fed: panels.length > 0 };
  };
  const one = w => {
    if (w.sys === 'pv') return array(w);
    for (const roots of [false, true]) {   // without any supply: as if it came from the converters and fuse panels
      const A = look(w.a, w, new Set(), roots), B = look(w.b, w, new Set(), roots);
      const from = r => r.gives || r.push > 0 || r.lacks.length > 0, a = from(A), b = from(B); if (!a && !b) continue;
      const flow = (p, q) => Math.max(p.gives ? q.take : 0, p.push ? (q.store ? p.push : Math.min(p.push, q.take)) : 0), ab = flow(A, B), ba = flow(B, A);
      const short = (p, q) => (!p.gives && !q.store && p.push > 0 && q.take > p.push + 1 ? q.take : 0);
      const open = (p, q) => [...(p.gives || !q.store ? q.needs : []), ...(p.gives ? [] : p.lacks)];   // whose watts would change it
      return { watts: Math.max(ab, ba), feed: ab > ba || (ab === ba && a) ? 1 : -1, needs: [...new Set([...(a ? open(A, B) : []), ...(b ? open(B, A) : [])])], fed: !roots, asks: ab >= ba ? short(A, B) : short(B, A) };
    }
    const A = look(w.a, w, new Set(), false), B = look(w.b, w, new Set(), false);
    return { watts: Math.max(A.take, B.take), feed: 0, needs: [...new Set([...A.needs, ...B.needs])], fed: false };
  };
  return new Map(wires.map(w => { const r = one(w); return [w.id, { asks: 0, ...r, ...(w.watts > 0 ? { watts: w.watts, needs: [], asks: 0, typed: true } : {}) }]; }));
}

// Where the fuse or breaker of each wire goes: id -> { end (1: at a, -1: at b, 0: not known), on (the id of the wire whose fuse
// protects this one too, or null) }. load: from loads().
// It goes where the most current comes from when something is wrong: at a battery, also on the wire that charges it, and
// otherwise where the power comes from. There is only a place for one at a battery, a converter, another supply and a
// fuse panel. A wire that goes on from a switch or from one light to the next is protected by the fuse before that, so it
// has to be good for that fuse. In a solar array it is where the wires come to the controller.
export function fuses(nodes, wires, load) {
  const at = new Map(), out = new Map(), beyond = (w, k) => (w.a === k ? w.b : w.a);
  for (const w of wires) for (const k of new Set([w.a, w.b])) if (k && nodes.has(k)) at.set(k, [...(at.get(k) || []), w]);
  const goesOn = n => n.role === 'pass' || n.role === 'load';
  const battery = (k, via, seen = new Set()) => { const n = nodes.get(k); if (!n || seen.has(k)) return false; seen.add(k); return n.role === 'battery' || (goesOn(n) && at.get(k).some(w => w !== via && w.sys === via.sys && battery(beyond(w, k), w, seen))); };
  const last = (k, via, seen = new Set()) => {   // solar: the wire that comes to the controller behind this end
    const n = nodes.get(k); if (!n || seen.has(k)) return null; seen.add(k); if (n.role !== 'solar' && !goesOn(n)) return via;
    for (const w of at.get(k)) { const r = w !== via && w.sys === 'pv' && last(beyond(w, k), w, seen); if (r) return r; }
    return null;
  };
  const one = w => {
    if (out.has(w.id)) return out.get(w.id);
    const r = { end: 0, on: null }; out.set(w.id, r);
    if (w.sys === 'pv') { const a = last(w.a, w), b = a ? null : last(w.b, w), q = a || b; if (q) { r.end = a ? 1 : -1; if (q !== w) r.on = q.id; } return r; }
    const a = battery(w.a, w), b = battery(w.b, w); r.end = a !== b ? (a ? 1 : -1) : load.get(w.id).feed; if (!r.end) return r;
    const k = r.end > 0 ? w.a : w.b, n = nodes.get(k); if (!n || !goesOn(n) || n.panel) return r;
    for (const x of at.get(k)) if (x !== w && x.sys === w.sys) { const q = one(x); if (q.end && (q.end > 0 ? x.a : x.b) !== k) { r.on = q.on || x.id; break; } }
    return r;
  };
  wires.forEach(one); return out;
}
