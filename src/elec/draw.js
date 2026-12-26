// Drawing the wiring and the pipes: in the plan, in the views from outside, and over the 3D picture (where the lines themselves are
// part of the picture: view3d.js). Everything goes through the given context, so it is in the PDF and in saved images too.
import { H, lineTool, mode, P, sel, tool, view, W, wiring } from '../state.js';
import { proj } from '../geom.js';
import { fmt } from '../units.js';
import { isSel } from '../selection.js';
import { toS } from '../viewport.js';
import { ELEV } from '../render/elevation.js';
import { isLevel, overhead, turn } from '../sides.js';
import { behind, world } from '../step/store.js';
import { shorten } from '../render/boxLook.js';
import { ahead3D, hidden3D as behindModel, pick3D, project3D, scale3D, wayOn3D } from '../render/view3d.js';
import { plumbing } from '../water/check.js';
import { drawnGap, isPipe, pipeTag, widthOf } from '../water/model.js';
import { devTag, isLoad } from '../load/model.js';
import { circuits } from './circuits.js';
import { deviceName, devicesShown, flatPts, linesShown, typeOf, wirePts, zoneName, zonesShown } from './model.js';
import { far, holes, legsOf, len, spotAt, tidy } from './route.js';
import { drawsLine } from './tool.js';

const SMALL = '600 10px system-ui,sans-serif', UNDER = -0.05;
export const BADGE = 8;   // a device's circle, in pixels
// Where a point { x, y, z } of the plan is on the drawing in the open view (null: behind the viewer, in 3D).
export function onDrawing(p, v = view) { return mode === 'plan' ? toS(p, v) : mode === '3d' ? project3D([p.x, p.y, p.z]) : toS({ x: ELEV[mode].h(p), y: -ELEV[mode].up(p) }, v); }

// What was worked out about a line, and whether it shows red.
const facts = () => { const C = circuits(), L = plumbing().lines; return w => (isPipe(w) ? L : C).get(w.id); }, red = r => r.drills || r.short > 0;

