// The way a wire goes: a list of points { x, y, z } in plan coordinates (z: height above the floor), mostly along the
// three axes, like wires along walls, ceiling and floor. Plain geometry without app imports (the tests run it in Node).
const AX = ['x', 'y', 'z'], EPS = 0.01, UNDER = -0.05;
const at = p => ({ x: p.x, y: p.y, z: p.z });
export const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const len = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += far(pts[i - 1], pts[i]); return s; };
// The axis a leg runs along, or null when it slopes.
export function axisOf(a, b) { const on = AX.filter(k => Math.abs(b[k] - a[k]) > EPS); return on.length === 1 ? on[0] : null; }

// Is b on the straight line through a and c?
function inLine(a, b, c) {
  const u = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z }, L = Math.hypot(u.x, u.y, u.z); if (L < EPS) return true;
  const t = ((b.x - a.x) * u.x + (b.y - a.y) * u.y + (b.z - a.z) * u.z) / L / L;
  return far(b, { x: a.x + u.x * t, y: a.y + u.y * t, z: a.z + u.z * t }) < EPS;
}
// Without repeated points, points in the middle of a straight stretch, and stretches it only goes out and back on. The
// ends stay exactly where they are.
export function tidy(pts) {
  if (pts.length < 2) return pts.map(at);
  const out = [];
  for (const p of pts) {
    out.push(at(p));
    for (let n = out.length; n > 1; n = out.length) {
      if (far(out[n - 1], out[n - 2]) < EPS) out.splice(n - 2, 1);
      else if (n > 2 && inLine(out[n - 3], out[n - 2], out[n - 1])) out.splice(n - 2, 1);
      else break;
    }
  }
  out[0] = at(pts[0]); if (out.length > 1) out[out.length - 1] = at(pts[pts.length - 1]);
  return out;
}

// From a to b along the axes: straight up or down to `level`, across, and up or down again. Of the two ways across it
// takes the one along the outside of `mid` { x, y, w, d }, the van or the rooms, else the longer way first. lead: the axis it
// has to go along first.
export function elbow(a, b, level, mid, lead = null) {
  const one = { x: b.x, y: a.y, z: level }, two = { x: a.x, y: b.y, z: level };
  const out = p => (mid ? Math.min(1, Math.max(Math.abs(p.x - mid.x) / (mid.w / 2 || 1), Math.abs(p.y - mid.y) / (mid.d / 2 || 1))) : 0);
  const d = out(one) - out(two), first = lead ? lead === 'x' : Math.abs(d) > 1e-3 ? d > 0 : Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  return tidy([a, { ...a, z: level }, first ? one : two, { ...b, z: level }, b]);
}

// The way to something below the floor for what can't go down where it starts: along `way` to the first spot from where the rest
// can run at the height `low`. ok(path): is that allowed?
export function dropSoon(way, to, low, mid, ok) {
  for (const s of spots(way, 0.5)) { const p = spotAt(way, s), path = tidy([...way.slice(0, s.i + 1), p, ...elbow(p, to, low, mid)]); if (ok(path)) return path; }
  return null;
}

// From an item at a to the spot b on a wall that faces along axis k (x or y): to that wall first, then up or down on it,
// and then across.
export const viaWall = (a, b, k) => tidy([a, { ...a, [k]: b[k] }, { ...a, [k]: b[k], z: b.z }, b]);

// A spot on a path: { i (the leg after point i), t (how far along it, 0..1) }.
export const spotAt = (pts, s) => { const a = pts[s.i], b = pts[s.i + 1]; return { x: a.x + (b.x - a.x) * s.t, y: a.y + (b.y - a.y) * s.t, z: a.z + (b.z - a.z) * s.t }; };
// The spots on a path, `step` apart, except where it goes straight up or down.
export function* spots(pts, step) {
  for (let i = 1; i < pts.length; i++) { const L = far(pts[i - 1], pts[i]); if (axisOf(pts[i - 1], pts[i]) !== 'z') for (let s = 0; s <= L; s += step) yield { i: i - 1, t: s / L }; }
}
// The part of a path between two spots, in the order they are given.
export function along(pts, s, e) {
  const back = e.i < s.i || (e.i === s.i && e.t < s.t), [p, q] = back ? [e, s] : [s, e];
  const out = [spotAt(pts, p), ...pts.slice(p.i + 1, q.i + 1), spotAt(pts, q)];
  return tidy(back ? out.reverse() : out);
}

