// Export PDF / Print at an exact scale (for example ¼" = 1'-0"), and Save image.
// The page is drawn by the same code as the screen (render/*.js) into an SvgContext, so lines and
// text stay sharp. All sizes here are CSS pixels, 96 to the inch, which is how the PDF is printed.
import { mode, S } from '../state.js';
import { $ } from '../dom.js';
import { cutTo } from '../render/boxLook.js';
import { draw, render } from '../render/draw.js';
import { fracIn } from '../units.js';
import { closeModal, esc, openModal, toast } from '../ui/feedback.js';
import { openImageModal } from '../ui/fileMenu.js';
import { viewTitle } from '../sides.js';
import { SvgContext } from './svgContext.js';
import { currentBaseName, currentName, showError } from './document.js';

const DPI = 96;
const MARGIN = 0.5 * DPI, PAD = 0.12 * DPI, FOOT = 0.62 * DPI;   // sheet margin, space inside the border, title block
const BIG = 100000;   // canvas size used for measuring, so nothing is cut off
const PREF = 'floorplan-print';
export const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';

export const PAPERS = [
  { id: 'letter', label: 'Letter (8½ × 11 in)', w: 8.5, h: 11 },
  { id: 'legal', label: 'Legal (8½ × 14 in)', w: 8.5, h: 14 },
  { id: 'tabloid', label: 'Tabloid (11 × 17 in)', w: 11, h: 17 },
  { id: 'archC', label: 'ARCH C (18 × 24 in)', w: 18, h: 24 },
  { id: 'archD', label: 'ARCH D (24 × 36 in)', w: 24, h: 36 },
  { id: 'a4', label: 'A4 (210 × 297 mm)', w: 210 / 25.4, h: 297 / 25.4 },
  { id: 'a3', label: 'A3 (297 × 420 mm)', w: 297 / 25.4, h: 420 / 25.4 },
];
const foot = '1\'-0"';
export const SCALES = [   // s = inches on paper per foot
  { id: '1/8', label: `⅛" = ${foot}`, s: 1 / 8 }, { id: '3/16', label: `3/16" = ${foot}`, s: 3 / 16 },
  { id: '1/4', label: `¼" = ${foot}`, s: 1 / 4 }, { id: '3/8', label: `⅜" = ${foot}`, s: 3 / 8 },
  { id: '1/2', label: `½" = ${foot}`, s: 1 / 2 }, { id: '3/4', label: `¾" = ${foot}`, s: 3 / 4 },
  { id: '1', label: `1" = ${foot}`, s: 1 }, { id: '3/2', label: `1½" = ${foot}`, s: 3 / 2 },
  { id: 'fit', label: 'Fit to page (not to scale)', s: 0 },
];

function drawInto(c, w, h, v, grid) {
  const sg = S.settings.showGrid; S.settings.showGrid = grid;
  try { render(c, w, h, v, false); } finally { S.settings.showGrid = sg; }
}
// Bounding box of the drawing at a scale (pixels per inch of plan), dimensions and text included.
function measure(sc) {
  const c = new SvgContext(BIG, BIG);
  drawInto(c, BIG, BIG, { scale: sc, ox: BIG / 2, oy: BIG / 2 }, false);
  return c.empty ? null : c.box;
}
export function pageSize(o) {
  const p = PAPERS.find(x => x.id === o.paper) || PAPERS[0], a = Math.max(p.w, p.h), b = Math.min(p.w, p.h);
  return o.landscape ? [a, b] : [b, a];
}
// Where the drawing goes on the page, at what scale, and whether it fits.
export function layout(o) {
  const [pw, ph] = pageSize(o), W = pw * DPI, H = ph * DPI;
  const aw = W - 2 * (MARGIN + PAD), ah = H - 2 * (MARGIN + PAD) - FOOT;
  const sel = SCALES.find(s => s.id === o.scale) || SCALES[2];
  let sc, box;
  if (sel.s) { sc = DPI * sel.s / 12; box = measure(sc); }
  else {   // fit: text and tick marks keep their size while the plan shrinks, so close in step by step
    sc = 1; box = measure(sc);
    for (let i = 0; box && i < 60; i++) {
      const r = Math.min(aw / (box.maxX - box.minX), ah / (box.maxY - box.minY));
      if (r >= 1 && r < 1.01) break;
      sc *= r >= 1 ? r : Math.min(r, 0.99);
      if (sc < 1e-3) break;
      box = measure(sc);
    }
  }
  if (!box) return null;
  const bw = box.maxX - box.minX, bh = box.maxY - box.minY;
  return { pw, ph, W, H, aw, ah, sc, bw, bh, scale: sel, fits: bw <= aw + 0.5 && bh <= ah + 0.5,
    ox: BIG / 2 - box.minX + (aw - bw) / 2, oy: BIG / 2 - box.minY + (ah - bh) / 2 };
}