// Lines that lie on top of each other in this view are drawn side by side: each gets a lane, 0, 1, -1, 2, … The axis a view
// looks along doesn't tell them apart there. Pipes are as wide as they are, so those need more room (inches: how much for this
// one and the widest it is next to). Ducts stay where they are, under the rest.
const LOOKS = { plan: 2, top: 2, bottom: 2, front: 1, back: 1, left: 0, right: 0 }, ACROSS = [[1, 2], [0, 2], [0, 1]], half = w => (isPipe(w) ? widthOf(w) / 2 : 0);
function lanes(list, drop = LOOKS[mode]) {
  const near = (axis, p, q) => axis === drop || Math.abs(p - q) < 0.75, done = [], out = new Map();
  for (const w of list) {
    if (w.sys === 'duct') { out.set(w.id, { lane: 0, inches: 0 }); continue; }
    const L = legsOf(flatPts(w)).filter(a => a.k !== drop), taken = new Set(), r = half(w); let wide = 0;
    for (const o of done) if (o.L.some(b => L.some(a => a.k === b.k && Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 1 && near(ACROSS[a.k][0], a.u, b.u) && near(ACROSS[a.k][1], a.v, b.v)))) { taken.add(o.lane); wide = Math.max(wide, o.r); }
    let n = 0; while (taken.has(n)) n = n > 0 ? -n : 1 - n;
    done.push({ L, lane: n, r }); out.set(w.id, { lane: n, inches: r + wide });
  }
  return out;
}
// In 3D lanes are a little apart in the van itself. For view3d.js: { w, pts, bad, R (half of how thick it is, in inches) } for
// every line, as it is drawn there.
const APART = 0.65, THIN = 0.45;
export function wires3D() {
  const list = linesShown(), lane = lanes(list, null), of = facts();
  return list.map(w => { const l = lane.get(w.id), d = l.lane * Math.max(APART, l.inches + 0.2); return { w, R: Math.max(THIN, half(w)), bad: red(of(w)), pts: wirePts(w).map(p => ({ x: p.x + d, y: p.y + d, z: p.z + d })) }; });
}
// Every line as it is drawn now: { w, pts, q: its points on the drawing (null: behind you), legs: see below, R: half of how thick
// it is, in inches (0 for a wire) }.
export function drawnWires(v = view) {
  if (mode === '3d') return wires3D().map(({ w, R, pts }) => { const q = pts.map(p => onDrawing(p, v)); return { w, pts, R, q, legs: seen(pts, q) }; }).filter(o => o.legs.length);
  const list = linesShown(), lane = lanes(list);
  return list.map(w => { const pts = wirePts(w), l = lane.get(w.id), d = l.lane * Math.max(3.5, l.inches * v.scale + 2), q = pts.map(p => { const s = onDrawing(p, v); return { x: s.x + d, y: s.y + d }; }); return { w, pts, R: half(w), q, legs: seen(pts, q) }; });
}
// The legs of a line on the drawing: { i, a, b (their ends there), t0, t1 (which part of the leg that is) }. In 3D the part
// that is behind you is left out.
const xyz = p => [p.x, p.y, p.z];
function seen(pts, q) {
  return q.slice(1).flatMap((b, i) => {
    const a = q[i]; if (a && b) return [{ i, a, b, t0: 0, t1: 1 }]; const r = ahead3D(xyz(pts[i]), xyz(pts[i + 1])); if (!r) return [];
    const at = t => onDrawing(spotAt(pts, { i, t })); return [{ i, a: a || at(r[0]), b: b || at(r[1]), t0: r[0], t1: r[1] }];
  });
}
// The same as lines to draw: one for every stretch without a gap.
function strokes(legs) { const out = []; let n = null; for (const g of legs) { if (n && n.i === g.i - 1 && n.t1 === 1 && !g.t0) out[out.length - 1].push(g.b); else out.push([g.a, g.b]); n = g; } return out; }
// Points of the plan as one line on the drawing, without what is behind you.
export const trail = (c, pts, v = view) => { for (const q of strokes(seen(pts, pts.map(p => onDrawing(p, v))))) path(c, q); };
// How far along its leg (0 to 1) the spot is that is s of the way from a to b on the drawing.
function wayOn(pts, { i, t0, t1 }, s) { const [p, q] = [t0, t1].map(t => xyz(spotAt(pts, { i, t }))); return t0 + (t1 - t0) * (mode === '3d' ? wayOn3D(p, q, s) : s); }
export const halfOf = (o, p) => o.R * (mode === '3d' ? scale3D([p.x, p.y, p.z]) : view.scale);   // the same on the drawing, in pixels
// The leg of a line that is nearest to a spot on the drawing: { i, t (how far along it, 0..1), d (pixels away) }.
export function nearestLeg({ pts, legs }, sp) {
  let best = null, leg = null;
  for (const g of legs) { const r = proj(sp, g.a, g.b); if (!best || r.d < best.d - 1e-6) { best = { i: g.i, t: Math.max(0, Math.min(1, r.t)), d: r.d }; leg = g; } }
  if (best) best.t = wayOn(pts, leg, best.t); return best;
}
// In 3D: is a point hidden behind a box or a wall? Or also behind a part of the model that is drawn solid?
const behindBox = (p, s) => { const h = pick3D(s); return !!h && scale3D(h.p) > scale3D(xyz(p)) * 1.01; };
export const hidden3D = (p, s = onDrawing(p)) => !!s && (behindBox(p, s) || behindModel(s, xyz(p)));

