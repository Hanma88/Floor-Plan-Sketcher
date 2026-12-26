// A stand-in for CanvasRenderingContext2D that records drawing as SVG, so the PDF is drawn by the
// same code as the screen and image export (render/*.js), as sharp vector lines and real text.
// It implements only what that code uses: paths (moveTo, lineTo, rect, arc, closePath), fill,
// stroke, fillRect, strokeRect, fillText, measureText, line dashes, save/restore, translate, rotate.
// It also tracks the bounding box of everything drawn, which the page layout uses.
const num = n => String(Math.round(n * 1000) / 1000);
const escText = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const escAttr = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TAU = Math.PI * 2;
const ANCHOR = { left: 'start', start: 'start', center: 'middle', right: 'end', end: 'end' };

let measurer = null;   // a real 2D context for text widths and baselines
const meas = () => measurer || (measurer = document.createElement('canvas').getContext('2d'));
const baseCache = new Map();
// Distance from a textBaseline line down to the alphabetic baseline (SVG text sits on the alphabetic one).
function baselineShift(font, base) {
  if (base === 'alphabetic') return 0;
  const k = font + '|' + base;
  if (!baseCache.has(k)) {
    const c = meas(); c.font = font;
    c.textBaseline = 'alphabetic'; const a = c.measureText('Hg').actualBoundingBoxAscent;
    c.textBaseline = base; const b = c.measureText('Hg').actualBoundingBoxAscent;
    baseCache.set(k, a - b);
  }
  return baseCache.get(k);
}

