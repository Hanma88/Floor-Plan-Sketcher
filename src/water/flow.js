// What pipes and ducts connect, and which way they run. Plain arithmetic without app imports.
// A line is { id, len, ends: [end, end] }, an end { on: the key of what it is on }, or { tee: the id of another line, s: how
// far along that }, or {} when it is loose.
const spot = (id, end) => `${id}<${end}`;

// From some places back over all the lines, the nearest first. start: Map of a key to the distance it begins with. stops(key):
// nothing goes on through what has this key. Returns { at(id, end): how far that end of a line is (undefined: not reached),
// to(key): the same for what lines are on, way(key): the lines on the shortest way there, the last one first, past(key): what
// is on that way, up to where it starts }.
export function trace(lines, start, stops) {
  const along = new Map(lines.map(l => [l.id, [{ k: spot(l.id, 0), s: 0 }, { k: spot(l.id, 1), s: l.len }]])), next = new Map(), things = new Set();
  const tie = (p, q, d, id) => { for (const [a, b] of [[p, q], [q, p]]) { if (!next.has(a)) next.set(a, []); next.get(a).push({ to: b, d, id }); } };
  for (const l of lines) l.ends.forEach((e, i) => {
    if (e.on) { things.add(e.on); tie(spot(l.id, i), e.on, 0); }
    else if (e.tee && e.tee !== l.id && along.has(e.tee)) { const k = spot(spot(e.tee, l.id), i); along.get(e.tee).push({ k, s: e.s }); tie(spot(l.id, i), k, 0); }
  });
  for (const [id, L] of along) { L.sort((p, q) => p.s - q.s); for (let i = 1; i < L.length; i++) tie(L[i - 1].k, L[i].k, Math.max(0, L[i].s - L[i - 1].s), id); }
  const dist = new Map(), from = new Map(), open = new Map(start);
  while (open.size) {
    let k = null; for (const [q, d] of open) if (k === null || d < open.get(k)) k = q;
    const d = open.get(k); open.delete(k); dist.set(k, d); if (things.has(k) && !start.has(k) && stops(k)) continue;
    for (const e of next.get(k) || []) if (!dist.has(e.to) && !(open.get(e.to) <= d + e.d)) { open.set(e.to, d + e.d); from.set(e.to, { k, id: e.id }); }
  }
  return {
    at: (id, end) => dist.get(spot(id, end)), to: k => dist.get(k), past(k) { const out = []; for (let f = from.get(k), n = 0; f && n < 1e4; f = from.get(f.k), n++) if (things.has(f.k)) out.push(f.k); return out; },
    way(k) { const out = []; for (let f = from.get(k), n = 0; f && n < 1e4; f = from.get(f.k), n++) if (f.id !== undefined && out[out.length - 1] !== f.id) out.push(f.id); return out; },
  };
}

// Which end of every line is the low one, for lines that run downhill. goals: Map of a key to its distance: 0 where the
// water ends up, more for a tank that is emptied into that. sources: Set of the keys where it comes from. passes(key): water
// goes on through it. rank(end): for lines that don't lead to a goal yet, the higher the more likely it is the low end.
// Lines have z: the heights of their ends. pushes(key): a pump, or something with a pump in it.
// Returns Map id → { low: 0 or 1, gets: does it lead to a goal, pumped: something pushes the water through it }.
export function lowEnds(lines, { goals, sources, passes, rank, pushes = () => false }) {
  const stops = k => !passes(k), seen = (T, l) => T.at(l.id, 0) !== undefined || T.at(l.id, 1) !== undefined, out = new Map();
  const T = trace(lines, goals, stops), fed = trace(lines, new Map([...sources].map(k => [k, 0])), stops), ends = trace(lines, new Map([...goals].filter(([, d]) => !d)), k => stops(k) || goals.has(k));
  for (const l of lines) {
    const [a, b] = [0, 1].map(i => T.at(l.id, i) ?? Infinity), gets = seen(T, l), r = rank(l.ends[1]) - rank(l.ends[0]);
    // A line at a tank that has nothing running into it, and doesn't lead anywhere yet: that is where the tank is emptied.
    const by = !gets ? 0 : seen(fed, l) || seen(ends, l) ? a - b : b - a;
    out.set(l.id, { low: Math.abs(by) > 1e-6 ? (by < 0 ? 0 : 1) : r ? (r < 0 ? 0 : 1) : l.z[0] < l.z[1] ? 0 : 1, gets, pumped: false });
  }
  const pumped = (l, seen) => {
    const e = l.ends[1 - out.get(l.id).low]; if (seen.has(l.id)) return false; seen.add(l.id);
    if (e.on) return pushes(e.on) || (passes(e.on) && lines.some(o => o !== l && o.ends[out.get(o.id).low].on === e.on && pumped(o, seen)));
    const on = e.tee && lines.find(o => o.id === e.tee); return !!on && pumped(on, seen);
  };
  for (const l of lines) out.get(l.id).pumped = pumped(l, new Set());
  return out;
}
