// The fit check: does a box go into the imported model anywhere (not just where the outline is cut), and how much room
// is there on each side of it, up to the first thing it would touch. On screen a box that goes into the model turns
// red, with the part that is inside it marked, and the selected box shows its distances. Not in the PDF or images.
import { byId, DPR, gaps, H, mode, P, placing, S, sel, W } from '../state.js';
import { clamp } from '../geom.js';
import { lengthText } from '../units.js';
import { toS } from '../viewport.js';
import { isLevel, sideName } from '../sides.js';
import { wh } from '../model/walls.js';
import { computeWallOff, wallBodyWorld } from '../model/topology.js';
import { ELEV } from '../render/elevation.js';
import { boxName } from '../render/boxLook.js';
import { DFONT } from '../render/palette.js';
import { esc } from '../ui/feedback.js';
import { inside, meets, trims } from './solids.js';
import { world } from './store.js';

// Closer than this counts as touching, and going in this far doesn't count yet: the model's curved surfaces are
// only that exact.
export const TOUCH = 0.125;
// A box as [x0, y0, z0, x1, y1, z1] (see solids.js).
export const solid = b => [b.x, b.y, b.z0, b.x + b.w, b.y + b.d, b.z1];
const inset = B => { const t = [0, 1, 2].map(a => Math.min(TOUCH, (B[a + 3] - B[a]) / 4)); return B.map((v, i) => (i < 3 ? v + t[i] : v - t[i - 3])); };
const model = () => (S.underlay && !S.underlay.noFit ? world() : null);

// Where side i of B first touches the model, if that is within tol of where that side is now (either way), or null.
export function stopAt(B, i, tol) {
  const w = S.underlay && world(), dir = i < 3 ? -1 : 1, m = w && meets(w.items, inset(B), i, B[i] - dir * tol, B[i] + dir * tol, true);
  return m ? m.at : null;
}

// What of the model is inside a box: { parts, trim (how far in, per side) }, or null when it fits. A box made from a
// part of the model (it has a name) belongs there.
const known = new Map();
export function overlap(b) {
  const w = model(); if (!w || b.name) return null;
  const B = solid(b), key = B.join() + '|' + w.key, k = known.get(b.id); if (k && k.key === key) return k.r;
  const parts = inside(w.items, inset(B)), r = parts && { parts, trim: trims(parts, B) };
  if (known.size > 2000) known.clear();
  known.set(b.id, { key, r }); return r;
}
export const misfits = (boxes = S.boxes) => (model() ? boxes.filter(b => overlap(b)) : []);

