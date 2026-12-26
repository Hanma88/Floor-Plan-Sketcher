// A pump or a valve sits in a pipe: putting one in makes two pipes of it, and taking it out makes them one again.
import { S, uid } from '../state.js';
import { flatPts, KINDS, nextNumber, wirePts } from '../elec/model.js';
import { len, rejoin, spotAt, tidy } from '../elec/route.js';
import { pipesAt, sizeOf } from './model.js';
import { leveled, nearestOn } from './slope.js';

const tees = id => (S.pipes || []).flatMap(q => [q.a, q.b]).filter(l => l && l.t === 'pipe' && l.id === id);
// The device d goes into pipe w at the spot { i, t }. What runs into the pipe behind that spot now runs into the second one.
export function cutIn({ w, i, t }, d) {
  const real = wirePts(w), P = leveled(flatPts(w), real), at = spotAt(P, { i, t }), p = { x: d.x, y: d.y, z: d.z }, link = { t: 'dev', id: d.id }, s = len([...real.slice(0, i + 1), spotAt(real, { i, t })]);
  const { label, ...rest } = w, two = { ...rest, id: uid(), n: nextNumber(S.pipes.filter(q => q.sys === w.sys)), pts: rejoin([at, ...P.slice(i + 1)], 0, p), a: { ...link } };
  for (const l of tees(w.id)) if (nearestOn(real, l.p).s > s) l.id = two.id;
  w.pts = rejoin([...P.slice(0, i + 1), at], 1, p); w.b = link; S.pipes.push(two);
}
// These devices were deleted.
export function heal(gone) {
  for (const d of gone) {
    const L = pipesAt('dev', d.id).sort((a, b) => a.n - b.n), [one, two] = L; if (!KINDS[d.kind].inline || L.length !== 2 || one.sys !== two.sys || sizeOf(one) !== sizeOf(two)) continue;
    const last = w => !!w.b && w.b.t === 'dev' && w.b.id === d.id, to = last(one) ? one.pts : one.pts.slice().reverse(), on = last(two) ? two.pts.slice().reverse() : two.pts, a = last(one) ? one.a : one.b, b = last(two) ? two.a : two.b;
    one.pts = tidy([...to, ...on]); delete one.a; delete one.b; if (a) one.a = a; if (b) one.b = b;
    for (const l of tees(two.id)) l.id = one.id; S.pipes = S.pipes.filter(q => q !== two);
  }
}
