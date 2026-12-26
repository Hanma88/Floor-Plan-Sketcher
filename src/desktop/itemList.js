// The item list (File > Item list…). Every box, door and window with its sizes, and every outlet, light,
// switch and fuse panel, on screen and as a PDF or on paper. Items that are the same (name, color, sizes and height) are
// one line with a quantity.
import { byId, S } from '../state.js';
import { $ } from '../dom.js';
import { fmt, fmtZ, fracIn } from '../units.js';
import { setSel } from '../selection.js';
import { pickBox } from '../input/tools.js';
import { renderPanel } from '../ui/panel.js';
import { draw } from '../render/draw.js';
import { boxColor, boxName } from '../render/boxLook.js';
import { closeModal, esc, openModal, toast } from '../ui/feedback.js';
import { tidy } from '../step/parts.js';
import { KINDS } from '../elec/model.js';
import { isLoad } from '../load/model.js';
import { bindPages, pagesHtml, tablePages } from './tables.js';

// A box made from a part of the model only counts as the user's own once it has been given a name.
const isPart = b => !!b.name && !boxName(b);

// The lines of the list: { name, named, color, n, w, d, h, z (texts), ids }, by name, those without one last.
export function itemRows(parts) {
  const rows = new Map();
  const add = (type, id, r, same = r) => {
    const k = JSON.stringify([type, same]), o = rows.get(k);
    if (o) { o.n++; o.ids.push({ type, id }); if (o.z !== r.z) o.z = 'varies'; } else rows.set(k, { ...r, n: 1, ids: [{ type, id }] });
  };
  for (const b of S.boxes) {
    if (isPart(b) && !parts) continue;
    add('box', b.id, { name: boxName(b) || (b.name ? tidy(b.name) : 'Box without a name'), named: !!(boxName(b) || b.name), color: boxColor(b), w: fmt(b.w), d: fmt(b.d), h: fmt(b.z1 - b.z0), z: fmtZ(b.z0) });
  }
  for (const o of S.openings) {
    const w = byId(S.walls, o.wallId); if (!w || w.invis) continue;
    add('open', o.id, { name: o.kind === 'window' ? 'Window' : 'Door', named: true, color: null, w: fmt(o.width), d: '–', h: fmt(o.head - o.sill), z: fmt(o.sill) });
  }
  // Devices have no sizes, and lights on a curved ceiling are all at another height: only the name counts.
  for (const d of (S.devices || []).filter(d => !isLoad(d))) { const name = (typeof d.label === 'string' && d.label.trim()) || KINDS[d.kind].name; add('dev', d.id, { name, named: true, color: null, w: '–', d: '–', h: '–', z: fmtZ(d.z) }, [name, d.kind]); }
  return [...rows.values()].sort((a, b) => b.named - a.named || a.name.localeCompare(b.name, undefined, { numeric: true }) || b.n - a.n);
}
const total = rows => { const n = rows.reduce((s, r) => s + r.n, 0); return `${n} item${n === 1 ? '' : 's'}`; };
const note = () => `Width is left to right and depth is top to bottom, as in the plan. Sizes are rounded to ${fracIn(S.settings.prec)}".`;
const COLS = [{ k: 'name', name: 'Item' }, { k: 'n', name: 'Qty', w: 44 }, { k: 'w', name: 'Width', sub: 'left to right', w: 84 }, { k: 'd', name: 'Depth', sub: 'top to bottom', w: 88 }, { k: 'h', name: 'Height', w: 78 }, { k: 'z', name: 'Bottom', sub: 'above the floor', w: 92 }];
export const listPages = (rows, paper) => tablePages({ paper, kind: 'Item list', cols: COLS, rows: rows.map(r => ({ ...r, faint: !r.named })), foot: [`${total(rows)}. ${note()}`] });

// ---- the window ----
export function openItemList() {
  const some = S.boxes.some(isPart); let parts = false, rows = itemRows(parts);
  if (!rows.length && !some) { toast('Draw a box first. The list shows every box with its sizes'); return; }
  openModal(`<h2>Item list</h2><div id="ilTable"></div>
    ${some ? '<div class="row"><label class="cb"><input type="checkbox" id="ilParts"> Include boxes made from parts of the imported model</label></div>' : ''}
    <p class="muted" id="ilNote"></p>${pagesHtml()}`);
  const show = () => {
    rows = itemRows(parts); const blank = rows.filter(r => !r.named).reduce((s, r) => s + r.n, 0);
    $('#ilTable').innerHTML = `<table class="items"><thead><tr><th></th><th>Item</th><th>Qty</th><th>Width</th><th>Depth</th><th>Height</th><th>Bottom</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr data-i="${i}" title="Show it in the drawing"><td><span class="chip"${r.color ? ` style="background:${esc(r.color)}"` : ''}></span></td><td class="${r.named ? '' : 'muted'}">${esc(r.name)}</td>${['n', 'w', 'd', 'h', 'z'].map(k => `<td>${esc(String(r[k]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    $('#ilNote').textContent = `${total(rows)}. ${note()} Click a line to find it in the drawing.${blank ? ` ${blank} without a name: select a box to name it on the right side.` : ''}`;
    $('#ilSave').disabled = $('#ilPrint').disabled = !rows.length;
    document.querySelectorAll('#ilTable tbody tr').forEach(tr => { tr.onclick = () => { const L = rows[tr.dataset.i].ids; closeModal(); if (L.length === 1 && L[0].type === 'box') pickBox(L[0].id, []); else { setSel(L); renderPanel(); draw(); } }; });
  };
  bindPages('item list', paper => listPages(rows, paper));
  if (some) $('#ilParts').onchange = e => { parts = e.target.checked; show(); };
  show();
}