// One end of the path is somewhere else now (end 0 or 1, at p). Of the ways to get back onto the rest of the path it
// takes a short one with few bends that leaves p in the same direction as before. Long level runs stay where they are,
// because they were put there on purpose, along a wall for example; what goes straight up or down moves along with p.
const BEND = 4, TURN = 6, SHIFT = 0.3;   // what these cost, in inches of wire
const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map(o => o.map(i => AX[i]));
export function rejoin(pts, end, p) {
  const q = end ? pts.slice().reverse() : pts, n = q.length; let best = null, least = Infinity;
  if (n < 2) return [at(p), at(p)];
  const leave = axisOf(q[0], q[1]); if (!leave) best = tidy([p, ...q.slice(1)]);   // a sloped leg only changes its end
  else {
    const left = { x: p.x - q[0].x, y: p.y - q[0].y, z: p.z - q[0].z }, path = [p]; let shifted = 0;
    for (let m = 0; m <= Math.min(3, n - 1); m++) {   // m: how many legs move along
      if (m) {
        const k = axisOf(q[m - 1], q[m]); if (!k) break;
        left[k] = 0;   // this leg takes up the difference in its own direction
        if (k !== 'z' && AX.some(x => Math.abs(left[x]) > EPS)) shifted += far(q[m - 1], q[m]);
        path.push({ x: q[m].x + left.x, y: q[m].y + left.y, z: q[m].z + left.z });
      }
      for (const order of ORDERS) {
        const jog = [], c = at(path[m]); for (const k of order) { c[k] = q[m][k]; jog.push(at(c)); }
        const way = tidy([...path, ...jog, ...q.slice(m)]), cost = len(way) + BEND * (way.length - 2) + SHIFT * shifted + (axisOf(way[0], way[1]) === leave ? 0 : TURN);
        if (cost < least - EPS) { least = cost; best = way; }
      }
    }
  }
  return end ? best.reverse() : best;
}
// The leg after point i moved sideways by { x, y, z }. The legs next to it get longer or shorter; what they can't make up
// for becomes a jog. loose: [start, end]: is that end of the path not on anything? Then it moves along with its leg.
export function moveLeg(pts, i, by, loose = []) {
  const steps = (p, next) => { const k = next && axisOf(next, p), c = at(p), out = []; for (const a of [k, ...AX.filter(x => x !== k)]) if (a && by[a]) { c[a] += by[a]; out.push(at(c)); } return out; };
  const to = p => ({ x: p.x + (by.x || 0), y: p.y + (by.y || 0), z: p.z + (by.z || 0) }), a = !i && loose[0], b = i === pts.length - 2 && loose[1];
  return tidy([...(a ? [to(pts[i])] : [...pts.slice(0, i + 1), ...steps(pts[i], pts[i - 1])]), ...(b ? [to(pts[i + 1])] : [...steps(pts[i + 1], pts[i + 2]).reverse(), ...pts.slice(i + 1)])]);
}

// Where it goes through the floor (height 0): points { x, y, z: 0 }. Something that stands on the floor is above it.
export function holes(pts) {
  const out = [], under = p => p.z < UNDER;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]; if (under(a) === under(b)) continue;
    const t = Math.max(0, Math.min(1, a.z / (a.z - b.z))); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: 0 });
  }
  return out;
}
// Is any of it below the floor inside this rectangle { x, y, w, d }?
export function below(pts, r) {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]; let lo = 0, hi = 1;
    const keep = (p, q) => {   // only where p + (q - p) t <= 0
      if (p <= 0 && q <= 0) return; if (p > 0 && q > 0) { hi = -1; return; }
      const t = p / (p - q); if (p > 0) lo = Math.max(lo, t); else hi = Math.min(hi, t);
    };
    keep(a.z - UNDER, b.z - UNDER); keep(r.x - a.x, r.x - b.x); keep(a.x - r.x - r.w, b.x - r.x - r.w); keep(r.y - a.y, r.y - b.y); keep(a.y - r.y - r.d, b.y - r.y - r.d);
    if (lo < hi) return true;
  }
  return false;
}
// The legs that run along an axis, as { k (which axis), lo, hi (from where to where), u, v (where on the other two) }.
export function legsOf(pts) {
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], k = AX.indexOf(axisOf(a, b)); if (k < 0) continue;
    const [u, v] = k === 0 ? ['y', 'z'] : k === 1 ? ['x', 'z'] : ['x', 'y']; out.push({ k, lo: Math.min(a[AX[k]], b[AX[k]]), hi: Math.max(a[AX[k]], b[AX[k]]), u: a[u], v: a[v] });
  }
  return out;
}
// How far two paths (their legs) run right beside each other, within `near`.
export function shared(P, Q, near = 1.5) {
  let s = 0;
  for (const a of P) for (const b of Q) {
    if (a.k !== b.k || Math.abs(a.u - b.u) > near || Math.abs(a.v - b.v) > near) continue;
    const both = Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo); if (both > 0) s += both;
  }
  return s;
}
