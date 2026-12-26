// Weight on the page around the drawing: "Total weight" on the right side (what it adds up to, and what stands on each axle), and what
// "Selected" says about the weight of one thing.
import { byId, H, lineTool, mode, S, uid, W } from '../state.js';
import { $ } from '../dom.js';
import { fmtZ } from '../units.js';
import { setSel } from '../selection.js';
import { toW } from '../viewport.js';
import { pickBox, setTool } from '../input/tools.js';
import { draw } from '../render/draw.js';
import { ELEV } from '../render/elevation.js';
import { overhead, SIDES, turn } from '../sides.js';
import { lowTank } from '../step/store.js';
import { esc, toast } from '../ui/feedback.js';
import { bindLenInput, planEdge, renderPanel } from '../ui/panel.js';
import { keep, kept, section, sum, unfold } from '../ui/sections.js';
import { runCommand } from '../desktop/bridge.js';
import { bindName, bindSpots, changeSetting, edit, nameRow, spots } from '../elec/panel.js';
import { deviceName, KINDS, linkName, nextNumber } from '../elec/model.js';
import { gallonText, isTank, list } from '../water/check.js';
import { gallonsOf, waterOf } from '../water/model.js';
import { POUNDS } from '../water/sizes.js';
import { axisIn, startAxles } from './axles.js';
import { lbsText, readLbs } from './balance.js';
import { axles, axlesAskew, body, devLbs, hasWeights, isLoad, lbsOf, loadSet, MOST, setLoad, standing, weights } from './model.js';
import { openVehicle } from './vehicle.js';

// ---- a weight in a text box ----
const exact = v => `${v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 })} lb`;   // as it was typed, without rounding
export const lbsInput = (id, v, hint, title = '') => `<input id="${id}" type="text" value="${v === null ? '' : esc(exact(v))}" placeholder="${esc(hint)}"${title ? ` title="${esc(title)}"` : ''}>`;
// get: the weight now (null: none). put(v): takes a new one, null when the box was emptied. below: true when it may have a minus, or
// what to say when somebody types one.
export const TAKEN = 'Type it without a minus. It is taken off already';
export function bindLbs(inp, get, put, below = 'A weight can’t be below zero here. For something you take out, use “Add a weight” with a minus') {
  if (!inp) return;
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
  inp.addEventListener('change', () => {
    const v = readLbs(inp.value); if (v === get()) { renderPanel(); return; }
    if (Number.isNaN(v) || Math.abs(v) > MOST || (v < 0 && below !== true)) { toast(v < 0 && below !== true ? below : 'Could not read that. Try 85, 84.5 lb or 38 kg'); renderPanel(); return; }
    edit(() => put(v));
  });
}
export const putLbs = (o, v) => { if (v === null) delete o.lbs; else o.lbs = v; };

// ---- the Selected panel ----
const row = (name, text, title = '') => `<div class="fitRow"${title ? ` title="${esc(title)}"` : ''}><span>${name}</span><b>${text}</b></div>`;
// What it puts on each axle, once those are set. p: its middle.
function shares(lbs, p) {
  const X = axles(); if (!X || !lbs) return ''; const a = standing(X, lbs, p); return row('On the front axle', lbsText(a.front)) + row('On the rear axle', lbsText(a.rear));
}
// A box: its weight, and what the water in a tank adds.
export function loadHtml(b) {
  const lbs = lbsOf(b), use = waterOf(b), tank = isTank(use), g = tank ? gallonsOf(b) : 0;
  return `<details class="extra" id="bxLoad" data-use="${use}"${kept('bxLoad') ? ' open' : ''}><summary>Weight${lbs !== null ? `<span class="num">${lbsText(lbs)}</span>` : ''}</summary>
    <div class="row"><label>${tank ? 'Weight, empty' : use === 'heater' ? 'Weight, with water' : 'Weight'}</label>${lbsInput('bLbs', lbs, 'like 85')}</div>
    ${tank ? row('Water when full', `${lbsText(g * POUNDS)} (${gallonText(g)})`) : ''}
    ${shares((lbs || 0) + g * POUNDS, { x: b.x + b.w / 2, y: b.y + b.d / 2 })}
    ${b.name && lbs === null ? '<p class="muted">This was made from a part of the model, so it is in the weight of the empty vehicle already.</p>' : ''}</details>`;
}
export function bindLoad(b) {
  $('#bxLoad summary').onclick = () => keep('bxLoad', !$('#bxLoad').open);
  bindLbs($('#bLbs'), () => lbsOf(b), v => putLbs(b, v));
}
// While the name of a box is typed it can become a tank, or no longer be one.
export function loadRenamed(b) { const d = $('#bxLoad'); if (d && d.dataset.use !== waterOf(b)) { d.outerHTML = loadHtml(b); bindLoad(b); } }
// Several boxes.
export function manyLoadHtml(bs) {
  if (!bs.length || !hasWeights()) return ''; const one = f => bs.every(b => f(b) === f(bs[0]));
  return `<div class="extra"><div class="row"><label>Weight, each</label>${lbsInput('mLbs', one(lbsOf) ? lbsOf(bs[0]) : null, one(lbsOf) ? 'like 85' : 'mixed')}</div></div>`;
}
export const bindManyLoad = bs => bindLbs($('#mLbs'), () => (bs.every(b => lbsOf(b) === lbsOf(bs[0])) ? lbsOf(bs[0]) : undefined), v => bs.forEach(b => putLbs(b, v)));
// A wall, a door, a window or a device: only when there is something about weight in the plan.
export const lbsRow = o => (hasWeights() ? `<div class="row extra"><label>Weight</label>${lbsInput('oLbs', lbsOf(o), 'like 40')}</div>` : '');
export const bindLbsRow = o => bindLbs($('#oLbs'), () => lbsOf(o), v => putLbs(o, v));
// A weight that was put in by itself.
export function markerPanel(el, d) {
  const edge = planEdge(), v = devLbs(d), b = d.on && byId(S.boxes, d.on);
  el.innerHTML = `${nameRow(d, deviceName({ kind: d.kind, n: d.n }))}
    <div class="row" title="For something you take out of the vehicle, type a minus, like −60"><label>Weight</label>${lbsInput('oLbs', v, 'like 180')}</div>
    <div class="row"><label>Height</label><input id="eZ" type="text" value="${esc(fmtZ(d.z))}"></div>
    ${spots(d, edge)}
    ${shares(v, d)}
    ${b ? `<p class="muted">It is on ${esc(linkName({ t: 'box', id: b.id }))} and moves with it.</p>` : ''}`;
  bindName(d); bindSpots(d, edge); bindLbs($('#oLbs'), () => devLbs(d), n => putLbs(d, n), true);
  bindLenInput($('#eZ'), () => d.z, z => { d.z = z; }, true, true, lowTank);
}