const r2 = v => Math.round(v * 100) / 100;
let measurer = null;
export function fitText(text, font, maxW) {
  const c = measurer || (measurer = document.createElement('canvas').getContext('2d'));
  c.font = font;
  if (c.measureText(text).width <= maxW) return text;
  return (cutTo(text, s => c.measureText(s).width <= maxW) || text.slice(0, 1)) + '…';
}
// A scale bar 1–2½ inches long, in whole feet.
function scaleBar(sc, cx, y) {
  const pxFt = sc * 12;
  const L = [1, 2, 4, 5, 8, 10, 16, 20, 25, 40, 50, 100, 200, 400].find(f => f * pxFt >= 72) || 400;
  const n = [5, 10, 20, 25, 50, 100, 200].includes(L) ? 5 : 4, len = L * pxFt, x0 = cx - len / 2, seg = len / n;
  const out = [];
  for (let i = 0; i < n; i++) out.push(`<rect x="${r2(x0 + i * seg)}" y="${r2(y)}" width="${r2(seg)}" height="5" fill="${i % 2 ? '#fff' : '#111827'}" stroke="#111827" stroke-width="0.6"/>`);
  out.push(`<text x="${r2(x0)}" y="${r2(y + 15)}" text-anchor="middle" font-size="9" fill="#374151">0</text>`);
  out.push(`<text x="${r2(x0 + len)}" y="${r2(y + 15)}" text-anchor="middle" font-size="9" fill="#374151">${L}'</text>`);
  return out.join('');
}

