// Parts of the imported model in the 3D view, with Select: the one under the pointer is marked and named, and a click selects it (or,
// from the panel, the whole assembly it is in). Deleting takes parts out of the plan: they are then gone from every view, from snapping,
// the fit check and the PDF. Making them transparent only changes how they look in 3D: you see what is behind them, and clicks go through.
// The model's triangles stay in the plan file: S.underlay.sources[] lists both, as `removed` and `clear`, so undo and the lists in
// "Imported" can take everything back. The STEP file itself is never touched.
import { mode, picks, S } from '../state.js';
import { $, wrap } from '../dom.js';
import { fmt } from '../units.js';
import { after, snapshot } from '../history.js';
import { setSel } from '../selection.js';
import { draw } from '../render/draw.js';
import { esc, toast } from '../ui/feedback.js';
import { renderPanel } from '../ui/panel.js';
import { uncut } from '../ui/cutaway.js';
import { markParts3D, ray3D, render3D, T3 } from '../render/view3d.js';
import { onLine } from './solids.js';
import { clearOf, geoOf, looks, removedOf, world } from './store.js';

// picks.units: what is selected, as { geo, n (name), i: [part numbers], from (the part that was clicked) }. A unit is one part, a whole
// assembly, or what was in a rectangle; it is taken out and brought back as one.
const plural = n => `${n.toLocaleString()} ${n === 1 ? 'part' : 'parts'}`;
const sourceOf = geo => S.underlay && S.underlay.sources.find(s => s.geo === geo);
const shownOf = geo => { const w = S.underlay && world(), m = new Map(); if (w) for (const it of w.items) if (it.geo === geo) m.set(it.i, it); return m; };
const itemsOf = u => { const m = shownOf(u.geo); return u.i.map(i => m.get(i)).filter(Boolean); };
// CAD names: without "(View)", the part number in front, the number behind, and underscores.
export function tidy(name) {
  let s = String(name || '').replace(/(\s*\((v\s*i\s*e\s*w|assembly|\d+)\)(-geom)?)+\s*$/i, '').replace(/^[A-Z0-9]{5,}\/[0-9.]+-/, '');
  if (!/\s/.test(s.trim()) && s.includes('_')) s = s.replace(/^[A-Z]{0,4}\d{5,}_+(\d{1,4}_+)*/, '').replace(/_+\d{3,}_*$/, '').replace(/_+/g, ' ');
  return s.trim() || String(name || '') || 'Part';
}
const nameOf = (geo, i) => { const g = geoOf(geo), it = g && g.inst[i]; return tidy(it && it.n); };

// The assemblies a part is in, from small to large, as units with their parts that are still there. One with nothing
// more in it than the one below is left out. Plans from before these were kept have only the group.
const inside = new WeakMap();   // geometry -> per assembly, its part numbers
function membersOf(g) {
  if (inside.has(g)) return inside.get(g);
  const L = g.asm.map(() => []); g.inst.forEach((it, i) => { for (let a = it.a, k = 0; L[a] && k < 100; a = g.asm[a].p, k++) L[a].push(i); });
  inside.set(g, L); return L;
}
function levels(geo, i) {
  const g = geoOf(geo), s = sourceOf(geo), out = []; if (!g || !s) return out;
  const here = shownOf(geo); let n = 1;
  const add = (name, all) => { const L = all.filter(k => here.has(k)); if (L.length > n) { n = L.length; out.push({ geo, n: tidy(name), i: L }); } };
  if (g.asm) { const M = membersOf(g); for (let a = g.inst[i].a, k = 0; M[a] && k < 100; a = g.asm[a].p, k++) add(g.asm[a].n, M[a]); }
  else { const j = g.inst[i].g; add(s.groups[j] ? s.groups[j].name : 'Group', g.inst.map((it, k) => k).filter(k => g.inst[k].g === j)); }
  return out;
}

