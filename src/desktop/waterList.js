// The water parts list (File > Water parts list…, or the button in "All water and air"): what there is to
// buy, what the tanks hold, and where every pipe, hose and duct starts and ends, how long and how big it is and how far a drain
// goes down. On screen and as a PDF or on paper.
import { S } from '../state.js';
import { fmt } from '../units.js';
import { DARK, LIGHT } from '../render/palette.js';
import { closeModal, esc, openModal, toast } from '../ui/feedback.js';
import { feetText } from '../elec/circuits.js';
import { itemOf, KINDS } from '../elec/model.js';
import { gallonText, plumbing, sizeText } from '../water/check.js';
import { isWet, kindAt, PIPES, pipesAt, pipeTag, sizeOf, water, widthOf } from '../water/model.js';
import { find } from '../water/panel.js';
import { turns } from '../water/slope.js';
import { bindPages, pagesHtml, tablePages } from './tables.js';

const ORDER = () => Object.keys(PIPES);
// The lines of the list, by kind and number: a text per column, and what needs a look.
export function waterRows() {
  const o = ORDER(); return [...plumbing().lines.values()].sort((a, b) => o.indexOf(a.w.sys) - o.indexOf(b.w.sys) || a.w.n - b.w.n).map(r => {
    const own = typeof r.w.label === 'string' && r.w.label.trim();
    return { id: r.w.id, sys: r.w.sys, color: LIGHT.wire[r.w.sys], n: pipeTag(r.w), kind: PIPES[r.w.sys].name, from: r.from.name, to: r.to.name + (own ? ` (${own})` : ''), length: feetText(r.feet), size: sizeText(r.size), fall: r.short ? 'too low' : r.gravity ? fmt(r.from.p.z - r.to.p.z) : '–', notes: r.notes, bad: r.bad };
  });
}
export const tankRows = () => plumbing().tanks.map(t => [t.name, `${gallonText(t.gallons)}, ${Math.round(t.pounds / 5) * 5} lb when full${t.usable === null ? '' : ` (${gallonText(t.usable)} before it comes back up)`}`]);
// What there is to buy: [what, how much].
export function toBuy() {
  const L = [...plumbing().lines.values()], out = [], o = ORDER(), by = (R, key) => [...Map.groupBy(R, key)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)), sum = (R, f) => R.reduce((s, r) => s + f(r), 0);
  const kinds = by(L, r => o.indexOf(r.w.sys) * 1000 + r.size), add = (what, n) => { if (n) out.push([what, String(n)]); }, soft = ['fill', 'vent', 'duct'];
  for (const [, R] of kinds) out.push([`${sizeText(R[0].size)} ${PIPES[R[0].w.sys].sold}`, feetText(sum(R, r => r.feet))]);
  // Hot and cold use the same fittings. Hoses and ducts bend.
  const tube = by(L.filter(r => ['cold', 'hot'].includes(r.w.sys)), r => r.size), pipe = by(L.filter(r => r.w.sys === 'drain'), r => r.size), ends = r => [r.w.a, r.w.b].filter(l => l && l.t !== 'pipe').length;
  for (const [d, R] of tube) { add(`${sizeText(d)} PEX elbows (or bend the pipe)`, sum(R, r => turns(r.pts))); add(`${sizeText(d)} PEX connections to tanks, faucets and so on`, sum(R, ends)); }
  for (const [d, R] of pipe) { add(`${sizeText(d)} drain elbows`, sum(R, r => turns(r.pts))); add(`${sizeText(d)} drain connections`, sum(R, ends)); }
  for (const [k, R] of by(L.flatMap(r => [r.w.a, r.w.b].filter(l => l && l.t === 'pipe').map(l => ({ r, on: itemOf(l) }))).filter(q => q.on), q => `${soft.includes(q.on.sys) ? 2 : q.on.sys === 'drain' ? 1 : 0} ${sizeOf(q.on)} ${q.r.size}`)) {
    const { on, r } = R[0]; add(`${sizeText(sizeOf(on))}${r.size === sizeOf(on) ? '' : ` × ${sizeText(r.size)}`} ${{ drain: 'drain', fill: 'hose', vent: 'hose', duct: 'duct' }[on.sys] || 'PEX'} tees`, R.length, k);
  }
  for (const [d, R] of by(L.filter(r => r.gravity && r.w.sys === 'drain' && ['sink', 'shower'].includes(kindAt(r.w[r.low ? 'a' : 'b']))), r => r.size)) add(`${sizeText(d)} traps, for sinks and showers`, R.length);
  for (const [d, R] of by((S.devices || []).filter(d => d.kind === 'valve').map(d => ({ size: Math.max(0, ...pipesAt('dev', d.id).map(sizeOf)) })), q => q.size)) add(`${d ? `${sizeText(d)} ` : ''}valves`, R.length);
  for (const [k, { name }] of Object.entries(KINDS)) if (KINDS[k].lines && k !== 'valve') add(`${name}s`, (S.devices || []).filter(d => d.kind === k).length);
  for (const [d, R] of by(L.filter(r => r.holes.length), r => Math.ceil(widthOf(r.w) * 8 - 0.01) / 8)) add(`Holes through the floor, at least ${sizeText(d)} wide`, sum(R, r => r.holes.length));
  return out;
}
// What is missing at tanks, sinks and so on, as one text each.
const missing = () => plumbing().look.filter(q => !q.tag);
const about = () => `Lengths follow every bend and include ${water().slack}% extra for cutting. A drain’s “goes down” is from its start to its end.`;
const CARE = 'These numbers are for planning. They are not a check against any plumbing code. Check sizes, slopes and traps against the instructions of what you buy.';
const COLS = [{ k: 'n', name: 'Line', w: 36, left: true }, { k: 'kind', name: 'Carries', w: 58, left: true }, { k: 'from', name: 'From' }, { k: 'to', name: 'To' }, { k: 'length', name: 'Length', w: 60 }, { k: 'size', name: 'Size', w: 52 }, { k: 'fall', name: 'Goes down', w: 70 }];
export const waterPages = (rows, paper) => tablePages({ paper, kind: 'Water parts list', cols: COLS, rows, first: [{ title: 'To buy', rows: toBuy(), wide: 290 }, { title: 'Tanks', rows: tankRows(), wide: 290 }], foot: [...missing().map(q => `${q.name}: ${q.t}.`), about(), CARE] });