// Where the content of a page goes, in its pixels: inside the border and above the title block.
export const contentArea = (pw, ph) => ({ x: MARGIN + PAD, y: MARGIN + PAD, w: pw * DPI - 2 * (MARGIN + PAD), h: ph * DPI - 2 * (MARGIN + PAD) - FOOT });
// A whole page as one SVG, sized in inches so it prints at exactly the paper size: the content in a border, and the title
// block under it. mid(y): what goes in the middle of the title block, which starts at y.
export function sheet({ pw, ph }, { title, sub, mid, note }, content) {
  const W = pw * DPI, H = ph * DPI, ft = H - MARGIN - FOOT, left = MARGIN + 12, right = W - MARGIN - 12, colW = (W - 2 * MARGIN) / 3 - 16;
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  return [
    // Exact sizes, not rounded: a page even slightly wider than the paper gets shrunk to fit when printed.
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}in" height="${ph}in" viewBox="0 0 ${W} ${H}" font-family='${FONT}'>`,
    `<rect width="${W}" height="${H}" fill="#fff"/>`,
    content,
    `<rect x="${MARGIN}" y="${MARGIN}" width="${r2(W - 2 * MARGIN)}" height="${r2(H - 2 * MARGIN)}" fill="none" stroke="#374151" stroke-width="1"/>`,
    `<line x1="${MARGIN}" y1="${r2(ft)}" x2="${r2(W - MARGIN)}" y2="${r2(ft)}" stroke="#374151" stroke-width="1"/>`,
    `<text x="${left}" y="${r2(ft + 25)}" font-size="14" font-weight="700" fill="#111827">${esc(fitText(title, `700 14px ${FONT}`, colW))}</text>`,
    `<text x="${left}" y="${r2(ft + 42)}" font-size="10" fill="#4b5563">${esc(fitText(sub, `10px ${FONT}`, colW))}</text>`,
    mid(ft),
    `<text x="${right}" y="${r2(ft + 25)}" text-anchor="end" font-size="10" fill="#4b5563">${esc(date)}</text>`,
    note ? `<text x="${right}" y="${r2(ft + 42)}" text-anchor="end" font-size="9" fill="#6b7280">${esc(note)}</text>` : '',
    '</svg>',
  ].join('\n');
}
// The open view on a page, at the scale and place that layout() worked out.
export function pageSvg(o, L) {
  const c = new SvgContext(L.aw, L.ah);
  drawInto(c, L.aw, L.ah, { scale: L.sc, ox: L.ox, oy: L.oy }, o.grid);
  draw();   // drawing the page switched the colors to the light palette; switch the screen back
  const g = S.settings, scaleTxt = L.scale.s ? `Scale: ${L.scale.label}` : 'Not to scale';
  return sheet(L, {
    title: o.title || 'Floor plan', sub: `${viewTitle(mode)} · ${currentName()}`, note: o.grid ? `Grid: 1 square = ${fracIn(g.grid)} ${g.gridUnit}` : '',
    mid: ft => `<text x="${r2(L.W / 2)}" y="${r2(ft + 18)}" text-anchor="middle" font-size="11" font-weight="600" fill="#111827">${esc(scaleTxt)}</text>\n${L.scale.s ? scaleBar(L.sc, L.W / 2, ft + 26) : ''}`,
  }, `<svg x="${MARGIN + PAD}" y="${MARGIN + PAD}" width="${r2(L.aw)}" height="${r2(L.ah)}" viewBox="0 0 ${r2(L.aw)} ${r2(L.ah)}" overflow="hidden">\n${c.svg}\n</svg>`);
}

export const loadPref = () => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch (e) { return {}; } };
const savePref = o => { try { localStorage.setItem(PREF, JSON.stringify({ paper: o.paper, grid: o.grid })); } catch (e) { /* ignore */ } };
const inches = v => (Math.round(v / DPI * 10) / 10).toFixed(1);

// Paper and grid are remembered; orientation and scale are picked to suit the drawing:
// the largest standard scale that fits.
export function defaultOptions() {
  const p = loadPref(), o = { paper: PAPERS.some(x => x.id === p.paper) ? p.paper : 'letter',
    grid: typeof p.grid === 'boolean' ? p.grid : !!S.settings.showGrid, title: currentBaseName() === 'Untitled' ? 'Floor plan' : currentBaseName() };
  const b = measure(DPI / 48);
  o.landscape = !b || (b.maxX - b.minX) >= (b.maxY - b.minY);
  const fixed = SCALES.filter(s => s.s).reverse();
  o.scale = (fixed.find(s => { const L = layout({ ...o, scale: s.id }); return L && L.fits; }) || SCALES[SCALES.length - 1]).id;
  return o;
}

