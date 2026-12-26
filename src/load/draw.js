// The axles, the wheels with what stands on them, and the balance point: in the flat views and over the 3D picture. On
// screen only, like the red of the fit check.
import { mode, P, S, view } from '../state.js';
import { onDrawing, trail } from '../elec/draw.js';
import { inside3D } from '../render/view3d.js';
import { overhead } from '../sides.js';
import { axisIn, TIRE } from './axles.js';
import { lbsText } from './balance.js';
import { axles, body, loadSet, weights, WHEELS } from './model.js';

const FONT = '600 11px system-ui,sans-serif', LINE = 14;
// Lines of text around a spot. dx, dy: which way they go from there (-1, 0 or 1).
function words(c, s, dx, dy, lines) {
  c.save(); c.setLineDash([]); c.font = FONT; c.textBaseline = 'middle'; c.textAlign = 'left';
  const w = Math.max(...lines.map(l => c.measureText(l.t).width)), h = LINE * lines.length, x = dx > 0 ? s.x : dx < 0 ? s.x - w : s.x - w / 2, y = dy > 0 ? s.y : dy < 0 ? s.y - h : s.y - h / 2;
  c.globalAlpha = 0.82; c.fillStyle = P.bg; c.fillRect(x - 4, y - 1, w + 8, h + 1); c.globalAlpha = 1;
  lines.forEach((l, i) => { c.fillStyle = l.bad ? P.bad : P.label; c.fillText(l.t, x + (dx > 0 ? 0 : dx < 0 ? w - c.measureText(l.t).width : (w - c.measureText(l.t).width) / 2), y + LINE * (i + 0.5)); }); c.restore();
}
// The usual sign for a center of gravity.
function mark(c, s, R = 8) {
  c.save(); c.setLineDash([]); const pie = (from, to) => { c.beginPath(); c.moveTo(s.x, s.y); c.arc(s.x, s.y, R, from, to); c.closePath(); c.fill(); };
  c.fillStyle = P.bg; c.beginPath(); c.arc(s.x, s.y, R + 1.5, 0, Math.PI * 2); c.fill(); c.fillStyle = P.label; pie(0, Math.PI / 2); pie(Math.PI, Math.PI * 1.5);
  c.strokeStyle = P.label; c.lineWidth = 1.6; c.beginPath(); c.arc(s.x, s.y, R, 0, Math.PI * 2); c.stroke(); c.restore();
}
// What Fit has to show of that in a side view: the wheels are lower than everything else.
export function wheelSpots() { const X = !loadSet().hide && axles(); return X ? [X.front, X.rear].map(x => ({ [X.a]: x, [X.across]: X.mid, z: X.z - TIRE.r })) : []; }
export function drawLoad(c, v = view) {
  if (loadSet().hide || !S.load || !S.load.axles || (mode === '3d' && inside3D())) return;
  const r = weights(), X = r.X, b = body(); if (!X) return;
  const V = S.load, plan = overhead(), solid = mode === '3d', end = !plan && !solid && axisIn(mode) === X.across;   // end: seen from the front or the back
  const at = (along, side, z = X.z) => ({ [X.a]: along, [X.across]: side, z }), put = p => onDrawing(p, v), over = id => r.over.some(o => o.id === id);
  const axle = { front: { at: X.front, max: V.maxFront }, rear: { at: X.rear, max: V.maxRear } }, side = { left: X.mid - X.r * X.track / 2, right: X.mid + X.r * X.track / 2 }, wide = (X.across === 'x' ? b.w : b.d) / 2;
  const axleText = e => ({ t: `${e === 'front' ? 'Front' : 'Rear'} axle${r.stands ? ` ${lbsText(r.stands[e])}${axle[e].max ? ` of ${lbsText(axle[e].max)}` : ''}` : r.puts ? ` ${r.puts[e] < 0 ? '' : '+'}${lbsText(r.puts[e])}` : ''}`, bad: over(e) });
  const gap = S.settings.showDims && S.walls.some(w => !w.hide && !w.invis) ? 28 : 8;   // clear of the measurements of the walls
  c.save(); c.lineJoin = c.lineCap = 'round'; c.lineWidth = 1.4;
  // From axle to axle through the middle, and the axles.
  c.strokeStyle = P.dim; c.setLineDash([12, 4, 2, 4]); trail(c, [at(X.front, X.mid), at(X.rear, X.mid)], v); c.setLineDash([]);
  if (plan || solid) for (const e of ['front', 'rear']) { c.strokeStyle = over(e) ? P.bad : P.dim; trail(c, [at(axle[e].at, side.left), at(axle[e].at, side.right)], v); }
  // The wheels. From the side the left and right ones are in the same place, and from the front the front and rear ones.
  const round = Array.from({ length: 65 }, (_, i) => [Math.cos(i * Math.PI / 32) * TIRE.r, Math.sin(i * Math.PI / 32) * TIRE.r]), block = (w, h) => [[-w, -h], [w, -h], [w, h], [-w, h], [-w, -h]];
  WHEELS.forEach((name, i) => {
    const [e, s] = name.split(' '); if ((end && e === 'rear') || (!plan && !solid && !end && s === 'right')) return;
    const x = axle[e].at, y = side[s], bad = over(name) || over(e) || (end && over(`rear ${s}`)), L = (plan ? block(TIRE.r, TIRE.w / 2).map(([p, q]) => at(x + p, y + q)) : end ? block(TIRE.w / 2, TIRE.r).map(([p, q]) => at(x, y + p, X.z + q)) : round.map(([p, q]) => at(x + p, y, X.z + q)));
    const q = L.map(put); if (bad && q.every(Boolean)) { c.globalAlpha = 0.3; c.fillStyle = P.bad; c.beginPath(); q.forEach((s, k) => (k ? c.lineTo(s.x, s.y) : c.moveTo(s.x, s.y))); c.fill(); c.globalAlpha = 1; }
    c.strokeStyle = bad ? P.bad : P.dim; trail(c, L, v);
    const load = r.wheels && lbsText(r.wheels[i]), out = X.mid + Math.sign(y - X.mid) * Math.max(wide, X.track / 2 + TIRE.w / 2);
    if (plan) {   // beside the vehicle, and the axle on the side where there is more room for it: at the top, or on the right
      const m = put(at(x, X.mid)), p = put(at(x, out)), up = Math.sign(p.y - m.y), right = Math.sign(p.x - m.x), one = up < 0 || right > 0, lines = [...(one ? [axleText(e)] : []), ...(load ? [{ t: `${s === 'left' ? 'Left' : 'Right'} wheel ${load}`, bad }] : [])];
      if (lines.length) words(c, { x: p.x + right * gap, y: p.y + up * gap }, right, up, lines);
    } else {
      const p = put(at(x, y, X.z - TIRE.r)); if (!p) return;
      const lines = solid ? [{ t: `${e === 'front' ? 'Front' : 'Rear'} ${s}${load ? ` ${load}` : ''}`, bad }] : end ? [{ t: `${s === 'left' ? 'Left' : 'Right'} side${r.sides && r.total ? ` ${lbsText(r.sides[s])}` : ''}`, bad }] : [axleText(e)];
      words(c, { x: p.x, y: p.y + 6 }, 0, 1, lines);
    }
  });
  const m = r.at && put({ ...r.at, z: X.z }); if (m) { mark(c, m); words(c, { x: m.x, y: m.y + 13 }, 0, 1, [{ t: r.whole ? 'Balance point' : 'Middle of what goes in' }]); }
  c.restore();
}