export function openWaterList() {
  const rows = waterRows(), tanks = tankRows(), buy = toBuy(), todo = missing(); if (!rows.length && !tanks.length && !(S.devices || []).some(isWet)) { toast('Draw a pipe first, with the Water tool (P)'); return; }
  const table = (title, L) => (L.length ? `<p class="lookHead">${title}</p><div class="wireSums${L.length > 5 ? ' two' : ''}">${L.map(([a, b]) => `<div class="fitRow"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}</div>` : '');
  openModal(`<h2>Water parts list</h2><div id="ilTable">${table('To buy', buy)}${table('Tanks', tanks)}${rows.length ? `<p class="lookHead">Every pipe and duct</p><table class="items wires pipes"><thead><tr><th></th>${COLS.map(c => `<th>${c.name}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((r, i) => `<tr data-i="${i}"${r.notes.length ? ' class="noted"' : ''} title="Show it in the drawing"><td><span class="chip" style="background:${esc(DARK.wire[r.sys])}"></span></td>${COLS.map(c => `<td>${esc(r[c.k])}</td>`).join('')}</tr>${r.notes.length ? `<tr class="under" data-i="${i}"><td></td><td colspan="${COLS.length}">${r.notes.map(n => `<div class="${n.bad ? 'bad' : 'muted'}">${esc(n.t)}</div>`).join('')}</td></tr>` : ''}`).join('')}</tbody></table>` : ''}
    ${todo.length ? `<p class="lookHead">Still to look at</p>${todo.map(q => `<p class="muted${q.bad ? ' bad' : ''}">${esc(`${q.name}: ${q.t}`)}.</p>`).join('')}` : ''}</div>
    <p class="muted" id="ilNote">${esc(about())}${rows.length ? ' Click a line to find it in the drawing.' : ''}</p><p class="muted">${CARE}</p>${pagesHtml()}`);
  document.querySelectorAll('#ilTable tbody tr').forEach(tr => { tr.onclick = () => { const r = rows[tr.dataset.i]; closeModal(); if ((S.pipes || []).some(w => w.id === r.id)) find({ type: 'pipe', id: r.id }); }; });
  bindPages('water parts list', paper => waterPages(rows, paper));
}