// ---- pointing at them and selecting them ----
// The parts under a screen point: { it, t (how far away), clear }, nearest first, and after those the transparent ones. What the
// cutaway leaves out can't be clicked.
export function partsAt(sp) {
  const l = looks(); if (!l.key) return [];
  const { o, d } = ray3D(sp), ok = uncut(), on = (L, clear) => onLine(L, o, d, ok).map(({ it, t }) => ({ it, t, clear }));
  return [...on(l.solid, false), ...on(l.clear, true)];
}
// Mark the part under the pointer, and say its name there. it null: there is none.
export function hoverPart(it, sp) {
  if (!it && !picks.over) return;
  const tip = tipBox(), other = picks.over !== it; tip.style.display = it ? 'block' : 'none';
  if (it) { if (other) tip.textContent = nameOf(it.geo, it.i); tip.style.left = Math.min(sp.x + 14, wrap.clientWidth - tip.offsetWidth - 8) + 'px'; tip.style.top = Math.min(sp.y + 18, wrap.clientHeight - tip.offsetHeight - 8) + 'px'; }
  if (other) { picks.over = it; mark(); render3D(); }
}
const unitOf = it => ({ geo: it.geo, n: nameOf(it.geo, it.i), i: [it.i], from: it.i }), has = (u, it) => u.geo === it.geo && u.i.includes(it.i);
// Select one part (from partsAt), or with add one more, or let go of it when it was selected already.
export function pickPart(it, add) {
  const U = picks.units; picks.units = !add ? [unitOf(it)] : U.some(u => has(u, it)) ? U.filter(u => !has(u, it)) : [...U, unitOf(it)];
  setSel([]); syncParts();
}
export const isPicked = it => picks.units.some(u => has(u, it));
// Select all of these (what is in a rectangle), as one unit per model.
export function pickParts(list, add) {
  const by = new Map(), U = add ? picks.units : []; for (const it of list) if (!U.some(u => has(u, it))) by.set(it.geo, [...(by.get(it.geo) || []), it]);
  picks.units = [...U, ...[...by.values()].map(L => (L.length === 1 ? unitOf(L[0]) : { geo: L[0].geo, n: `${nameOf(L[0].geo, L[0].i)} and ${(L.length - 1).toLocaleString()} more`, i: L.map(it => it.i) }))];
  setSel([]); syncParts();
}
export function dropParts() { if (!picks.units.length && !picks.over && !picks.last) return; Object.assign(picks, { units: [], over: null, last: null }); syncParts(); }
const refresh = () => { syncParts(); renderPanel(); draw(); };
// The last selected part becomes the assembly it is in; others inside that go up in it.
function widen(unit) {
  const last = picks.units[picks.units.length - 1], own = new Set(unit.i);
  const rest = picks.units.slice(0, -1).map(u => (u.geo === unit.geo ? { ...u, i: u.i.filter(i => !own.has(i)) } : u)).filter(u => u.i.length);
  picks.units = [...rest, { ...unit, from: last.from }]; refresh();
}

// ---- what to do with them ----
const count = L => L.reduce((n, u) => n + u.i.length, 0), sorted = L => [...L].sort((a, b) => a - b);
const what = L => (L.length === 1 ? `${L[0].n}${L[0].i.length > 1 && !/ more$/.test(L[0].n) ? ` (${plural(L[0].i.length)})` : ''}` : plural(count(L))), are = L => (L.length === 1 && !/ more$/.test(L[0].n) ? 'is' : 'are');
export function removeParts() {
  const L = picks.units; if (!L.length) return;
  snapshot(); for (const u of L) { const s = sourceOf(u.geo); if (!s) continue; solid(s, u.i); s.removed = [...removedOf(s), { n: u.n, i: sorted(u.i) }]; }
  dropParts(); after(); T3.hover(); toast(`Removed ${what(L)}. Undo brings ${are(L) === 'is' ? 'it' : 'them'} back.`);   // hover: something else is under the pointer now
}
// Takes parts off the list of transparent ones.
function solid(s, i) { const out = new Set(i), L = clearOf(s).map(r => ({ ...r, i: r.i.filter(k => !out.has(k)) })).filter(r => r.i.length); if (L.length) s.clear = L; else delete s.clear; }
export const allClear = (L = picks.units) => L.every(u => { const s = sourceOf(u.geo), have = new Set(s ? clearOf(s).flatMap(r => r.i) : []); return u.i.every(i => have.has(i)); });
// Make the selected parts transparent, or solid again when all of them are transparent already. They stay selected.
export function clearParts() {
  const L = picks.units; if (!L.length) return; const on = !allClear(L);
  snapshot(); for (const u of L) { const s = sourceOf(u.geo); if (!s) continue; solid(s, u.i); if (on) s.clear = [...clearOf(s), { n: u.n, i: sorted(u.i) }]; }
  after(); T3.hover(); toast(on ? `${what(L)} ${are(L)} transparent now. Clicks go through to what is behind.` : `${what(L)} ${are(L)} solid again`);
}
// From the lists under Imported: bring back what was removed (key 'removed'), or make solid what is transparent ('clear'). Entry k of file src, or everything.
export function takeBack(key, src = null, k = 0) {
  const of = key === 'removed' ? removedOf : clearOf, back = S.underlay.sources.flatMap((s, i) => of(s).filter((r, j) => src === null || (i === src && j === k))); if (!back.length) return;
  snapshot(); for (const s of S.underlay.sources) { const L = of(s).filter(r => !back.includes(r)); if (L.length) s[key] = L; else delete s[key]; }
  const B = back.map(r => ({ n: String(r.n || 'Part'), i: r.i })); after(); toast(`${what(B)} ${are(B)} ${key === 'removed' ? 'back' : 'solid again'}`);
}