// ---- "Total weight" ----
const typeIt = () => { const inp = $('#bLbs') || $('#oLbs'); if (inp) { unfold('selPanel'); if ($('#bxLoad')) { keep('bxLoad', true); $('#bxLoad').open = true; } inp.focus(); inp.select(); inp.scrollIntoView({ block: 'nearest' }); } };
// Puts one in the middle of what you see, when that is in the vehicle, and otherwise in the middle of that.
export function addWeight() {
  const b = body(), c = toW({ x: W / 2, y: H / 2 }), p = b ? { x: b.x, y: b.y } : { x: 0, y: 0 }, half = { x: b ? b.w / 2 : Infinity, y: b ? b.d / 2 : Infinity }, z = KINDS.load.z;
  const see = overhead() ? turn(c) : SIDES.includes(mode) ? { [axisIn(mode)]: c.x * ELEV[mode].h({ x: 1, y: 1 }) } : {}; for (const k in see) if (Math.abs(see[k] - p[k]) <= half[k]) p[k] = Math.round(see[k]);
  const others = (S.devices || []).filter(isLoad); while (others.some(d => Math.hypot(d.x - p.x, d.y - p.y) < 6)) p.x += 12;
  if (loadSet().hide) setLoad({ hide: false }); setTool('select');
  const d = { id: uid(), kind: 'load', n: nextNumber(others), x: p.x, y: p.y, z }; edit(() => { S.devices = [...(S.devices || []), d]; setSel([{ type: 'dev', id: d.id }]); });
  typeIt(); toast('Type what it weighs, then drag it to where it sits');
}
// Shows one of the things in the list of weights in the drawing.
export function showThing(t, focus = false) {
  if (lineTool()) setTool('select'); if (t.kind === 'dev' && isLoad(t.o) && loadSet().hide) setLoad({ hide: false });
  if (t.kind === 'box' || t.kind === 'water') pickBox(t.o.id, []); else if (t.item) { setSel([t.item]); renderPanel(); draw(); } if (focus) typeIt();
}
// How much of what a part of the vehicle may carry is used. The bar changes its color near the limit, and the text says how much is left.
function meter(name, lbs, max) {
  if (!max) return row(name, lbsText(lbs)); const k = lbs / max, over = lbs > max + 0.5;
  return `${row(name, `${lbsText(lbs).replace(' lb', '')} of ${lbsText(max)}`)}<div class="bar${over ? ' over' : k > 0.95 ? ' near' : ''}" role="meter" aria-label="${name}" aria-valuemin="0" aria-valuemax="${Math.round(max)}" aria-valuenow="${Math.round(lbs)}"><i style="width:${Math.max(0, Math.min(100, k * 100)).toFixed(1)}%"></i></div>
    <p class="muted barText${over ? ' bad' : ''}">${over ? `${lbsText(lbs - max)} too much` : `${lbsText(Math.max(0, max - lbs))} left`}</p>`;
}
const SHOWN = 5;
export function renderLoadPanel() {
  const box = section('loadBox', hasWeights()); if (!box) return;
  const r = weights(), e = loadSet(), V = S.load || {}, some = r.all.some(t => t.lbs), add = f => r.all.filter(t => t.lbs && f(t)).reduce((n, t) => n + t.lbs, 0), lines = add(t => t.kind === 'lines'), out = add(t => t.lbs < 0);
  const inside = [r.water && `${lbsText(r.water)} of water`, lines && `about ${lbsText(lines)} of wires and pipes`].filter(Boolean), todo = [];
  if (!V.gross || r.empty === null) todo.push('Add the vehicle’s numbers to see how much more it can carry.'); else if (r.X && !r.stands) todo.push('To see the whole load on each axle, weigh the empty vehicle on a truck scale. That shows each axle on its own.');
  if (axlesAskew()) todo.push('The axles don’t go from the front to the back any more. Check which side is which, or set the axles again.'); else if (!V.axles) todo.push('Set the axles to see how much stands on each of them, and on each side.');
  sum('loadBox', some || S.load ? lbsText(r.total !== null ? r.total : r.added) : '', r.look.length, r.look.some(l => l.bad));
  box.innerHTML = `${!some && !S.load ? '<p class="muted">Type what things weigh when they are selected, or add a weight for people and gear. This then shows if the vehicle can carry it all, and how it sits on the axles.</p>' : `
    ${row('What goes in', lbsText(r.added))}
    ${inside.length || out ? `<p class="muted barText">${inside.length ? `With ${list(inside)}. ` : ''}${out ? `Less ${lbsText(-out)} that you take out.` : ''}</p>` : ''}
    ${r.empty !== null ? row('The vehicle, empty', lbsText(r.empty)) : ''}
    ${r.total !== null ? meter('Altogether', r.total, V.gross) : ''}
    ${r.stands ? meter('Front axle', r.stands.front, V.maxFront) + meter('Rear axle', r.stands.rear, V.maxRear) : r.puts ? row('Adds to the front axle', lbsText(r.puts.front)) + row('Adds to the rear axle', lbsText(r.puts.rear)) : ''}
    ${r.sides ? row(r.total === null ? 'Of that on the left' : 'Left side', lbsText(r.sides.left)) + row(r.total === null ? 'And on the right' : 'Right side', lbsText(r.sides.right)) : ''}
    ${todo.map(t => `<p class="muted">${t}</p>`).join('')}`}
    ${r.states ? `<div class="row"><label>Water</label><select id="ldTanks">${Object.entries(r.states).map(([k, t]) => `<option value="${k}"${k === r.state ? ' selected' : ''}>${t}</option>`).join('')}</select></div>` : ''}
    ${r.look.length ? `<p class="lookHead">To look at</p>${r.look.map(l => `<p class="muted${l.bad ? ' bad' : ''}">${esc(l.t)}.</p>`).join('')}` : ''}
    ${r.missing.length ? `<p class="lookHead">${r.missing.length} without a weight</p>${r.missing.slice(0, SHOWN).map((t, i) => `<button class="plain look" data-miss="${i}"><span>${esc(t.name)}</span></button>`).join('')}${r.missing.length > SHOWN ? `<p class="muted">and ${r.missing.length - SHOWN} more</p>` : ''}` : ''}
    <div class="btnrow"><button class="plain" id="ldAdd" title="People, clothes, tools, or something you take out">Add a weight</button><button class="plain" id="ldList">Weight list…</button><button class="plain" id="ldCar">Vehicle’s numbers…</button><button class="plain" id="ldAxles">Set the axles…</button></div>
    <div class="row"><label class="cb"><input type="checkbox" id="ldShow"${e.hide ? '' : ' checked'}> Show axles and balance</label></div>
    <div class="row"><label class="cb"><input type="checkbox" id="ldTags"${e.tags ? ' checked' : ''}> Weights at the names</label></div>
    ${some ? '<p class="muted">This is for planning. Weigh the vehicle before a trip, each axle on its own.</p>' : ''}`;
  $('#ldAdd').onclick = addWeight; $('#ldCar').onclick = () => openVehicle(); $('#ldAxles').onclick = () => startAxles(); if ($('#ldList')) $('#ldList').onclick = () => runCommand('weightList');
  $('#ldShow').onchange = ev => changeSetting(setLoad, { hide: !ev.target.checked }); $('#ldTags').onchange = ev => changeSetting(setLoad, { tags: ev.target.checked });
  if ($('#ldTanks')) $('#ldTanks').onchange = ev => changeSetting(setLoad, { tanks: ev.target.value });
  box.querySelectorAll('[data-miss]').forEach(b => b.onclick = () => showThing(r.missing[b.dataset.miss], true));
}
