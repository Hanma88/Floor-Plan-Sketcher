// The distances around the selected box (step/fit.js) can be changed: click a number, type another one, and the box moves straight along
// that line until it is exactly that far from what is there. In every view that shows them, with Select. A press on a number that turns
// out to be a drag does what it always does there.
import { byId, drag, gaps, hist, mode, redoStack, S, sel, tool, view } from '../state.js';
import { $, ctx, wrap } from '../dom.js';
import { after } from '../history.js';
import { noLen, parseZ } from '../units.js';
import { draw } from '../render/draw.js';
import { gaps3D } from '../render/over3d.js';
import { gapSays, gapsFlat, gapText, intoText, room, thingOf } from '../step/fit.js';
import { esc, toast } from '../ui/feedback.js';
import { hideBox, placeBox } from './floating.js';
import { shiftBox } from './move.js';
import { refreshHover } from './tools.js';

const shown = () => (mode === '3d' ? gaps3D(ctx) : gapsFlat(ctx, view));
export const gapsShown = () => shown().length > 0;
// The distance whose number is at sp, as in gapsFlat, or null. near: how far beside the number still counts.
export function gapAt(sp, near = 3) {
  let best = null, least = Infinity; if (tool !== 'select' || drag) return best;
  for (const g of shown()) {
    const t = g.tag, x = Math.abs(sp.x - t.x), y = Math.abs(sp.y - t.y), d = Math.hypot(x, y);
    if (x <= t.w / 2 + near && y <= t.h / 2 + near && d < least) { least = d; best = g; }
  }
  return best;
}
// The pointer is on this one, or on none. True when that has changed.
export function overGap(g) { const i = g ? g.i : null, other = gaps.over !== i; gaps.over = i; return other; }

// A click on one: the box to type in shows what it is now. For a side that goes into the model it offers 0: just out of it.
export function openGap(g, sp) {
  gaps.open = { id: sel.id, i: g.i, was: gapSays(g.s) }; gaps.over = null;
  const box = $('#gapBox'); box.value = g.s.into ? gapText(0) : gapSays(g.s); placeBox(box, sp); box.focus(); box.select(); draw();
}
export function closeGap() { if (!gaps.open) return; gaps.open = null; hideBox($('#gapBox')); refreshHover(); draw(); }
// A number without a unit means what the number on the drawing is in: 2 for 2⅜" is 2 inches, also when the grid is in feet.
const read = (t, was) => parseZ(/[^\d\s./½¼¾⅛⅜⅝⅞−-]/.test(t) || was.includes("'") ? t : t + '"');
function apply() {
  const { id, i, was } = gaps.open, text = $('#gapBox').value.trim(), b = byId(S.boxes, id), side = () => { const r = b && room(b); return r && r.sides[i]; }, s = side(), want = read(text, was);
  if (!s || text === was) { closeGap(); return; }
  if (!(want >= 0)) { toast(want < 0 ? 'Type 0 or more' : noLen(text, 'Could not read that. Try 2 or 1\'6"')); return; }
  const by = (s.into ? -s.into : s.d) - want, v = [0, 0, 0], pre = JSON.stringify(S); v[i % 3] = i < 3 ? 0 - by : by; closeGap(); if (Math.abs(by) < 1e-6) return;
  const all = shiftBox(b, v); if (JSON.stringify(S) !== pre) { hist.push(pre); redoStack.length = 0; after(); }
  // It can end up at another distance than the one that was typed: it stops at the floor, or something that reached into it before is nearer now.
  const n = side(); if (!n || (!n.into && Math.abs(n.d - want) < 0.01)) return; const what = thingOf(n);
  if (!all) toast(n.into ? `It stops at the floor, and still goes ${intoText(n.into)} into the model` : `It stops at the floor, ${gapText(n.d)} from ${what}`);
  else if (!n.into) toast(`${what[0].toUpperCase() + what.slice(1)} is nearer now: ${gapText(n.d)} away`);
}
// What the hint says while the pointer is on a number, or one is being typed. Nothing otherwise.
export function gapHint() {
  const i = gaps.open ? gaps.open.i : gaps.over, g = i !== null && shown().find(q => q.i === i); if (!g) return '';
  const { s } = g, to = esc(thingOf(s));
  if (gaps.open) return `Type how far the box should be from ${to}, then press Enter: it moves there.${s.into ? ' With 0 it is right against it.' : ''} Esc to cancel.`;
  return s.into ? `It goes <b>${intoText(s.into)}</b> into the model here. Click to type how far away it should be, and the box moves there.` : `<b>${gapSays(s)}</b> to ${to}. Click to type another distance, and the box moves there.`;
}

export function initGaps() {
  const box = $('#gapBox');
  box.addEventListener('keydown', e => { if (e.key === 'Enter') apply(); else if (e.key === 'Escape') closeGap(); });
  box.addEventListener('blur', closeGap);
  // After a tap with a finger the browser also makes up a click with a mouse. That one must not take the keyboard away from the box.
  wrap.addEventListener('mousedown', e => { if (gaps.open && e.target !== box && e.sourceCapabilities?.firesTouchEvents) e.preventDefault(); });
}
