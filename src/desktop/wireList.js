// The wire list (File > Wire list…, or the button in "All wiring"): where every wire starts and ends,
// what it carries, how long it is, its size and its fuse, and how much wire of each size that is together. On screen and as
// a PDF or on paper.
import { lineTool, S } from '../state.js';
import { setSel } from '../selection.js';
import { setTool } from '../input/tools.js';
import { renderPanel } from '../ui/panel.js';
import { draw } from '../render/draw.js';
import { DARK, LIGHT } from '../render/palette.js';
import { closeModal, esc, openModal, toast } from '../ui/feedback.js';
import { ampsText, circuits, feetText, fuseText, wattsText } from '../elec/circuits.js';
import { elec, setElec, SYS } from '../elec/model.js';
import { GAUGES } from '../elec/size.js';
import { bindPages, pagesHtml, tablePages } from './tables.js';

// How the wire is bought, per kind of power: direct current and solar as two wires, plus and minus.
const sold = sys => (sys === 'pv' ? 'solar wire' : SYS[sys].ac ? 'AC cable with ground' : 'DC wire');
// The lines of the list, by number: a text per column, and what needs a look.
export function wireRows() {
  return [...circuits().values()].sort((a, b) => a.w.n - b.w.n).map(r => {
    const z = r.size, own = typeof r.w.label === 'string' && r.w.label.trim();
    return { id: r.w.id, sys: r.w.sys, color: LIGHT.wire[r.w.sys], n: String(r.w.n), power: SYS[r.w.sys].name, from: r.from.name, to: r.to.name + (own ? ` (${own})` : ''), load: z ? `${wattsText(r.load.watts)}, ${ampsText(z.amps)}` : '?', length: feetText(r.feet), gauge: z && z.use ? `${z.use} AWG` : '?', fuse: fuseText(r) || '?', notes: r.notes, bad: r.bad, feet: r.feet, use: z && z.use };
  });
}
// How much of each size that is together, the thickest first: [what, how long].
export function wireTotals(rows) {
  const sum = new Map(); for (const r of rows) if (r.use) { const k = `${r.use} AWG ${sold(r.sys)}`; sum.set(k, { feet: (sum.get(k)?.feet || 0) + r.feet, use: r.use, two: !SYS[r.sys].ac }); }
  return [...sum].sort(([a, p], [b, q]) => GAUGES.indexOf(q.use) - GAUGES.indexOf(p.use) || a.localeCompare(b)).map(([k, t]) => [k, feetText(t.feet) + (t.two ? ' each of plus and minus' : '')]);
}
const about = () => `Lengths are one way and include ${elec().slack}% extra. Every line is one plus and one minus wire, or one AC cable. Put each fuse or breaker as close as you can to where it says.`;
const CARE = 'These sizes are for planning. They come from published tables and are not a check against any electrical code. Have an electrician check them before you buy or connect anything.';
const COLS = [{ k: 'n', name: 'Wire', w: 32, left: true }, { k: 'power', name: 'Power', w: 46, left: true }, { k: 'from', name: 'From' }, { k: 'to', name: 'To' }, { k: 'load', name: 'Carries', w: 92 }, { k: 'length', name: 'Length', sub: 'one way', w: 48 }, { k: 'gauge', name: 'Size', w: 60, gap: 14 }, { k: 'fuse', name: 'Fuse or breaker' }];
export const wirePages = (rows, paper) => tablePages({ paper, kind: 'Wire list', cols: COLS, rows, sums: { title: 'Wire to buy', rows: wireTotals(rows) }, foot: [about(), CARE] });

export function openWireList() {
  const rows = wireRows(), sums = wireTotals(rows); if (!rows.length) { toast('Draw a wire first, with the Wiring tool (E)'); return; }
  openModal(`<h2>Wire list</h2><div id="ilTable"><table class="items wires"><thead><tr><th></th><th>Wire</th><th>Power</th><th>From</th><th>To</th><th>Carries</th><th>Length</th><th>Size</th><th>Fuse or breaker</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr data-i="${i}"${r.notes.length ? ' class="noted"' : ''} title="Show it in the drawing"><td><span class="chip" style="background:${esc(DARK.wire[r.sys])}"></span></td>${COLS.map(c => `<td>${esc(r[c.k])}</td>`).join('')}</tr>${r.notes.length ? `<tr class="under" data-i="${i}"><td></td><td colspan="8">${r.notes.map(n => `<div class="${n.bad ? 'bad' : 'muted'}">${esc(n.t)}</div>`).join('')}</td></tr>` : ''}`).join('')}</tbody></table>
    ${sums.length ? `<p class="lookHead">Wire to buy</p><div class="wireSums">${sums.map(([a, b]) => `<div class="fitRow"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}</div>` : ''}</div>
    <p class="muted" id="ilNote">${esc(about())} Click a line to find it in the drawing.</p><p class="muted">${CARE}</p>${pagesHtml()}`);
  document.querySelectorAll('#ilTable tbody tr').forEach(tr => {
    tr.onclick = () => {
      const r = rows[tr.dataset.i], e = elec(); closeModal(); if (lineTool()) setTool('select');
      if (e.hide || e.off.includes(r.sys)) setElec({ hide: false, off: e.off.filter(k => k !== r.sys) });
      if (S.wires.some(w => w.id === r.id)) setSel([{ type: 'wire', id: r.id }]); renderPanel(); draw();
    };
  });
  bindPages('wire list', paper => wirePages(rows, paper));
}