export function openPrintDialog(primary = 'pdf') {
  if (mode === '3d') { showError('PDF needs a flat view', 'Switch to Plan or another flat view (Front, Back, Left, Right, Top or Bottom), then try again.'); return; }
  if (!measure(1)) { toast('Draw something first'); return; }
  const o = defaultOptions();
  const opt = (list, cur) => list.map(x => `<option value="${x.id}"${x.id === cur ? ' selected' : ''}>${esc(x.label)}</option>`).join('');
  const saveB = `<button class="${primary === 'pdf' ? 'primary' : 'plain'}" id="pSave">Save PDF…</button>`;
  const printB = `<button class="${primary === 'print' ? 'primary' : 'plain'}" id="pPrint">Print…</button>`;
  openModal(`<h2>${primary === 'print' ? 'Print' : 'Export PDF'}: ${esc(viewTitle(mode))}</h2>
    <div class="pdfGrid">
      <div class="pdfForm">
        <div class="row"><label>Paper</label><select id="pPaper">${opt(PAPERS, o.paper)}</select></div>
        <div class="row"><label>Orientation</label><select id="pOrient"><option value="land"${o.landscape ? ' selected' : ''}>Landscape</option><option value="port"${o.landscape ? '' : ' selected'}>Portrait</option></select></div>
        <div class="row"><label>Scale</label><select id="pScale">${opt(SCALES, o.scale)}</select></div>
        <div class="row"><label>Title</label><input id="pTitle" type="text" value="${esc(o.title)}"></div>
        <div class="row"><label class="cb"><input type="checkbox" id="pGrid"${o.grid ? ' checked' : ''}> Show grid</label></div>
        <p class="muted" id="pStatus"></p>
        <p class="muted">When you print, choose <b>Actual size</b> (100%), not "Fit to page", so the scale stays exact.</p>
      </div>
      <div class="pdfPreview" id="pPrev"></div>
    </div>
    <div class="btnrow">${primary === 'print' ? printB + saveB : saveB + printB}<button class="plain" id="mClose">Cancel</button></div>`);
  let L = null, svg = '';
  const refresh = () => {
    o.paper = $('#pPaper').value; o.landscape = $('#pOrient').value === 'land'; o.scale = $('#pScale').value;
    o.title = $('#pTitle').value.trim(); o.grid = $('#pGrid').checked;
    L = layout(o);
    const st = $('#pStatus');
    if (!L) { st.textContent = 'There is nothing to print.'; return; }
    svg = pageSvg(o, L);
    $('#pPrev').innerHTML = svg;
    st.classList.toggle('bad', !L.fits);
    st.textContent = !L.fits
      ? `Too big for this paper at ${L.scale.label}: the drawing needs ${inches(L.bw)} × ${inches(L.bh)} in, and there is room for ${inches(L.aw)} × ${inches(L.ah)} in. Choose a smaller scale, bigger paper or the other orientation.`
      : L.scale.s ? `Fits: the drawing is ${inches(L.bw)} × ${inches(L.bh)} in on the page.`
      : 'Shrunk to fit the page. Measurements on paper will not match the scale.';
    $('#pSave').disabled = $('#pPrint').disabled = !L.fits;
  };
  for (const id of ['#pPaper', '#pOrient', '#pScale', '#pGrid']) $(id).onchange = refresh;
  $('#pTitle').oninput = refresh;
  $('#mClose').onclick = closeModal;
  const page = () => ({ svg, widthIn: L.pw, heightIn: L.ph, suggest: o.title || currentBaseName() });
  $('#pSave').onclick = async () => {
    savePref(o);
    const r = await window.desktop.savePdf(page());
    if (r && r.error) showError('Could not save the PDF', r.error);
    else if (r) { closeModal(); toast(`Saved ${r.name}`); }
  };
  $('#pPrint').onclick = async () => {
    savePref(o);
    const r = await window.desktop.printPage(page());
    if (r && !r.ok && r.reason && !/cancel/i.test(r.reason)) showError('Could not print', r.reason);
    else if (r && r.ok) closeModal();
  };
  refresh();
}

// Image: the dialog with the picture, and Save image… (a PNG file).
const imageName = () => `${currentBaseName() === 'Untitled' ? 'Floor plan' : currentBaseName()}${mode === 'plan' ? '' : ' - ' + viewTitle(mode)}`;
export function openImageDialog() {
  openImageModal(async cv => {
    const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
    const r = await window.desktop.saveImage(new Uint8Array(await blob.arrayBuffer()), imageName());
    if (r && r.error) showError('Could not save the image', r.error);
    else if (r) { closeModal(); toast(`Saved ${r.name}`); }
  });
}
