// "Set the axles…": click the middle of two wheels, the front or the rear one first, in a side view that shows the vehicle from front to
// back. A model from a CAD program often has no wheels, but the openings for them show in the picture of its outside: meanwhile that is
// drawn over everything else.
import { H, mode, mouse, P, picking, S, set } from '../state.js';
import { after, snapshot } from '../history.js';
import { fmt } from '../units.js';
import { setMode, toS } from '../viewport.js';
import { setTool } from '../input/tools.js';
import { draw } from '../render/draw.js';
import { ELEV } from '../render/elevation.js';
import { SIDES, toward, viewOf } from '../sides.js';
import { drawPicture, tag } from '../step/draw.js';
import { toast } from '../ui/feedback.js';
import { openSidePicker } from '../ui/sidePicker.js';
import { body, LEAST, loadSet, setLoad } from './model.js';

export const TIRE = { r: 15.5, w: 9.5 };   // how big a wheel is drawn, in inches: about what vans have
export const axisIn = view => (view === 'front' || view === 'back' ? 'x' : 'y');   // the axis of the plan that a side view shows from left to right
let first = null;   // the wheel that was clicked already, as { h (to the right in the side view), z }

export function startAxles(named = false) {
  const b = body(); if (!b) { toast('Import a model or draw the walls of the vehicle first'); return; }
  const a = toward('front').a, [long, wide] = a === 'x' ? [b.w, b.d] : [b.d, b.w];
  // A vehicle is longer than it is wide. Here it isn't, so the front must be at another side.
  if (long < wide * 0.9 && !named) { openSidePicker(false, () => startAxles(true)); toast('First set which side is the front'); return; }
  if (!SIDES.includes(mode) || axisIn(mode) !== a) setMode(viewOf('left'));
  setTool('select'); first = null; set.picking('axles'); if (loadSet().hide) setLoad({ hide: false }); draw();
}
export const axleHint = () => `<b>Set the axles</b>: ${first ? 'now click the middle of a wheel on the other axle. How far apart they are shows at the pointer' : `click the middle of a wheel${S.underlay ? ', or of the opening for it' : ''}, front or rear. You can also type where they are, under “Vehicle’s numbers…”`}. Esc to cancel.`;
export function pickAxle(p) {
  const q = { h: p.x, z: -p.y }; if (!first) { first = q; draw(); return; }
  if (Math.abs(q.h - first.h) < LEAST) { toast('Click a wheel on the other axle, further along'); return; }
  const dir = ELEV[mode].h({ x: 1, y: 1 }), r2 = v => Math.round(v * 100) / 100, L = Math.abs(q.h - first.h); set.picking(null); snapshot();
  S.load = { ...S.load, axles: { a: axisIn(mode), p: [first, q].map(k => r2(k.h * dir)), z: r2((first.z + q.z) / 2) } };
  after(); toast(`Axles set, ${fmt(L)} apart. You can type it exactly under “Vehicle’s numbers…”`);
}
export function drawAxlePick(c, v) {
  if (picking !== 'axles') return; if (S.underlay) drawPicture(c, v, true);
  const at = q => toS({ x: q.h, y: -q.z }, v), wheel = q => { const s = at(q); c.beginPath(); c.arc(s.x, s.y, TIRE.r * v.scale, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.arc(s.x, s.y, 2.5, 0, Math.PI * 2); c.fill(); return s; };
  c.save(); c.strokeStyle = c.fillStyle = P.accent; c.lineWidth = 2; if (first) wheel(first);
  if (!mouse.in) { c.restore(); return; }
  const q = { h: mouse.w.x, z: -mouse.w.y }; c.setLineDash([6, 4]); c.lineWidth = 1.4; const s = wheel(q);
  c.beginPath(); c.moveTo(s.x, 0); c.lineTo(s.x, H); if (first) { const f = at(first); c.moveTo(f.x, f.y); c.lineTo(s.x, f.y); } c.stroke(); c.restore();
  tag(c, s.x + 12, s.y - 14, !first ? 'The middle of a wheel' : Math.abs(q.h - first.h) < LEAST ? 'Now one on the other axle' : `${fmt(Math.abs(q.h - first.h))} apart`, P.accent);
}
