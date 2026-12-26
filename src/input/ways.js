// The Measure tool in one direction only: up and down, side to side or front to back. The second click then only says how far: the line
// goes straight from the first point until it is level with the spot that was clicked, so it can also end in the open air. The direction is
// chosen in a small box over the drawing, or with Tab, and stays until it is changed (measuring.way in state.js; it isn't saved).
import { dimDraft, measuring, mode, tool } from '../state.js';
import { $, wrap } from '../dom.js';
import { toward } from '../sides.js';
import { draw } from '../render/draw.js';
import { ELEV } from '../render/elevation.js';
import { refreshHover } from './tools.js';

const WAYS = { any: 'Any way', up: 'Up and down', side: 'Side to side', front: 'Front to back' };
// The axis of the plan that each goes along: 0 x, 1 y, 2 height. Where the front is depends on the names of the sides.
export const axisOf = way => (way === 'any' ? null : way === 'up' ? 2 : toward(way === 'front' ? 'front' : 'left').a === 'x' ? 0 : 1);
export const axisName = k => WAYS[Object.keys(WAYS).find(w => axisOf(w) === k)];
// Which axis goes across the drawing of a flat view, and which one up and down it.
const drawn = () => (mode === 'plan' ? [0, 1] : [ELEV[mode].H.k, ELEV[mode].V.k]);
// The choices in this view. One that a flat view can't show counts as "any way" there, and comes back in the next view that can.
const waysHere = () => Object.keys(WAYS).filter(w => w === 'any' || mode === '3d' || drawn().includes(axisOf(w)));
const wayNow = () => (waysHere().includes(measuring.way) ? measuring.way : 'any');
export const wayAxis = () => axisOf(wayNow());   // null: any way
export const wayName = () => (wayNow() === 'any' ? '' : WAYS[wayNow()].toLowerCase());
export const noWay = () => `There is no distance ${wayName()} between those two spots`;
// In a flat view: straight from a in the chosen direction, until it is level with p.
export const straight = (a, p) => (drawn()[0] === wayAxis() ? { x: p.x, y: a.y } : { x: a.x, y: p.y });

function choose(way) {
  measuring.way = way; if (dimDraft && dimDraft.b) delete dimDraft.b;   // the second point can be clicked again
  syncWays(); refreshHover(); draw();
}
// Tab: the next direction. False when this isn't the Measure tool.
export function nextWay(by) { if (tool !== 'dim') return false; const L = waysHere(); choose(L[(L.indexOf(wayNow()) + by + L.length) % L.length]); return true; }

// The box. In the flat views an arrow shows which way each goes on the drawing.
export function syncWays() {
  let box = $('#wayBox'); if (tool !== 'dim') { if (box) box.style.display = 'none'; return; }
  if (!box) { box = document.createElement('div'); box.id = 'wayBox'; wrap.insertBefore(box, $('#hint')); }
  const now = wayNow(), arrow = w => (mode === '3d' || w === 'any' ? '' : `<i>${drawn()[0] === axisOf(w) ? '↔' : '↕'}</i>`);
  box.style.display = 'block';
  box.innerHTML = `<b>Measure</b><div class="chips">${waysHere().map(w => `<button class="plain${w === now ? ' on' : ''}" data-way="${w}">${WAYS[w]}${arrow(w)}</button>`).join('')}</div><p class="muted"><kbd>Tab</kbd> for the next one</p>`;
  box.querySelectorAll('button').forEach(b => { b.onclick = () => choose(b.dataset.way); });
}