export class SvgContext {
  // w, h: the canvas size the drawing code is told about. A fillRect covering exactly 0,0,w,h is the
  // background: it is left out (the paper is white) and does not count toward the bounding box.
  constructor(w, h) {
    this.w = w; this.h = h;
    this.out = [];
    this.box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    this.st = { m: [1, 0, 0, 1, 0, 0], fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
      font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', globalAlpha: 1, dash: [] };
    this.stack = [];
    this.beginPath();
  }
  get svg() { return this.out.join('\n'); }
  get empty() { return !(this.box.maxX >= this.box.minX); }

  // ---- state ----
  save() { this.stack.push({ ...this.st, m: this.st.m.slice(), dash: this.st.dash.slice() }); }
  restore() { if (this.stack.length) this.st = this.stack.pop(); }
  setLineDash(a) { this.st.dash = Array.isArray(a) ? a.slice() : []; }
  getLineDash() { return this.st.dash.slice(); }
  translate(x, y) { const m = this.st.m; m[4] += m[0] * x + m[2] * y; m[5] += m[1] * x + m[3] * y; }
  rotate(t) {
    const m = this.st.m, c = Math.cos(t), s = Math.sin(t), [a, b, cc, d] = m;
    m[0] = a * c + cc * s; m[1] = b * c + d * s; m[2] = cc * c - a * s; m[3] = d * c - b * s;
  }
  scale(x, y) { const m = this.st.m; m[0] *= x; m[1] *= x; m[2] *= y; m[3] *= y; }
  setTransform(a, b, c, d, e, f) { this.st.m = [a, b, c, d, e, f]; }
  resetTransform() { this.st.m = [1, 0, 0, 1, 0, 0]; }
  measureText(t) { const c = meas(); c.font = this.st.font; return c.measureText(t); }

  // ---- paths (kept in page coordinates, as a canvas does) ----
  pt(x, y) { const m = this.st.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  get k() { const m = this.st.m; return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); }   // uniform scale
  beginPath() { this.d = []; this.pts = []; this.cur = null; this.start = null; }
  moveTo(x, y) { const p = this.pt(x, y); this.d.push(`M${num(p[0])} ${num(p[1])}`); this.pts.push(p); this.cur = this.start = p; }
  lineTo(x, y) {
    if (!this.cur) return this.moveTo(x, y);
    const p = this.pt(x, y); this.d.push(`L${num(p[0])} ${num(p[1])}`); this.pts.push(p); this.cur = p;
  }
  closePath() { if (this.cur) { this.d.push('Z'); this.cur = this.start; } }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  arc(cx, cy, r, a0, a1, ccw = false) {
    if (!(r > 0)) return;
    // Sweep as the canvas spec defines it; a full turn or more draws a whole circle.
    let sweep = ccw ? a0 - a1 : a1 - a0;
    const full = sweep >= TAU - 1e-9;
    if (!full) sweep = ((sweep % TAU) + TAU) % TAU;
    const at = a => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    const s0 = at(a0);
    if (this.cur) this.lineTo(s0[0], s0[1]); else this.moveTo(s0[0], s0[1]);
    if (sweep < 1e-9 && !full) return;
    const m = this.st.m, flip = m[0] * m[3] - m[1] * m[2] < 0;
    const sw = (ccw ? 0 : 1) ^ (flip ? 1 : 0), R = num(r * this.k), dir = ccw ? -1 : 1;
    const seg = (from, by) => {
      const e = this.pt(...at(from + dir * by));
      this.d.push(`A${R} ${R} 0 ${by > Math.PI ? 1 : 0} ${sw} ${num(e[0])} ${num(e[1])}`);
      for (let i = 1; i <= 8; i++) this.pts.push(this.pt(...at(from + dir * by * i / 8)));
      this.cur = e;
    };
    if (full) { seg(a0, Math.PI); seg(a0 + dir * Math.PI, Math.PI); } else seg(a0, sweep);
  }

  // ---- drawing ----
  grow(pts, pad = 0) {
    const b = this.box;
    for (const [x, y] of pts) {
      if (x - pad < b.minX) b.minX = x - pad; if (x + pad > b.maxX) b.maxX = x + pad;
      if (y - pad < b.minY) b.minY = y - pad; if (y + pad > b.maxY) b.maxY = y + pad;
    }
  }
  alpha() { return this.st.globalAlpha < 1 ? ` opacity="${num(this.st.globalAlpha)}"` : ''; }
  fill() {
    if (!this.d.length) return;
    this.out.push(`<path d="${this.d.join('')}" fill="${escAttr(this.st.fillStyle)}"${this.alpha()}/>`);
    this.grow(this.pts);
  }
  stroke() {
    if (!this.d.length) return;
    const s = this.st, k = this.k, lw = s.lineWidth * k;
    const dash = s.dash.length ? ` stroke-dasharray="${s.dash.map(x => num(x * k)).join(' ')}"` : '';
    this.out.push(`<path d="${this.d.join('')}" fill="none" stroke="${escAttr(s.strokeStyle)}" stroke-width="${num(lw)}" ` +
      `stroke-linecap="${s.lineCap}" stroke-linejoin="${s.lineJoin}" stroke-miterlimit="10"${dash}${this.alpha()}/>`);
    // A single line across the whole canvas (the side views' ground line) is decoration, not content.
    const p = this.pts, across = p.length === 2 && this.d.length === 2 &&
      ((Math.abs(Math.min(p[0][0], p[1][0])) < 1 && Math.abs(Math.max(p[0][0], p[1][0]) - this.w) < 1) ||
       (Math.abs(Math.min(p[0][1], p[1][1])) < 1 && Math.abs(Math.max(p[0][1], p[1][1]) - this.h) < 1));
    if (!across) this.grow(this.pts, lw / 2);
  }
  withPath(fn) {   // fillRect / strokeRect draw without touching the current path
    const keep = [this.d, this.pts, this.cur, this.start];
    this.beginPath(); fn();
    [this.d, this.pts, this.cur, this.start] = keep;
  }
  fillRect(x, y, w, h) {
    const m = this.st.m, identity = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
    if (identity && x === 0 && y === 0 && w === this.w && h === this.h) return;   // background
    this.withPath(() => { this.rect(x, y, w, h); this.fill(); });
  }
  strokeRect(x, y, w, h) { this.withPath(() => { this.rect(x, y, w, h); this.stroke(); }); }
  fillText(text, x, y) {
    text = String(text);
    if (!text) return;
    const s = this.st, m = s.m, mt = this.measureText(text), w = mt.width;
    const yb = y + baselineShift(s.font, s.textBaseline);
    const anchor = ANCHOR[s.textAlign] || 'start';
    const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    const asc = mt.fontBoundingBoxAscent ?? mt.actualBoundingBoxAscent, desc = mt.fontBoundingBoxDescent ?? mt.actualBoundingBoxDescent;
    this.grow([this.pt(x0, yb - asc), this.pt(x0 + w, yb - asc), this.pt(x0, yb + desc), this.pt(x0 + w, yb + desc)]);
    this.out.push(`<text transform="matrix(${m.map(num).join(' ')})" x="${num(x)}" y="${num(yb)}" text-anchor="${anchor}" ` +
      `fill="${escAttr(s.fillStyle)}" style="font:${escAttr(s.font)};white-space:pre"${this.alpha()}>${escText(text)}</text>`);
  }
}
// Canvas-style properties.
for (const p of ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'font', 'textAlign', 'textBaseline', 'globalAlpha']) {
  Object.defineProperty(SvgContext.prototype, p, { get() { return this.st[p]; }, set(v) { this.st[p] = v; } });
}
