// What can be done with what is selected: the menu of a right click on it in the drawing, in every view. It also opens under the ⋯ next to
// "Selected". What has a key works without the menu as well.
import { arrOf, byId, mode, picks, S } from '../state.js';
import { $ } from '../dom.js';
import { after, snapshot } from '../history.js';
import { canFlip, deleteSel, flipSel, isSel, selList, setSel, toggleVis } from '../selection.js';
import { isLevel, overhead } from '../sides.js';
import { duplicate } from '../input/clipboard.js';
import { inSpace, pickAll, sidesOf } from '../input/measure3d.js';
import { mover } from '../input/move.js';
import { startPlace } from '../input/place.js';
import { pileAt } from '../input/tools.js';
import { draw } from '../render/draw.js';
import { allClear, clearParts, dropParts, removeParts } from '../step/parts.js';
import { renderPanel } from './panel.js';
import { openPopup, popupUnder } from './popup.js';

const again = () => { renderPanel(); draw(); }, PLACED = ['wall', 'box', 'open', 'dev', 'zone'];   // what can be put at a distance from something
// Does this kind of thing show in the open view, so that a copy of it can go there? (With a door selected you can go on to a view without doors.)
const shows = t => (t === 'wall' || t === 'fill' ? mode === 'plan' : t === 'open' ? !isLevel(mode) : true);

// The entries, as openPopup takes them. off: why one can't be used in this view.
export function itemMenu() {
  const letGo = { id: 'none', text: 'Deselect', key: 'Esc', run: () => { dropParts(); setSel([]); again(); } };
  if (picks.units.length) return [{ id: 'clear', text: allClear() ? 'Make solid again' : 'Make transparent', key: 'T', run: clearParts }, null, letGo, { id: 'delete', text: 'Delete', key: 'Del', run: removeParts, danger: true }];
  const L = selList(); if (!L.length) return [];
  const [walls, boxes, dims] = ['wall', 'box', 'dim'].map(t => L.filter(i => i.type === t).map(i => byId(arrOf(t), i.id)).filter(Boolean)), many = L.length > 1, plan = mode === 'plan', space = mode === '3d', out = [];
  if (L.some(i => PLACED.includes(i.type))) {
    const m = !space && mover();
    out.push({ id: 'place', text: 'Place at a distance…', key: 'M', off: space ? 'not in 3D' : m && m.corners.length ? '' : 'only in Plan', run: startPlace },
      { id: 'copy', text: 'Duplicate', key: 'Ctrl+D', off: space ? 'not in 3D' : L.some(i => shows(i.type)) ? '' : 'only in Plan', run: duplicate }, null);
  }
  // The measurements of walls and boxes are only drawn in the plan, those of boxes also from above and below. In 3D there are none.
  const own = [...walls, ...boxes], sides = own.length > 1 || boxes.length ? 's' : '', lines = dims.filter(d => canFlip(d.id));
  if (own.length && !space) {
    const on = walls.every(w => !w.hide) && boxes.every(b => !b.hideDims);
    out.push({ id: 'dims', text: `Show measurement${sides}`, on, off: plan || (boxes.length && overhead()) ? '' : 'only in Plan', run: () => { snapshot(); for (const w of walls) w.hide = on; for (const b of boxes) b.hideDims = on; after(); } });
  }
  if (!space && (own.length || lines.length)) out.push({ id: 'flip', text: own.length ? `Flip measurement side${sides}` : 'Flip to the other side', key: 'F', off: plan || lines.length ? '' : 'only in Plan', run: flipSel });
  if (walls.length) out.push({ id: 'hide', text: `${walls.every(w => w.invis) ? 'Show' : 'Hide'} wall${walls.length > 1 ? 's' : ''}`, key: 'I', run: () => toggleVis(walls) });
  if (walls.length && !many && S.settings.wallAlign !== 'center') out.push({ id: 'swap', text: 'Move to the other side of its line', run: () => { snapshot(); walls[0].tflip = !walls[0].tflip; after(); } });
  out.push(null);
  if (dims.length && dims.length === L.length && dims.every(inSpace)) { const all = [...new Set(dims.flatMap(sidesOf))]; if (all.length > dims.length) out.push({ id: 'sides', text: 'Select all sides', run: () => { pickAll(all); again(); } }); }
  if (many) out.push(letGo);
  return [...out, { id: 'delete', text: many ? 'Delete all' : 'Delete', key: 'Del', run: deleteSel, danger: true }];
}
// A right click on this item (null: on the selected part of the model), at x, y in the window. It gets selected first, unless it is one of
// several that are. sp: where that is on the drawing, in a flat view.
export function menuFor(item, x, y, sp) {
  if (item && !isSel(item.type, item.id)) { dropParts(); setSel([item]); if (sp && item.type === 'box') pileAt(sp); again(); }
  if (item || picks.units.length) openPopup(itemMenu(), x, y);
}
export function initItemMenu() { $('#selMore').onclick = e => { e.preventDefault(); popupUnder(e.currentTarget, itemMenu()); }; }