// From side i of B outward to the first thing in the way: { d, to, p (where) }, or null when it is open. across: only
// look along this strip, { a (axis), v }.
function reach(b, B, i, across) {
  const w = model(), a = i % 3, dir = i < 3 ? -1 : 1, X = inset(B), near = X[i]; let best = null;
  if (across) { X[across.a] = across.v - 0.02; X[across.a + 3] = across.v + 0.02; }
  const others = [0, 1, 2].filter(k => k !== a), mid = k => (across && across.a === k ? across.v : (X[k] + X[k + 3]) / 2);
  const add = (at, to, p, who) => { const d = Math.max(0, dir * (at - B[i])); if (!best || d < best.d - 1e-6) best = { d, to, p, who }; };
  // Another box or wall counts when it is in front of this side. One that is already partly inside does not.
  const block = (O, to, who) => { const at = O[dir > 0 ? a : a + 3]; if (dir * (at - near) >= 0 && others.every(k => O[k] < X[k + 3] && O[k + 3] > X[k])) add(at, to, [0, 1, 2].map(k => (k === a ? at : clamp(mid(k), O[k], O[k + 3]))), who); };
  const m = meets(w.items, X, i, near); if (m) add(m.at, i === 2 && Math.abs(m.at) <= TOUCH ? 'floor' : 'model', m.p);
  if (i === 2 && near >= 0) add(0, 'floor', [mid(0), mid(1), 0]);
  for (const o of S.boxes) if (o !== b) block(solid(o), o.name ? 'model' : 'box', boxName(o));
  for (const q of wallSolids) {
    const z0 = Math.min(q.w.z0 || 0, wh(q.w)), z1 = wh(q.w); if (a === 2 ? false : !(z0 < X[5] && z1 > X[2])) continue;
    // the part of the wall in front of this side, which can stand at an angle
    let pts = q.pts; for (const k of others) if (k < 2) { pts = strip(pts, k, X[k], 1); pts = strip(pts, k, X[k + 3], -1); }
    if (!pts.length) continue;
    const r = [0, 1].flatMap(k => [Math.min(...pts.map(p => p[k])), Math.max(...pts.map(p => p[k]))]);
    if (a === 2) block([r[0], r[2], z0, r[1], r[3], z1], 'wall');
    else { const at = dir > 0 ? r[a * 2] : r[a * 2 + 1], c = pts.filter(p => Math.abs(p[a] - at) < 1e-3), o = 1 - a, p = [0, 0, clamp(mid(2), z0, z1)]; p[a] = at; p[o] = clamp(mid(o), Math.min(...c.map(s => s[o])), Math.max(...c.map(s => s[o]))); if (dir * (at - near) >= 0) add(at, 'wall', p); }
  }
  return best;
}
let wallSolids = [];
function strip(pts, k, v, s) {   // the part of a flat shape on one side of a line
  const out = [];
  pts.forEach((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length], dp = s * (p[k] - v), dq = s * (q[k] - v);
    if ((dp >= 0) !== (dq >= 0)) { const t = dq / (dq - dp); out.push([q[0] + t * (p[0] - q[0]), q[1] + t * (p[1] - q[1])]); }
    if (dp >= 0) out.push(p);
  });
  return out;
}
// The room around a box: { bad, sides: six of { d, to, p } | { into } | null (open) }, in the order of solids.js. For a
// box that goes into the model, the other sides are measured as if the part that goes in were cut off.
let last = { key: null };
export function room(b) {
  const w = model(); if (!w) return null;
  const key = [b.id, w.key, JSON.stringify(S.boxes), JSON.stringify(S.walls), S.settings.wallAlign].join('|'); if (last.key === key) return last.r;
  computeWallOff();
  wallSolids = S.walls.filter(q => !q.invis).map(q => { const W = wallBodyWorld(q), t = W.t / 2; return { w: q, pts: [[W.p0, t], [W.p1, t], [W.p1, -t], [W.p0, -t]].map(([p, k]) => [p.x + W.n.x * k, p.y + W.n.y * k]) }; });
  const o = overlap(b), t = o ? o.trim : [0, 0, 0, 0, 0, 0], B = solid(b).map((v, i) => (i < 3 ? v + t[i] : v - t[i])), left = [0, 1, 2].every(a => B[a + 3] - B[a] > 0.25);
  const r = { bad: !!o, parts: o && o.parts, B, sides: t.map((v, i) => (v ? { into: v } : left ? reach(b, B, i) : null)) };
  last = { key, r }; return r;
}

// Distances are rounded down and overlaps up, to ⅛" or finer, so nothing looks better than it is.
const step = () => Math.min(S.settings.prec, 0.125);
export const gapText = d => { const p = step(); return lengthText(Math.floor((d + 0.02) / p) * p, p); };
export const intoText = d => { const p = step(); return lengthText(Math.max(1, Math.ceil((d - 0.02) / p)) * p, p); };
const THING = { model: 'the model', floor: 'the floor', box: 'a box', wall: 'a wall' };
export const thingOf = s => s.who || THING[s.to || 'model'];   // what is in the way on a side, in words (not made safe for HTML)
const thing = s => esc(thingOf(s));
// The part of the Selected panel for a box, or nothing without a model.
export function fitHtml(b) {
  const r = room(b); if (!r) return '';
  const says = s => (!s ? 'open' : s.into ? `${intoText(s.into)} into the model` : s.d <= TOUCH ? (s.to === 'floor' ? 'on the floor' : `touching ${thing(s)}`) : `${gapText(s.d)} to ${thing(s)}`);
  const names = [[5, 'Above'], [2, 'Below'], ...[[4, 'front'], [1, 'back'], [0, 'left'], [3, 'right']].map(([i, v]) => [i, `Toward ${sideName(v)}`])];
  return `<div class="extra" id="fitBox"><p class="fitHead ${r.bad ? 'bad' : ''}" title="To the first thing the whole box would touch, which can be nearer than the outline you see">${r.bad ? 'Doesn’t fit: it goes into the model' : 'Room around it'}</p>
    ${names.map(([i, n]) => `<div class="fitRow" data-side="${i}"><span>${n}</span><b class="${r.sides[i] && r.sides[i].into ? 'bad' : ''}">${says(r.sides[i])}</b></div>`).join('')}</div>`;
}