// ---- the panel in the corner of the 3D view ----
const tipBox = () => { let e = $('#partTip'); if (!e) { e = document.createElement('div'); e.id = 'partTip'; wrap.insertBefore(e, $('#hint')); } return e; };
const mark = () => markParts3D(picks.units.flatMap(itemsOf), picks.over);
export const pickedName = () => { const U = picks.units; return U.length === 1 ? U[0].n : plural(count(U)); };
// Keeps what is selected, its color and its panel in step with the plan. build3D calls it.
export function syncParts() {
  let box = $('#partBox');
  picks.units = picks.units.map(u => ({ ...u, i: itemsOf(u).map(it => it.i) })).filter(u => u.i.length);
  if (picks.over && !shownOf(picks.over.geo).has(picks.over.i)) picks.over = null;
  mark(); if (!picks.over) { const t = $('#partTip'); if (t) t.style.display = 'none'; }
  const U = picks.units, u = U[U.length - 1]; if (!u || mode !== '3d') { if (box) { box.style.display = 'none'; box.innerHTML = ''; } return; }
  if (!box) { box = document.createElement('div'); box.id = 'partBox'; wrap.insertBefore(box, $('#hint')); }
  box.style.display = 'block';
  const n = count(U), wide = u.from === undefined ? [] : levels(u.geo, u.i.includes(u.from) ? u.from : u.i[0]), old = u.from !== undefined && !geoOf(u.geo).asm, its = U.flatMap(itemsOf);
  const size = [0, 1, 2].map(a => fmt(Math.max(...its.map(it => it.bb[a + 3])) - Math.min(...its.map(it => it.bb[a])))).join(' × ');
  box.innerHTML = `<p class="partName">${U.length === 1 ? esc(u.n) : `${U.length} selected`}</p>
    ${U.length > 1 ? `<p class="muted">${U.slice(-4).reverse().map(x => esc(x.n)).join('<br>')}${U.length > 4 ? '<br>…' : ''}</p>` : ''}
    <p class="muted">${plural(n)} · ${esc(size)}</p>
    ${wide.length ? `<p class="muted">Select all of:</p><div class="partUp">${wide.map((l, k) => `<button class="plain${l.i.length === u.i.length ? ' on' : ''}" data-up="${k}" title="${esc(l.n)}"><span>${esc(l.n)}</span><i>${l.i.length.toLocaleString()}</i></button>`).join('')}</div>` : ''}
    ${old ? '<p class="muted">To select seats, bulkheads and other assemblies as one, import the file again once: click the ⋯ next to it under <b>Imported</b>, then <b>Replace…</b></p>' : ''}
    <div class="btnrow"><button class="plain danger" id="ptDel" title="Take it out of the plan (Del)">Delete${n > 1 ? ` ${plural(n)}` : ''}</button><button class="plain" id="ptClear" title="Only how it looks in the 3D view (T)">${allClear(U) ? 'Make solid' : 'Make transparent'}</button><button class="plain" id="ptNone" title="Esc does it too">Deselect</button></div>`;
  $('#ptDel').onclick = removeParts; $('#ptClear').onclick = clearParts; $('#ptNone').onclick = () => { dropParts(); renderPanel(); draw(); };
  box.querySelectorAll('[data-up]').forEach(b => b.onclick = () => widen(wide[+b.dataset.up]));
}
