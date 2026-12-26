// Drawing the STEP model (underlay) in the plan, the side views, and Top and Bottom. Like all render code, it draws
// only through the context it is given, so the PDF (SvgContext) and image export include it.
// On screen the outline is cached as a Path2D; for the PDF and images it is drawn segment by segment.
import { H, mode, P, picking, S, W } from '../state.js';
import { canvas } from '../dom.js';
import { toS } from '../viewport.js';
import { fmt } from '../units.js';
import { isLevel, pairName, SIDES, theSide } from '../sides.js';
import { draw } from '../render/draw.js';
import { ELEV, elevItems } from '../render/elevation.js';
import { pictureAxes, pictureScale, sidePictures } from '../render/sidePics.js';
import { cutHeight, lookKey, planSection, sectionAt, sectionLines, sideSection, world } from './store.js';

const paths = [new WeakMap(), new WeakMap()];   // each way up: the plan and Bottom can show the same section
function pathOf(segs, flipY) {
  const kept = paths[flipY ? 1 : 0]; let p = kept.get(segs);
  if (!p) {
    p = new Path2D(); const k = flipY ? -1 : 1;
    for (let i = 0; i < segs.length; i += 4) { p.moveTo(segs[i], k * segs[i + 1]); p.lineTo(segs[i + 2], k * segs[i + 3]); }
    kept.set(segs, p);
  }
  return p;
}
// segs: x1,y1,x2,y2,... in world inches (flipY: the second value is a height, drawn upward).
function stroke(c, segs, v, live, col, lw, flipY) {
  if (!segs || !segs.length) return;
  c.save(); c.strokeStyle = col; c.lineCap = 'round';
  if (live && typeof Path2D !== 'undefined' && c instanceof CanvasRenderingContext2D) {
    c.transform(v.scale, 0, 0, v.scale, v.ox, v.oy); c.lineWidth = lw / v.scale;
    c.stroke(pathOf(segs, flipY));
  } else {
    c.lineWidth = lw; c.beginPath(); const k = flipY ? -1 : 1;
    for (let i = 0; i < segs.length; i += 4) {
      const a = toS({ x: segs[i], y: k * segs[i + 1] }, v), b = toS({ x: segs[i + 2], y: k * segs[i + 3] }, v);
      c.moveTo(a.x, a.y); c.lineTo(b.x, b.y);
    }
    c.stroke();
  }
  c.restore();
}
// A small label, kept inside the canvas (on screen only): `edge` from its top and bottom. edge 0: just where it is.
export function tag(c, x, y, text, col, align = 'left', edge = 12) {
  c.save(); c.font = '600 10px system-ui,sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
  const w = c.measureText(text).width;
  let x0 = align === 'left' ? x : align === 'center' ? x - w / 2 : x - w;
  if (edge) { x0 = Math.max(8, Math.min(W - w - 8, x0)); y = Math.max(edge, Math.min(H - edge, y)); }
  c.globalAlpha = 0.85; c.fillStyle = P.bg; c.fillRect(x0 - 3, y - 7, w + 6, 14); c.globalAlpha = 1;
  c.fillStyle = col; c.fillText(text, x0, y + 0.5); c.restore();
}

export function drawUnderlayPlan(c, v, live) {
  const u = S.underlay; if (!u || u.hidden) return;
  for (const z of u.extra || []) stroke(c, planSection(z), v, live, P.under2, 0.8);
  stroke(c, planSection(), v, live, P.under, 1.1);
  if (!live) return;
  // Where the side views slice it, as dashed lines with a label.
  const L = sectionLines(); if (!L) return;
  const m = 12, bb = L.bb;
  c.save(); c.strokeStyle = P.section; c.lineWidth = 1; c.setLineDash([7, 5]); c.beginPath();
  const a = toS({ x: bb[0] - m, y: L.fy }, v), b = toS({ x: bb[3] + m, y: L.fy }, v);
  const d = toS({ x: L.lx, y: bb[1] - m }, v), e = toS({ x: L.lx, y: bb[4] + m }, v);
  c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.moveTo(d.x, d.y); c.lineTo(e.x, e.y); c.stroke(); c.restore();
  tag(c, a.x, a.y - 9, `${pairName('front')} views: sliced here`, P.section);
  tag(c, e.x + 4, e.y + 10, `${pairName('left')} views: sliced here`, P.section);
  const tl = toS({ x: bb[0], y: bb[1] }, v);
  tag(c, tl.x, tl.y - 14, `This plan: sliced ${fmt(cutHeight())} above the floor`, P.section);
}