// ---- drawing, on screen only ----
// What is inside the box, as a picture of the part x0, y0 – x1, y1 of the canvas. That can be thousands of thin pieces, and the
// canvas needs up to ¼ second for those. So it is made here, pixel by pixel and finer than the screen, and kept until the box,
// the view or the zoom changes. Every piece is drawn ¾ pixel bigger, or sheets seen from the side wouldn't show.
function picture(parts, v, x0, y0, x1, y1) {
  const k = DPR * ((x1 - x0) * (y1 - y0) * DPR * DPR < 1e6 ? 2 : 1), w = Math.round((x1 - x0) * k), h = Math.round((y1 - y0) * k), key = [mode, v.scale, (v.ox - x0).toFixed(2), (v.oy - y0).toFixed(2), w, h, P.bad].join();
  if (parts.pic && parts.pic.key === key) return parts.pic.cv;
  const E = ELEV[mode] || ELEV.top, { pts, ends } = parts, X = [], Y = [], r = 0.75 * k, col = parseInt(P.bad.slice(1), 16), red = (0xff000000 | (col & 255) << 16 | (col & 0xff00) | col >> 16) >>> 0, px = new Uint32Array(w * h); let c = 0;
  for (const e of ends) {
    let n = 0, top = Infinity, end = -Infinity;
    for (; c < e; c++, n++) { const p = { x: pts[c * 3], y: pts[c * 3 + 1], z: pts[c * 3 + 2] }; X[n] = (v.ox + E.h(p) * v.scale - x0) * k; Y[n] = (v.oy - E.up(p) * v.scale - y0) * k; top = Math.min(top, Y[n]); end = Math.max(end, Y[n]); }
    for (let y = Math.max(0, Math.ceil(top - r - 0.5)), last = Math.min(h - 1, Math.floor(end + r - 0.5)); y <= last; y++) {
      const a = y + 0.5 - r, b = y + 0.5 + r; let lo = Infinity, hi = -Infinity;   // how far it reaches left and right between a and b
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const yi = Y[i], yj = Y[j]; if ((yi < a && yj < a) || (yi > b && yj > b)) continue;
        const d = yj - yi, at = z => X[i] + (X[j] - X[i]) * clamp((z - yi) / d, 0, 1), p = d ? at(a) : X[i], q = d ? at(b) : X[j];
        if (p < lo) lo = p; if (q < lo) lo = q; if (p > hi) hi = p; if (q > hi) hi = q;
      }
      const from = Math.max(0, Math.ceil(lo - r - 0.5)), to = Math.min(w, Math.floor(hi + r - 0.5) + 1); if (to > from) px.fill(red, y * w + from, y * w + to);
    }
  }
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), 0, 0);
  parts.pic = { key, cv }; return cv;
}
// Over a box that is drawn at x, y with size w, h (in pixels): red, and what goes into it.
export function drawOverlap(c, v, o, x, y, w, h, selected) {
  c.save(); c.setLineDash([]); c.globalAlpha = 0.28; c.fillStyle = P.bad; c.fillRect(x, y, w, h);
  let [x0, y0, x1, y1] = [x - 2, y - 2, x + w + 2, y + h + 2];
  if (x1 > 0 && y1 > 0 && x0 < W && y0 < H) {
    if ((x1 - x0) * (y1 - y0) * DPR * DPR > 4e6) [x0, y0, x1, y1] = [Math.max(0, x0), Math.max(0, y0), Math.min(W, x1), Math.min(H, y1)];   // zoomed in far: only what is in sight
    c.globalAlpha = 1; c.drawImage(picture(o.parts, v, x0, y0, x1, y1), x0, y0, x1 - x0, y1 - y0);
  }
  if (!selected) { c.globalAlpha = 1; c.strokeStyle = P.bad; c.lineWidth = 2; c.strokeRect(x, y, w, h); }
  c.restore();
}
export const spanOf = ({ pts }, a) => { let lo = Infinity, hi = -Infinity; for (let i = a; i < pts.length; i += 3) { if (pts[i] < lo) lo = pts[i]; if (pts[i] > hi) hi = pts[i]; } return [lo, hi]; };
// The selected box's distances in a flat view, each where the box would touch: { i (the side), s (from room), A, B (its line on the
// screen, from the box to what is in the way), tag (its number, see tagGaps) }. c: only to measure text. In 3D: gaps3D in render/over3d.js.
export function gapsFlat(c, v) {
  if (placing || !S.settings.showDims) return [];
  const b = sel && sel.type === 'box' && byId(S.boxes, sel.id), r = b && !((mode === 'plan' || isLevel(mode)) && b.hideDims) && room(b), out = []; if (!r) return out;
  const E = ELEV[mode] || ELEV.top, flip = E.H.s, k = E.H.k, up = E.V.k;   // k: the axis across the screen
  const at = ([x, y, z]) => toS({ x: E.h({ x, y }), y: -E.up({ x, y, z }) }, v);
  for (const i of [k, k + 3, up, up + 3]) {
    const s = r.sides[i]; if (!s || (!s.into && s.d <= TOUCH)) continue;
    const a = i % 3, dir = i < 3 ? -1 : 1, o = a === k ? up : k, B = r.B, full = solid(b);
    // A quarter along the side, clear of the box's own measurements, unless the nearest spot is somewhere else.
    const lowEnd = o === k && flip < 0 ? 0.75 : 0.25, span = s.into && spanOf(r.parts, o); let q = B[o] + (B[o + 3] - B[o]) * lowEnd;
    if (span && (q < span[0] || q > span[1])) q = (span[0] + span[1]) / 2;   // where it goes in
    if (!s.into) { if (!s.spots) s.spots = {}; if (s.spots[mode] === undefined) { const n = reach(b, B, i, { a: o, v: q }); s.spots[mode] = n && n.d <= s.d + 0.06 ? q : s.p[o]; } }
    const p = [0, 0, 0], e = [0, 0, 0]; p[o] = e[o] = s.into ? q : s.spots[mode];
    p[a] = s.into ? full[i] : B[i]; e[a] = s.into ? full[i] - dir * s.into : B[i] + dir * s.d;
    out.push({ i, s, A: at(p), B: at(e) });
  }
  return tagGaps(c, out, mode === 'plan' ? [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.d], [b.x, b.y + b.d]].map(([x, y]) => ({ ...toS({ x, y }, v), r: 7 })) : []);
}
export const drawFit = (c, v) => drawGaps(c, gapsFlat(c, v));
export const gapSays = s => (s.into ? `${intoText(s.into)} in` : gapText(s.d));   // what the number says
// Finds the place of each number: tag = { text, u (which way the line goes), x, y (the middle of the number), w, h }. In the middle of the
// line, or just past the end when it doesn't fit there. Where another number is, or a handle (round, as { x, y, r }), or outside of the
// picture, it goes elsewhere along the line or beside it, so that every number can be read and clicked (input/gaps.js).
export function tagGaps(c, L, round) {
  const taken = []; c.save(); c.font = DFONT;
  for (const g of L) {
    const { A, B } = g, l = Math.hypot(B.x - A.x, B.y - A.y), u = l > 1e-6 ? { x: (B.x - A.x) / l, y: (B.y - A.y) / l } : { x: 1, y: 0 }, text = gapSays(g.s), w = c.measureText(text).width + 6, h = 16;
    const long = Math.abs(u.x) * w + Math.abs(u.y) * h, past = l + long / 2 + 5, aside = (Math.abs(u.y) * w + Math.abs(u.x) * h) / 2 + 7, fits = l > long + 10 ? [0.5, 0.35, 0.65, 0.2, 0.8].map(f => [f * l, 0]) : [];
    g.spots = [...fits, [past, 0], [past + 14, 0], [l / 2, aside], [l / 2, -aside], [past + 28, 0], [l, aside + 10], [l, -aside - 10], [-long / 2 - 5, 0]].map(([d, e]) => ({ text, u, x: A.x + u.x * d - u.y * e, y: A.y + u.y * d + u.x * e, w, h }));
  }
  const free = q => q.x > q.w / 2 && q.x < W - q.w / 2 && q.y > q.h / 2 && q.y < H - q.h / 2 && !round.some(o => Math.hypot(Math.max(0, Math.abs(o.x - q.x) - q.w / 2), Math.max(0, Math.abs(o.y - q.y) - q.h / 2)) < o.r) && !taken.some(o => Math.abs(o.x - q.x) < (o.w + q.w) / 2 + 2 && Math.abs(o.y - q.y) < (o.h + q.h) / 2 + 2);
  for (const g of [...L].sort((p, q) => p.spots.length - q.spots.length)) { g.tag = g.spots.find(free) || g.spots[0]; taken.push(g.tag); }   // short lines first: they have less choice
  c.restore(); return L;
}
// Lines with ticks, and their numbers over them. The one under the pointer, or the one being typed, is filled.
export function drawGaps(c, L) {
  const lit = g => (gaps.open ? gaps.open.i === g.i : gaps.over === g.i), col = g => (g.s.into ? P.bad : P.room); c.save();
  for (const g of L) {
    const { A, B, tag: { u } } = g; c.strokeStyle = col(g); c.lineWidth = lit(g) ? 2.6 : 1.6; c.lineCap = 'butt'; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y);
    for (const q of [A, B]) { c.moveTo(q.x - u.y * 5, q.y + u.x * 5); c.lineTo(q.x + u.y * 5, q.y - u.x * 5); }
    c.stroke();
  }
  c.font = DFONT; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const g of L) { const { text, x, y, w, h } = g.tag, on = lit(g); c.fillStyle = on ? col(g) : P.bg; c.fillRect(x - w / 2, y - h / 2, w, h); c.fillStyle = on ? P.bg : col(g); c.fillText(text, x, y + 0.5); }
  c.restore();
}