const dot = (c, s, r, fill, line) => { c.beginPath(); c.arc(s.x, s.y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); if (line) { c.strokeStyle = line; c.stroke(); } };
const path = (c, q) => { c.beginPath(); q.forEach((s, i) => (i ? c.lineTo(s.x, s.y) : c.moveTo(s.x, s.y))); c.stroke(); };
const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// The symbol of a device: a plug face, a lamp, a switch, a fuse panel; a pump, a valve, a faucet, water in, water out, air out, air in; a weight.
export function badge(c, s, kind, col, fill = P.bg) {
  c.save(); c.setLineDash([]); c.lineWidth = 1.6; c.lineCap = 'round'; dot(c, s, BADGE, fill, col); c.strokeStyle = col;
  const L = { outlet: [[-2.5, -3.5, -2.5, 0.5], [2.5, -3.5, 2.5, 0.5], [-1.2, 4, 1.2, 4]], light: [[-4, -4, 4, 4], [-4, 4, 4, -4]], switch: [[-3.5, 3, 3, -3.5], [-5, 3, -2, 3], [2, 3, 5, 3]], panel: [[-4, -3.2, 4, -3.2], [-4, 0, 4, 0], [-4, 3.2, 4, 3.2]],
    pump: [[-2.6, -4, 4.4, 0], [4.4, 0, -2.6, 4], [-2.6, 4, -2.6, -4]], valve: [[-4.6, -3, 4.6, 3], [4.6, 3, 4.6, -3], [4.6, -3, -4.6, 3], [-4.6, 3, -4.6, -3]], tap: [[-4, 3.5, -4, -1.5], [-4, -1.5, 3, -1.5], [3, -1.5, 3, 1.5], [-0.5, -1.5, -0.5, -4.5], [-2.5, -4.5, 1.5, -4.5]],
    inlet: [[-5, 0, 2.4, 0], [-0.6, -3, 2.4, 0], [-0.6, 3, 2.4, 0], [4.8, -3.6, 4.8, 3.6]], drainout: [[0, -5, 0, 2.4], [-3, -0.6, 0, 2.4], [3, -0.6, 0, 2.4], [-3.6, 4.8, 3.6, 4.8]], register: [[-3.6, -4.8, 3.6, -4.8], [0, -2.6, 0, 4.8], [-3, 1.8, 0, 4.8], [3, 1.8, 0, 4.8]], intake: [[-3.6, -4.8, 3.6, -4.8], [0, 4.8, 0, -2.4], [-3, 0.6, 0, -2.4], [3, 0.6, 0, -2.4]],
    load: [[-4, 4, 4, 4], [4, 4, 2.6, -1.4], [2.6, -1.4, -2.6, -1.4], [-2.6, -1.4, -4, 4], [-1.4, -1.4, -1.4, -4.2], [-1.4, -4.2, 1.4, -4.2], [1.4, -4.2, 1.4, -1.4]] }[kind];
  c.beginPath(); for (const [x0, y0, x1, y1] of L) { c.moveTo(s.x + x0, s.y + y0); c.lineTo(s.x + x1, s.y + y1); } c.stroke(); c.restore();
}
function tag(c, s, text, col) {
  c.font = SMALL; const w = Math.max(14, c.measureText(text).width + 7); c.fillStyle = P.bg; c.strokeStyle = col; c.lineWidth = 1.3;
  c.beginPath(); c.rect(s.x - w / 2, s.y - 7, w, 14); c.fill(); c.stroke(); c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, s.x, s.y + 0.5);
}
const tagRect = (c, s, text) => { c.font = SMALL; const w = Math.max(14, c.measureText(text).width + 7) + 4; return { x: s.x - w / 2, y: s.y - 9, w, h: 18 }; };

