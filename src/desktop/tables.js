// What the item list, the wire list, the water parts list and the weight list share. A list as pages for a PDF or for paper (a table with its
// header on every page), and the bottom of their windows: which paper, Save PDF, Print and Close.
import { $ } from '../dom.js';
import { closeModal, esc, toast } from '../ui/feedback.js';
import { contentArea, fitText, FONT, loadPref, pageSize, PAPERS, sheet } from './print.js';
import { currentBaseName, currentName, showError } from './document.js';

const SHEETS = ['letter', 'legal', 'a4'], r1 = v => Math.round(v * 10) / 10, F = `11px ${FONT}`, F2 = `8.5px ${FONT}`;
// A text on at most `most` lines.
function lines(text, font, w, most = 2) {
  const words = text.split(' '), out = []; let i = 0;
  while (i < words.length) {
    if (out.length === most - 1) { out.push(fitText(words.slice(i).join(' '), font, w)); break; }
    let a = words[i++]; while (i < words.length && fitText(`${a} ${words[i]}`, font, w) === `${a} ${words[i]}`) a += ` ${words[i++]}`;
    out.push(fitText(a, font, w));
  }
  return out;
}

// cols: from left to right { k, name, sub, w (its width; without one it shares the room that is left, and its text can take
// two lines), left (not aligned right), gap (room after it) }. rows: for every line a text per column, and color (a square in front of it), faint,
// strong, over (a thick line above it) and notes (small, under it: { t, bad }). sums: { title, rows: [what, how much], wide (room for the first of those) }, a second
// table under it, or several. first: the same, but over it. foot: small texts at the end. Returns { pw, ph, svgs } in inches.
export function tablePages({ paper, kind, cols, rows, sums = [], first = [], foot }) {
  const [pw, ph] = pageSize({ paper, landscape: false }), p = contentArea(pw, ph), from = p.x + 24, right = p.x + p.w - 4, open = cols.filter(c => !c.w).length;
  const share = (right - from - cols.reduce((s, c) => s + (c.w || 0), 0)) / (open || 1), at = []; let x = from;
  for (const c of cols) { const w = c.w || share; at.push({ ...c, x, end: x + w - (c.gap || 0), width: w, start: c.left || !c.w }); x += w; }
  const t = (px, y, s, o = '') => `<text x="${r1(px)}" y="${r1(y)}" font-size="11" fill="#111827" ${o}>${esc(s)}</text>`, small = 'style="font-size:8.5px;fill:#6b7280"', bad = 'style="font-size:8.5px;fill:#b91c1c"';
  const put = (c, y, s, o = '') => (c.start ? t(c.x, y, s, o) : t(c.end, y, s, `text-anchor="end" ${o}`)), line = (y, o) => `<line x1="${r1(p.x)}" y1="${r1(y)}" x2="${r1(p.x + p.w)}" y2="${r1(y)}" ${o}/>`;
  const head = (y = p.y + 14) => [...at.flatMap(c => [put(c, y, c.name, 'font-weight="700"'), c.sub ? put(c, y + 11, c.sub, small) : '']), line(y + 17, 'stroke="#374151" stroke-width="1"')];
  const top = p.y + 31, end = p.y + p.h - 30, pages = []; let out = null, y = Infinity, table = !first.length;   // table: every page starts with its header
  const room = h => { if (y + h > end) { out = table ? head() : []; pages.push(out); y = table ? top : p.y - 8; } };
  const small2 = L => { for (const { title, rows: R, wide = 190 } of L) if (R.length) { room(60); y += 24; out.push(t(from, y, title, 'font-weight="700"')); y += 5; for (const [a, b] of R) { room(17); y += 15; out.push(t(from, y, fitText(a, F, wide - 8)), t(from + wide, y, fitText(b, F, right - from - wide))); } y += 4; } };
  small2(first); if (first.length && rows.length) { table = true; if (y + 90 > end) y = Infinity; else { out.push(...head(y + 32)); y += 49; } }
  for (const r of rows) {
    const text = at.map(c => (c.w ? [String(r[c.k])] : lines(String(r[c.k]), F, c.width - 8))), n = Math.max(...text.map(l => l.length)), notes = (r.notes || []).flatMap(q => lines(q.t, F2, right - from, 3).map(s => ({ s, bad: q.bad }))), h = 9 + n * 13 + notes.length * 11;
    room(h); if (r.over) out.push(line(y, 'stroke="#374151" stroke-width="1"'));
    if (r.color) out.push(`<rect x="${r1(p.x + 5)}" y="${r1(y + 5)}" width="12" height="12" rx="2" fill="${esc(r.color)}" stroke="#374151" stroke-width="0.5"/>`);
    at.forEach((c, i) => text[i].forEach((s, k) => out.push(put(c, y + 15 + k * 13, s, r.strong ? 'font-weight="700"' : r.faint && !c.w ? 'font-style="italic"' : ''))));
    notes.forEach((q, k) => out.push(t(from, y + 15 + (n - 1) * 13 + 11 * (k + 1), q.s, q.bad ? bad : small)));
    y += h; out.push(line(y, 'stroke="#d1d5db" stroke-width="0.6"'));
  }
  small2([sums].flat());
  y += 7; for (const s of foot.flatMap(f => [...lines(f, F2, p.w - 10, 6), null])) { if (s === null) { y += 4; continue; } room(11); y += 11; out.push(t(p.x + 5, y, s, small)); }
  const title = currentBaseName() === 'Untitled' ? 'Floor plan' : currentBaseName();
  return { pw, ph, svgs: pages.map((c, i) => sheet({ pw, ph }, { title, sub: `${kind} · ${currentName()}`, mid: () => (pages.length > 1 ? `<text x="${r1(pw * 48)}" y="${r1(ph * 96 - 48 - 26)}" text-anchor="middle" font-size="10" fill="#4b5563">Page ${i + 1} of ${pages.length}</text>` : ''), note: '' }, c.join('\n'))) };
}

// The bottom of a list's window. bindPages wires it up: make(paper) gives the pages (tablePages), name is for the file.
export const pagesHtml = () => {
  const pref = loadPref().paper, paper = SHEETS.includes(pref) ? pref : pref === 'a3' ? 'a4' : 'letter';
  return `<div class="row ilPaper"><label for="ilPaper">Paper</label><select id="ilPaper">${PAPERS.filter(p => SHEETS.includes(p.id)).map(p => `<option value="${p.id}"${p.id === paper ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}</select></div>
    <div class="btnrow"><button class="primary" id="ilSave">Save PDF…</button><button class="plain" id="ilPrint">Print…</button><button class="plain" id="mClose">Close</button></div>`;
};
export function bindPages(name, make) {
  const pages = () => { const { pw, ph, svgs } = make($('#ilPaper').value), b = currentBaseName(); return { svgs, widthIn: pw, heightIn: ph, suggest: `${b === 'Untitled' ? 'Floor plan' : b} - ${name}` }; };
  $('#mClose').onclick = closeModal;
  $('#ilSave').onclick = async () => {
    const r = await window.desktop.savePdf(pages());
    if (r && r.error) showError('Could not save the PDF', r.error); else if (r) { closeModal(); toast(`Saved ${r.name}`); }
  };
  $('#ilPrint').onclick = async () => {
    const r = await window.desktop.printPage(pages());
    if (r && !r.ok && r.reason && !/cancel/i.test(r.reason)) showError('Could not print', r.reason); else if (r && r.ok) closeModal();
  };
}