// Behind the outline in a side view: a faint picture of the model as seen from that side. The outline alone is a
// cut through the model, and cut through its middle a van looks the same from the front as from the back.
// On screen only. The pictures are made in pairs the first time a side is opened, just after its outline shows.
let pics = { key: null }, picTimer = 0;
const pairOf = view => (isLevel(view) ? 'z' : view === 'front' || view === 'back' ? 'x' : 'y');
function makePictures() {
  picTimer = 0;
  const w = wanted() && (SIDES.includes(mode) || isLevel(mode)) && world(); if (!w) return;
  const key = lookKey(); if (pics.key !== key) pics = { key };
  if (!pics[mode]) {
    const across = pairOf(mode), [U, V] = pictureAxes(across), ew = Math.max(w.bb[U + 3] - w.bb[U], 1), eh = Math.max(w.bb[V + 3] - w.bb[V], 1), k = 1400 / Math.max(ew, eh);
    const h = Math.max(8, Math.ceil(eh * k / 0.88)), pw = Math.max(8, Math.ceil(ew * k + 0.13 * h)), made = sidePictures(w.items, w.bb, across, pw, h);
    for (const view in made) {
      const img = document.createElement('canvas'); img.width = pw; img.height = h; img.getContext('2d').putImageData(new ImageData(made[view], pw, h), 0, 0);
      pics[view] = { img, k: pictureScale(w.bb, across, pw, h) };
    }
  }
  draw();
}
const wanted = () => !!S.underlay && (!S.underlay.noPic || picking === 'axles');   // while the axles are being set it is needed
// strong: as if you stood there, and not faintly behind everything else.
export function drawPicture(c, v, strong = false) {
  const w = wanted() && world(), p = w && pics.key === lookKey() && pics[mode];
  canvas.dataset.pic = p ? mode : '';
  if (!w) return;
  if (!p) { if (!picTimer) picTimer = setTimeout(makePictures, 30); return; }
  const b = w.bb, m = { x: (b[0] + b[3]) / 2, y: (b[1] + b[4]) / 2, z: (b[2] + b[5]) / 2 }, E = ELEV[mode], { img, k } = p;
  const q = toS({ x: E.h(m) - img.width / 2 / k, y: -E.up(m) - img.height / 2 / k }, v);
  c.save(); c.globalAlpha = strong ? 0.95 : 0.3; c.drawImage(img, q.x, q.y, img.width / k * v.scale, img.height / k * v.scale); c.restore();
}

export function drawUnderlayElev(c, v, live) {
  const u = S.underlay; if (!u || u.hidden) return;
  if (live) drawPicture(c, v);
  stroke(c, sideSection(mode), v, live, P.under, 1.1, true);
  if (!live) return;
  const L = sectionLines(); if (!L) return;
  if (isLevel(mode)) {
    const { at, box } = sectionAt(mode), up = mode === 'top', where = Math.abs(at) < 0.25 ? 'at the height of the floor' : `${fmt(Math.abs(at))} ${at < 0 ? 'below' : 'above'} the floor`;
    tag(c, 8, 14, `${u.noPic ? '' : `Faint: the outside, seen from ${up ? 'above' : 'below'}.  `}Lines: a slice through the model${box ? ' at the selected box' : ''}, ${where}${!S.settings.seeThrough && elevItems().some(i => i.hid) ? '.  Dashed: hidden by the model' : ''}`, P.under);
    return;
  }
  // Where the plan slices it, as a dashed line across the view.
  const y = toS({ x: 0, y: -cutHeight() }, v).y;
  c.save(); c.strokeStyle = P.section; c.lineWidth = 1; c.setLineDash([7, 5]); c.beginPath(); c.moveTo(0, y); c.lineTo(c.canvas ? c.canvas.width : 4000, y); c.stroke(); c.restore();
  tag(c, 8, y - 9, `Plan view: sliced here, ${fmt(cutHeight())} above the floor`, P.section);
  if (L.bb[2] < -0.05) tag(c, 8, toS({ x: 0, y: 0 }, v).y - 9, 'Floor', P.dim);
  const cut = sectionAt(mode);
  tag(c, 8, 14, `${u.noPic ? '' : 'Faint: the outside, seen from this side.  '}Lines: a slice through the model${cut.box ? ' at the selected box' : ''}, ${fmt(cut.at - cut.from)} in from ${theSide(pairOf(mode) === 'x' ? 'back' : 'left')}`, P.under);
}