// Which part of a line from a to b is on the screen: [from, to] (0 to 1), or null.
export function onScreen(a, b) {
  let from = 0, to = 1;
  for (const [p, d, size] of [[a.x, b.x - a.x, W], [a.y, b.y - a.y, H]]) { if (Math.abs(d) < 1e-9) { if (p < 0 || p > size) return null; continue; } const u = -p / d, v = (size - p) / d; from = Math.max(from, Math.min(u, v)); to = Math.min(to, Math.max(u, v)); }
  return to > from ? [from, to] : null;
}
// Numbers of the lines (the same as in the lists) and the devices with their names, where they don't get in each other's way. Weights
// that were put in by themselves are only on screen, like the rest of the balance.
function signs(c, wires, v, live) {
  const D = devicesShown().filter(d => live || !isLoad(d)).map(d => ({ d, s: onDrawing(d, v) })).filter(o => o.s), taken = D.map(({ s }) => ({ x: s.x - BADGE - 1, y: s.y - BADGE - 1, w: BADGE * 2 + 2, h: BADGE * 2 + 2 })), of = facts(), flat = mode !== '3d';
  const colorOf = w => (red(of(w)) ? P.bad : P.wire[w.sys]);
  for (const { w, pts, legs } of wires) {
    // In 3D a line can go on far beyond the edge of the picture: the number goes on the part that is in it.
    const text = isPipe(w) ? pipeTag(w) : String(w.n), L = legs.flatMap(g => { const on = flat ? [0, 1] : onScreen(g.a, g.b); return on ? [{ ...g, on, l: Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y) * (on[1] - on[0]) }] : []; }).sort((a, b) => b.l - a.l); let at = null;
    for (const g of L.slice(0, 4)) for (const k of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      if (at || g.l < 24 || g.out) continue;
      const t = g.on[0] + (g.on[1] - g.on[0]) * k, s = { x: g.a.x + (g.b.x - g.a.x) * t, y: g.a.y + (g.b.y - g.a.y) * t }, r = tagRect(c, s, text); if (taken.some(k => over(k, r))) continue;
      if (!flat) { const p = spotAt(pts, { i: g.i, t: wayOn(pts, g, t) }); if (behindBox(p, s)) continue; if (behindModel(s, xyz(p))) { g.out = true; continue; } }   // out: behind the model it mostly is all along, and looking that up takes time
      at = s; taken.push(r);
    }
    if (at) tag(c, at, text, live && isSel(typeOf(w), w.id) ? P.accent : of(w).bad ? P.bad : colorOf(w));
  }
  for (const { d, s } of D) {
    const on = wires.find(({ w }) => [w.a, w.b].some(l => l && l.t === 'dev' && l.id === d.id)), chosen = live && isSel('dev', d.id), col = chosen ? P.accent : on ? colorOf(on.w) : P.label;
    c.save(); if (flat ? isLevel(mode) && behind(mode, d, d, d.z, d.z, true) : hidden3D(d, s)) c.globalAlpha = 0.45;
    badge(c, s, d.kind, col);
    c.font = SMALL; c.textBaseline = 'middle'; const name = [shorten(c, deviceName(d), 120), devTag(d)].filter(Boolean).join(' · '), w = c.measureText(name).width + 6;
    const free = [{ x: s.x + BADGE + 3, y: s.y - 7 }, { x: s.x - BADGE - 3 - w, y: s.y - 7 }, { x: s.x - w / 2, y: s.y + BADGE + 3 }, { x: s.x - w / 2, y: s.y - BADGE - 17 }].map(p => ({ ...p, w, h: 14 })).find(r => !taken.some(k => over(k, r)));
    if (free && name) { taken.push(free); c.fillStyle = P.bg; const k = c.globalAlpha; c.globalAlpha = k * 0.75; c.fillRect(free.x, free.y, free.w, free.h); c.globalAlpha = k; c.fillStyle = col; c.textAlign = 'left'; c.fillText(name, free.x + 3, free.y + 7.5); }
    c.restore();
  }
}
// The way water runs down a pipe: small arrows along it.
function arrows(c, q, back) {
  for (let i = 1; i < q.length; i++) {
    const [a, b] = back ? [q[i], q[i - 1]] : [q[i - 1], q[i]], L = Math.hypot(b.x - a.x, b.y - a.y), u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    for (const t of L < 34 ? [] : L < 130 ? [0.27] : [0.2, 0.8]) { const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; path(c, [-1, 0, 1].map(k => ({ x: x + (k ? -5 * u.x - 4.5 * k * u.y : 0), y: y + (k ? -5 * u.y + 4.5 * k * u.x : 0) }))); }
  }
}
// The lines in the flat views: a dot where one comes toward you or goes away, and an open end where it isn't connected. From above and
// below, a ring where it goes through the floor, and dashed what is on the other side of it. In Top and Bottom an imported model decides:
// dashed is what it hides. Pipes are drawn as wide as they are.
export function drawWiring(c, v, live) {
  const list = drawnWires(v).sort((a, b) => b.R - a.R); if (!list.length && !devicesShown().length) return;
  const of = facts(), plan = overhead(), under = mode === 'bottom', solid = isLevel(mode) && world(), chosen = live ? list.filter(o => isSel(typeOf(o.w), o.w.id)) : [];
  c.save(); c.lineJoin = 'round'; c.lineCap = 'round'; c.setLineDash([]);
  for (const { w, pts, q, R } of [...list.filter(o => !chosen.includes(o)), ...chosen]) {
    const info = of(w), col = red(info) ? P.bad : P.wire[w.sys], on = live && isSel(typeOf(w), w.id), r = R * v.scale, wide = r > 2;
    c.globalAlpha = on ? 0.55 : 0.7; c.strokeStyle = on ? P.accent : P.bg; c.lineWidth = Math.max(on ? 8 : 5, on && wide ? 2 * r + 5 : 0); path(c, q);
    if (wide) { c.globalAlpha = w.sys === 'duct' ? 0.24 : 0.36; c.strokeStyle = col; c.lineWidth = 2 * r; c.lineCap = 'butt'; path(c, q); c.lineCap = 'round'; }
    c.globalAlpha = 1; c.strokeStyle = col; c.lineWidth = 2.2; if (info.low !== undefined && info.low !== null) arrows(c, q, info.low === 0);
    for (let i = 1; i < q.length; i++) {   // stretches on this side and on the other one
      let j = i; const low = k => { const a = pts[k - 1], b = pts[k], z0 = Math.min(a.z, b.z), z1 = Math.max(a.z, b.z); return plan && (solid ? behind(mode, a, b, z0, z1, true) : under ? z1 > UNDER : z0 < UNDER); }; while (j + 1 < q.length && low(j + 1) === low(i)) j++;
      c.setLineDash(low(i) ? [5, 5] : []); path(c, q.slice(i - 1, j + 1)); i = j;
    }
    c.setLineDash([]); c.lineWidth = 1.8;
    for (let i = 1; i < q.length; i++) if (far(pts[i - 1], pts[i]) > 0.5 && Math.hypot(q[i].x - q[i - 1].x, q[i].y - q[i - 1].y) < 1) { if (r > 4) { c.globalAlpha = 0.3; dot(c, q[i], r, col); c.globalAlpha = 1; } dot(c, q[i], 3.2, col); }
    if (plan) for (const h of holes(pts)) { const s = onDrawing(h, v), d = q[0].x - onDrawing(pts[0], v).x; dot(c, { x: s.x + d, y: s.y + d }, 5.5, P.bg, col); dot(c, { x: s.x + d, y: s.y + d }, 2, col); }
    for (const [s, l] of [[q[0], w.a], [q[q.length - 1], w.b]]) if (!l) dot(c, s, 4, P.bg, col); else if (l.t === 'box') dot(c, s, 3.2, col);
  }
  signs(c, list, v, live); c.restore();
}
// Over the 3D picture: the numbers and devices, and on screen the way of the selected wires, also behind other things.
export function drawWiringOver(c, live) {
  const list = drawnWires(), of = facts(); c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
  for (const z of zonesShown()) { const p = { x: z.x + z.w / 2, y: z.y + z.d / 2, z: 0.4 }, s = onDrawing(p); if (s && z.w * z.d * scale3D([p.x, p.y, p.z]) ** 2 > 900 && !hidden3D(p, s)) { c.font = SMALL; const w = c.measureText(zoneName(z)).width; sign(c, z, s.x - w / 2, s.y, w + 1, true, live && isSel('zone', z.id) ? P.accent : P.zone); c.globalAlpha = 1; } }
  if (live) for (const { w, legs } of list) if (isSel(typeOf(w), w.id)) { const L = strokes(legs); c.strokeStyle = P.accent; c.globalAlpha = 0.45; c.lineWidth = 7; for (const q of L) path(c, q); c.globalAlpha = 1; c.strokeStyle = red(of(w)) ? P.bad : P.wire[w.sys]; c.lineWidth = 2; for (const q of L) path(c, q); }
  c.lineWidth = 1.8; for (const { w, q } of list) for (const [s, l] of [[q[0], w.a], [q[q.length - 1], w.b]]) if (s && !l) dot(c, s, 4, P.bg, P.wire[w.sys]);
  signs(c, list, view, live); c.restore();
}

