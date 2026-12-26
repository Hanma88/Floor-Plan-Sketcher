// "Set the floor…": click the surface you stand on in a side view, and every height is measured from it.
// An import puts height 0 at the model's lowest point, which on a vehicle is far below the floor inside.
// Moving the floor changes S.underlay.dz; the model and everything drawn stay lined up as described in move().
import { mode, mouse, P, picking, S, set, view, W } from '../state.js';
import { $ } from '../dom.js';
import { after, snapshot } from '../history.js';
import { wh } from '../model/walls.js';
import { fmt, fmtZ } from '../units.js';
import { followModel, setMode, toS } from '../viewport.js';
import { setTool } from '../input/tools.js';
import { draw } from '../render/draw.js';
import { SIDES } from '../sides.js';
import { closeModal, openModal, toast } from '../ui/feedback.js';
import { widthOf } from '../water/model.js';
import { sectionLines, sideSection } from './store.js';
import { tag } from './draw.js';

const r3 = v => Math.round(v * 1000) / 1000;

export function startFloorPick() {
  const L = S.underlay && !S.underlay.hidden && sectionLines();
  if (!L) { toast('Show the model first'); return; }
  if (!SIDES.includes(mode)) setMode(L.bb[3] - L.bb[0] >= L.bb[4] - L.bb[1] ? 'front' : 'left');   // the model's long side
  setTool('select'); set.picking('floor'); draw();
}

// The height at a point of a side view, caught on the nearest level surface of the model's outline within 10 px.
// From there it goes up over lines within ½" of each other (a rib, the two faces of the floor sheet) to the
// highest one: that is what you stand on.
// Zoomed in far enough to tell them apart, each can be picked.
export function floorAt(p) {
  const z = -p.y, tol = 10 / view.scale, segs = sideSection(mode) || [], tops = [];
  for (let i = 0; i < segs.length; i += 4) {
    const x0 = segs[i], z0 = segs[i + 1], x1 = segs[i + 2], z1 = segs[i + 3], dx = Math.abs(x1 - x0);
    if (dx < 0.05 || Math.abs(z1 - z0) > dx * 0.05 || p.x < Math.min(x0, x1) - tol || p.x > Math.max(x0, x1) + tol) continue;
    tops.push(Math.max(z0, z1));
  }
  const best = tops.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a), Infinity);
  if (!(Math.abs(best - z) <= tol)) return { z, on: false };
  let top = best;
  for (const t of tops.sort((a, b) => a - b)) if (t > top && t - top <= 0.5 && t - best <= tol) top = t;
  return { z: top, on: true };
}
export function drawFloorPick(c, v) {
  if (picking !== 'floor' || !mouse.in) return;
  const f = floorAt(mouse.w), q = toS({ x: mouse.w.x, y: -f.z }, v);
  c.save(); c.strokeStyle = P.accent; c.lineWidth = f.on ? 2 : 1.2; if (!f.on) c.setLineDash([6, 4]);
  c.beginPath(); c.moveTo(0, q.y); c.lineTo(W, q.y); c.stroke(); c.restore();
  tag(c, q.x + 12, q.y - 12, Math.abs(f.z) < 0.005 ? 'The floor now' : `Floor here: ${fmt(f.z)} ${f.z > 0 ? 'above' : 'below'} the floor now`, P.accent);
}
export function pickFloor(p) { const f = floorAt(p); set.picking(null); setFloorAt(f.z); draw(); }

// d: the height, as measured now, that becomes 0.
export function setFloorAt(d) {
  d = r3(d);
  if (Math.abs(d) < 0.005) { toast('The floor is already there'); return; }
  const raised = S.boxes.some(b => !b.name && Math.abs(b.z0) > 0.01) || S.walls.some(w => (w.z0 || 0) > 0.01);
  if (!raised) { move(d, false); return; }
  const by = fmt(d) === fmt(0) ? 'a fraction of an inch' : fmt(d), dir = d > 0 ? 'up' : 'down';
  openModal(`<h2>Set the floor</h2>
    <p>The floor moves ${dir} by <b>${by}</b>. Some of your walls or boxes are raised off it. What should happen to them${S.wires || S.devices || S.pipes ? ` and to the ${S.pipes ? (S.wires ? 'wiring and pipes' : 'pipes') : 'wiring'}` : ''}?</p>
    <p class="muted"><b>Keep them in place:</b> they stay where they are in the model, and their heights read ${by} ${d > 0 ? 'lower' : 'higher'}.<br><b>Keep their heights:</b> the numbers stay the same, so they move ${dir} with the floor.<br>Anything standing on the floor stays on it either way.</p>
    <div class="btnrow"><button class="primary" id="flPlace">Keep them in place</button><button class="plain" id="flNums">Keep their heights</button><button class="plain" id="mClose">Cancel</button></div>`);
  $('#mClose').onclick = closeModal;
  $('#flPlace').onclick = () => { closeModal(); move(d, false); };
  $('#flNums').onclick = () => { closeModal(); move(d, true); };
}
function move(d, keepHeights) {
  snapshot();
  S.underlay.dz = r3(S.underlay.dz - d);
  // Boxes made from STEP parts (they have a name) belong to the model and always go with it.
  for (const b of S.boxes) if (b.name || (!keepHeights && Math.abs(b.z0) > 0.01)) { b.z0 = r3(b.z0 - d); b.z1 = r3(b.z1 - d); }
  if (!keepHeights) for (const w of S.walls) {
    if (!((w.z0 || 0) > 0.01)) continue;
    const top = wh(w); w.z0 = Math.max(0, r3(w.z0 - d)); w.h = Math.max(w.z0 + 0.5, r3(top - d));
    for (const o of S.openings) if (o.wallId === w.id) { o.sill = Math.max(0, r3(o.sill - d)); o.head = Math.max(o.sill + 0.5, Math.min(r3(o.head - d), w.h)); }
  }
  // Measurements and text in the side views and in 3D stay where they are in the model, and so does where Top and Bottom cut it.
  for (const o of [...S.dims, ...S.labels]) for (const p of o.a ? [o.a, o.b, ...(o.to ? [o.to] : [])] : [o]) if (o.view === '3d') p.z = r3(p.z - d); else if (SIDES.includes(o.view)) p.y = r3(p.y + d);
  for (const k of ['tz', 'bz']) if (Number.isFinite(S.underlay[k])) S.underlay[k] = r3(S.underlay[k] - d);
  // Wiring and pipes too, except what lies on the floor.
  if (!keepHeights) for (const p of [...(S.wires || []).flatMap(w => w.pts), ...(S.devices || [])]) if (Math.abs(p.z) > 0.01) p.z = r3(p.z - d);
  if (S.load && S.load.axles) S.load.axles = { ...S.load.axles, z: r3(S.load.axles.z - d) };   // the wheels
  if (!keepHeights) for (const w of S.pipes || []) for (const p of [...w.pts, ...[w.a, w.b].filter(l => l && l.t === 'pipe').map(l => l.p)]) if (Math.abs(p.z - widthOf(w) / 2) > 0.01) p.z = r3(p.z - d);
  // The model stays where it is on screen; the floor line moves to it.
  followModel(-d);
  after(); toast(`Floor set. The model's lowest point is now at ${fmtZ(sectionLines()?.bb[2] ?? 0)}`);
}
