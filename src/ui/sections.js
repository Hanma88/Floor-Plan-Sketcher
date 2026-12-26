// The right side: what is selected, and then the totals of the whole plan. Each part folds away with its triangle, and its most
// important number still shows then. Which ones are unfolded is remembered on this computer, not in the plan. (The same goes for the
// weight of a box: load/panel.js.)
import { $ } from '../dom.js';

const KEY = 'floorplan-sections', TITLES = { elecBox: 'All wiring', waterBox: 'All water and air', loadBox: 'Total weight' }, ORDER = Object.keys(TITLES);
let open = { selPanel: true };
export const kept = id => !!open[id];
export const keep = (id, on) => { if (kept(id) === on) return; open[id] = on; try { localStorage.setItem(KEY, JSON.stringify(open)); } catch (e) { /* it is only a convenience */ } };
const foldOf = id => $(`#${id}`)?.closest('details');

// The part of the right side with this id, made when it is needed (on) and taken away when it isn't: the element to fill, or null.
export function section(id, on) {
  let box = $(`#${id}`); if (!on) { if (box) foldOf(id).remove(); return null; } if (box) return box;
  const d = document.createElement('details'); d.className = 'sec'; d.innerHTML = `<summary>${TITLES[id]}<span class="num"></span></summary><div id="${id}"></div>`;
  d.open = !!open[id]; d.addEventListener('toggle', () => keep(id, d.open));
  const next = ORDER.slice(ORDER.indexOf(id) + 1).map(foldOf).find(Boolean); if (next) next.before(d); else $('#side').append(d);
  return $(`#${id}`);
}
// The number next to its name. look: how many things need a look, bad: is one of them wrong?
export function sum(id, text, look = 0, bad = false) {
  const n = foldOf(id)?.querySelector('.num'); if (!n) return;
  n.textContent = look ? `${text}, ${look} to look at` : text; n.className = `num${bad ? ' bad' : look ? ' warn' : ''}`;
}
export function unfold(id) { const d = foldOf(id); if (d) d.open = true; }

export function initSections() {
  try { open = { ...open, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { /* then they are as at first */ }
  const d = foldOf('selPanel'); d.open = !!open.selPanel; d.addEventListener('toggle', () => keep('selPanel', d.open));
}