// "Don't drill" areas: hatched on the floor in the plan and from below, a strip along the floor in a side view. (In Top they would look
// like something about the roof.) line: only the outline and the name, which go over the boxes.
export function drawZones(c, v, live, line) {
  if (mode !== 'top') for (const z of zonesShown()) {
    const on = live && isSel('zone', z.id), col = on ? P.accent : P.zone; c.save(); c.strokeStyle = col; c.lineWidth = on ? 2.2 : 1.6;
    if (overhead()) {
      const a = toS(turn(mode === 'bottom' ? { x: z.x, y: z.y + z.d } : z), v), w = z.w * v.scale, h = z.d * v.scale;
      if (!line) {
        c.globalAlpha = 0.1; c.fillStyle = P.zone; c.fillRect(a.x, a.y, w, h); c.globalAlpha = 0.45; c.strokeStyle = P.zone; c.lineWidth = 1; c.beginPath();
        const step = Math.max(10, (w + h) / 400); for (let t = step; t < w + h; t += step) { c.moveTo(a.x + Math.max(0, t - h), a.y + Math.min(t, h)); c.lineTo(a.x + Math.min(t, w), a.y + Math.max(0, t - w)); } c.stroke();
      } else {
        c.setLineDash([7, 5]); c.strokeRect(a.x, a.y, w, h); c.setLineDash([]); sign(c, z, a.x + 5, a.y + 11, w - 10, h >= 20, col);
        if (on && sel && tool === 'select') { c.lineWidth = 2; for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) dot(c, { x: a.x + w * x, y: a.y + h * y }, 5, P.handle, P.accent); }   // drag a corner
      }
    } else if (line) {
      const E = ELEV[mode], h = [E.h(z), E.h({ x: z.x + z.w, y: z.y + z.d })].map(x => toS({ x, y: 0 }, v)), x0 = Math.min(h[0].x, h[1].x), w = Math.abs(h[1].x - h[0].x), y = h[0].y;
      c.beginPath(); c.moveTo(x0, y); c.lineTo(x0 + w, y); for (let t = 5; t < w; t += 9) { c.moveTo(x0 + t, y); c.lineTo(x0 + t - 5, y + 7); } c.stroke(); sign(c, z, x0 + 4, y + 16, w - 8, true, col);
    }
    c.restore();
  }
}
function sign(c, z, x, y, room, tall, col) {
  c.font = SMALL; const t = tall ? shorten(c, zoneName(z), room) : ''; if (!t) return; const w = c.measureText(t).width;
  c.globalAlpha = 0.8; c.fillStyle = P.bg; c.fillRect(x - 2, y - 7, w + 4, 14); c.globalAlpha = 1; c.fillStyle = col; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(t, x, y + 0.5);
}

// ---- on screen only ----
// The ends of the selected line, which can be dragged to something else.
export function wireEnds(v = view) {
  if (tool !== 'select' && mode !== '3d' || lineTool() || !sel || !['wire', 'pipe'].includes(sel.type)) return [];
  const o = drawnWires(v).find(k => k.w.id === sel.id); return o ? [{ end: 0, w: o.w, s: o.q[0] }, { end: 1, w: o.w, s: o.q[o.q.length - 1] }].filter(e => e.s) : [];
}
export function drawWireEnds(c, v) { for (const { s } of wireEnds(v)) { c.lineWidth = 2; dot(c, s, 5.5, P.handle, P.accent); } }
// What is being added: the line so far, the way it would go to the pointer, and what the pointer is on.
export function drawDraft(c, v) {
  if (!lineTool()) return;
  const d = wiring.draft, o = wiring.over, col = P.wire[wiring.sys], wide = isPipe(wiring) && mode !== '3d' ? 2 * drawnGap() * v.scale : 0;
  const stroke = (pts, color, w, a = 1) => { c.strokeStyle = color; c.globalAlpha = a; c.lineWidth = w; trail(c, pts, v); c.globalAlpha = 1; }; c.save(); c.lineJoin = 'round'; c.lineCap = 'round'; c.setLineDash([]);
  if (d) {
    const so = d.ways.length ? tidy(d.ways.flat()) : null, on = o && o.way || null, both = [so, on].filter(Boolean);
    for (const q of both) stroke(q, P.bg, 6); if (wide > 4) { c.lineCap = 'butt'; for (const q of both) stroke(q, col, wide, 0.25); c.lineCap = 'round'; }
    if (so) stroke(so, col, 2.6); if (on) stroke(on, col, 2.6, 0.65); c.strokeStyle = col; c.lineWidth = 2.6;
    const s = onDrawing(d.at[0].p, v); if (s) dot(c, s, 4, col);
  }
  const s = o && onDrawing(o.p, v);
  if (s) {
    if (!drawsLine()) { c.globalAlpha = 0.85; badge(c, s, wiring.kind, P.accent); c.globalAlpha = 1; }
    else if (o.link) { c.lineWidth = 2; dot(c, s, 6, P.handle, P.accent); } else if (o.on) { c.lineWidth = 2; c.strokeStyle = P.onWall; c.beginPath(); c.moveTo(s.x, s.y - 7); c.lineTo(s.x + 7, s.y); c.lineTo(s.x, s.y + 7); c.lineTo(s.x - 7, s.y); c.closePath(); c.stroke(); } else dot(c, s, 3.2, P.accent);
    const t = [d && o.way ? fmt(len(tidy([...d.ways.flat(), ...o.way]))) : '', o.name || '', o.next ? `Tab: ${o.next}` : ''].filter(Boolean).join(' · ');
    if (t) { c.font = '600 12px system-ui,sans-serif'; const w = c.measureText(t).width + 12; c.fillStyle = P.accent; c.fillRect(s.x + 14, s.y - 26, w, 19); c.fillStyle = P.handle; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(t, s.x + 20, s.y - 16); }
  }
  c.restore();
}
