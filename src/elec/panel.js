// The wiring on the page around the drawing: the box of the tool (what to add, which power, where wires run), "All wiring"
// on the right side (what shows, and the numbers that sizes are worked out with), what "Selected" says about a wire, a
// device and a "don't drill" area, and what a box is electrically. The box of the Water tool and its hints are the same ones;
// the rest of what is about water and air is in water/panel.js, and what is about weight in load/panel.js.
import { byId, lineTool, mode, S, sel, tool, wiring } from '../state.js';
import { $, wrap } from '../dom.js';
import { fmt, fmtZ, noLen, parseZ } from '../units.js';
import { after, save, snapshot } from '../history.js';
import { selList, setSel } from '../selection.js';
import { setTool } from '../input/tools.js';
import { draw } from '../render/draw.js';
import { DARK } from '../render/palette.js';
import { build3D, inside3D } from '../render/view3d.js';
import { lowTank, lowZ } from '../step/store.js';
import { cutPlanes } from '../ui/cutaway.js';
import { isLevel, overhead, pairWords, theSide } from '../sides.js';
import { esc, toast } from '../ui/feedback.js';
import { runCommand } from '../desktop/bridge.js';
import { bindLenInput, planEdge, renderPanel } from '../ui/panel.js';
import { section, sum } from '../ui/sections.js';
import { notesOf, sizeText } from '../water/check.js';
import { hasWater, isWet, PIPES, pipesAt, waterOf } from '../water/model.js';
import { bindWater, pipePanel, pipesText, renderWaterPanel, waterHtml } from '../water/panel.js';
import { isLoad } from '../load/model.js';
import { bindLbsRow, lbsRow, loadRenamed, markerPanel, renderLoadPanel } from '../load/panel.js';
import { sizesOf, USUAL } from '../water/sizes.js';
import { ampsText, circuits, feetText, fuseWord, wattsText } from './circuits.js';
import { deviceName, devicesShown, elec, KINDS, linesShown, linkName, ROLES, roleOf, setElec, SYS, wiresAt, wireName, zonesShown } from './model.js';
import { len, tidy } from './route.js';
import { GAUGES } from './size.js';
import { chooseWiring, drawsLine, zoning } from './tool.js';

export const spot = sys => `<i class="spot" style="background:${DARK.wire[sys]}"></i>`;
export const edit = fn => { snapshot(); fn(); after(); };
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const systems = () => Object.keys(SYS);
const kindsFor = wet => Object.keys(KINDS).filter(k => !!KINDS[k].lines === wet && !KINDS[k].load);   // the devices of the Water or of the Wiring tool

// ---- the box of the tool, over the drawing ----
export function syncWireBox() {
  let box = $('#wireBox'); if (!lineTool()) { if (box) box.style.display = 'none'; return; }
  if (!box) { box = document.createElement('div'); box.id = 'wireBox'; wrap.insertBefore(box, $('#hint')); }
  const wet = tool === 'pipe', what = wet ? PIPES : SYS, { sys } = wiring, size = wet && (wiring.sizes[sys] || USUAL[sys]);
  const adds = [wet ? ['pipe', 'Pipe', 'A pipe, a hose or an air duct'] : ['wire', 'Wire'], ...kindsFor(wet).map(k => [k, KINDS[k].name]), ['zone', 'Don’t drill', 'Mark where nobody may drill through the floor (in Plan or Bottom)']];
  // From above and below, lines run on the outside. The choice in the plan stays what it is, unless it was a typed height.
  const at = ['at', 'Height', 'At a height that you type'], runs = isLevel(mode) ? [mode === 'top' ? ['ceiling', 'Roof', 'On top of what is there'] : ['floor', 'Under floor', 'Under what is there'], at] : [['ceiling', 'Ceiling', 'Right under the ceiling'], ['floor', 'Floor', 'On the floor'], at];
  const runsOn = k => (isLevel(mode) && k !== 'at' ? wiring.run !== 'at' : wiring.run === k);
  const chip = (what, k, text, on, title = '') => `<button class="plain${on ? ' on' : ''}" data-${what}="${k}"${title ? ` title="${title}"` : ''}>${text}</button>`;
  box.style.display = 'block';
  box.innerHTML = `<div class="partHead"><b>${wet ? 'Water and air' : 'Wiring'}</b><button class="plain" id="wrDone">Done</button></div>
    <div class="chips three">${adds.map(([k, n, t]) => chip('kind', k, n, wiring.kind === k, t)).join('')}</div>
    ${!drawsLine() ? '' : `<p>${wet ? 'Carries' : 'Power'}</p><div class="chips three">${Object.keys(what).map(k => chip('sys', k, spot(k) + what[k].name, sys === k, what[k].about)).join('')}</div>
    ${wet ? `<div class="row"><label>Size</label><select id="wrSize">${sizesOf(sys).map(v => `<option value="${v}"${v === size ? ' selected' : ''}>${sizeText(v)}${v === USUAL[sys] ? ' (usual)' : ''}</option>`).join('')}</select></div>` : ''}
    <p>Runs along</p><div class="chips three">${runs.map(([k, n, t]) => chip('run', k, n, runsOn(k), t)).join('')}</div>
    ${wiring.run === 'at' ? `<div class="row" title="Below the floor: with a minus, like −4&quot;"><label>Above the floor</label><input id="wrAt" type="text" value="${esc(fmtZ(wiring.at))}"></div>` : ''}`}`;
  const choose = change => { chooseWiring(change); renderElecPanel(); draw(); };
  $('#wrDone').onclick = () => setTool('select');
  for (const what of ['kind', 'sys', 'run']) box.querySelectorAll(`[data-${what}]`).forEach(b => b.onclick = () => choose({ [what]: b.dataset[what] }));
  if ($('#wrSize')) $('#wrSize').onchange = e => { const v = parseFloat(e.target.value); if (v === USUAL[sys]) delete wiring.sizes[sys]; else wiring.sizes[sys] = v; choose({}); };
  const inp = $('#wrAt'); if (!inp) return;
  inp.addEventListener('change', () => { const v = parseZ(inp.value); if (Number.isFinite(v)) choose({ at: v }); else { toast(noLen(inp.value, 'Could not read that. Try 3\' or 36"')); syncWireBox(); } });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
}
// What the hint at the bottom says while the tool is on.
export function wiringHint() {
  const d = wiring.draft, o = wiring.over, wet = tool === 'pipe', touch = 'Esc when you are done';
  if (wiring.kind === 'zone') return zoning() ? `<b>Don’t drill</b>: drag a rectangle over the part of the floor where nobody may drill. A ${wet ? 'pipe' : 'wire'} that goes through the floor there turns red` : '<b>Don’t drill</b>: switch to Plan or Bottom to mark where nobody may drill';
  const inside = mode === '3d' && S.underlay && !cutPlanes().length && !inside3D() ? ' · to reach the inside, fly in with the arrow keys, or tick Roof or a side under “Cut away”' : '';
  const kind = KINDS[wiring.kind], name = wet ? PIPES[wiring.sys].name : 'Wire';
  if (kind) return `<b>${kind.name}</b>: click ${kind.inline ? 'the pipe it goes in, or ' : ''}${overhead() ? `where it goes. ${kind.z === null ? 'It goes against the ceiling' : 'You can type its height in the panel'}` : 'the wall or the box it goes on'}${inside} · ${touch}`;
  if (!d) return `<b>${name}</b>: click what it starts at: ${wet ? `${PIPES[wiring.sys].from}, another pipe` : 'a box, an outlet, a light, another wire'} or any spot${inside} · ${touch}`;
  const so = len(tidy([...d.ways.flat(), ...(o && o.way ? o.way : [])]));
  return `<b>${so > 0.05 ? fmt(so) : name}</b>${so > 0.05 ? ' &nbsp;' : ': '}Click where it goes next, or the box or device it ends at. ${wet ? `On a pipe of the same kind it joins that one; with ${mode === '3d' ? 'Alt' : 'Ctrl'} it runs along it` : 'To run along another wire, click where to join it and where to leave it'} · Shift: straight there · Backspace: one step back · Enter or right-click: end it here`;
}

// ---- "All wiring" ----
// These settings are not undo steps, like the other settings of the plan. put: setElec or setWater.
export function changeSetting(put, change) {
  put(change); const seen = new Set([...linesShown(), ...devicesShown(), ...zonesShown()].map(o => o.id));
  setSel(selList().filter(i => !['wire', 'pipe', 'dev', 'zone'].includes(i.type) || seen.has(i.id)));   // what is hidden doesn't stay selected
  save(); renderPanel(); if (mode === '3d') build3D(false); draw();
}
const setting = change => changeSetting(setElec, change);
// A number in one of these sections. get: the settings as they are.
export function bindSetting(id, key, put, get) {
  const inp = $(id); if (inp) inp.addEventListener('change', () => { const v = parseFloat(inp.value), was = get()[key]; changeSetting(put, { [key]: v }); if (get()[key] !== v) { toast(`Use a number from ${inp.min} to ${inp.max}`); changeSetting(put, { [key]: was }); } });
}
export function renderElecPanel() {
  syncWireBox(); renderWaterPanel(); renderLoadPanel();
  const box = section('elecBox', !!S.wires || (S.devices || []).some(d => !isWet(d) && !isLoad(d)) || tool === 'wire' || (!!S.zones && tool !== 'pipe' && !hasWater())); if (!box) return;
  const e = elec(), info = [...circuits().values()], used = systems().filter(k => info.some(r => r.w.sys === k)), look = info.filter(r => r.notes.length).sort((a, b) => b.bad - a.bad || a.w.n - b.w.n), MOST = 6;
  sum('elecBox', info.length ? plural(info.length, 'wire') : '', look.length, look.some(r => r.bad));
  box.innerHTML = `<div class="row"><label class="cb"><input type="checkbox" id="wShow"${e.hide ? '' : ' checked'}> Show the wiring</label></div>
    ${used.length < 2 || e.hide ? '' : used.map(k => `<div class="row"><label class="cb"><input type="checkbox" data-off="${k}"${e.off.includes(k) ? '' : ' checked'}> ${spot(k)}${SYS[k].name} <span class="muted">(${info.filter(r => r.w.sys === k).length})</span></label></div>`).join('')}
    <div class="row"><label>Extra length, for slack (%)</label><input id="wSlack" type="number" min="0" max="100" step="1" value="${e.slack}"></div>
    <div class="row"><label>Voltage it may lose (%)</label><input id="wDrop" type="number" min="0.5" max="20" step="0.5" value="${e.drop}"></div>
    ${used.includes('pv') ? `<div class="row"><label>Voltage of the solar panels (in series, add them up)</label><input id="wPv" type="number" min="5" max="1000" step="1" value="${e.pv}"></div>` : ''}
    ${look.length ? `<p class="lookHead">${plural(look.length, 'wire')} to look at</p>${look.slice(0, MOST).map(r => `<button class="plain look${r.bad ? ' bad' : ''}" data-look="${esc(r.w.id)}"><b>${r.w.n}</b><span>${esc(r.notes.find(n => n.bad === r.bad).t)}</span></button>`).join('')}${look.length > MOST ? `<p class="muted">and ${look.length - MOST} more</p>` : ''}` : ''}
    ${info.length ? '<div class="btnrow"><button class="plain" id="wList">Wire list…</button></div>' : ''}
    <p class="muted">Wire sizes and fuses here are for planning. Have an electrician check them before you buy or connect anything.</p>`;
  if ($('#wList')) $('#wList').onclick = () => runCommand('wireList');
  $('#wShow').onchange = ev => setting({ hide: !ev.target.checked });
  box.querySelectorAll('[data-off]').forEach(cb => cb.onchange = () => setting({ off: cb.checked ? e.off.filter(k => k !== cb.dataset.off) : [...e.off, cb.dataset.off] }));
  for (const [id, key] of [['#wSlack', 'slack'], ['#wDrop', 'drop'], ['#wPv', 'pv']]) bindSetting(id, key, setElec, elec);
  box.querySelectorAll('[data-look]').forEach(b => b.onclick = () => { if (lineTool()) setTool('select'); const r = circuits().get(b.dataset.look); if (e.off.includes(r.w.sys) || e.hide) setElec({ hide: false, off: e.off.filter(k => k !== r.w.sys) }); setSel([{ type: 'wire', id: b.dataset.look }]); renderPanel(); draw(); });
}

// ---- the Selected panel ----
export const nameRow = (o, usual, label = 'Name') => `<div class="row"><label>${label}</label><input id="eName" type="text" maxlength="60" value="${esc(typeof o.label === 'string' ? o.label.trim() : '')}" placeholder="${esc(usual)}"></div>`;
// The name shows in the drawing as it is typed, without filling this panel again. It is one undo step.
export function bindName(o) {
  const inp = $('#eName'); let typing = false;
  inp.addEventListener('input', () => { if (!typing) { snapshot(); typing = true; } const v = inp.value.trim(); if (v) o.label = v; else delete o.label; save(); draw(); renderElecPanel(); });
  inp.addEventListener('blur', () => { typing = false; }); inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
}
// "1500", "1,500 W" or "1.5 kW". Empty: null.
export function parseWatts(t) { const m = /^\s*([\d,]*\.?\d+)\s*(k?)w?(atts?)?\s*$/i.exec(t); return !t.trim() ? null : m ? parseFloat(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1) : NaN; }
function bindWatts(id, o) {
  const inp = $(id); if (!inp) return;
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
  inp.addEventListener('change', () => { const v = parseWatts(inp.value); if (v === null || v === 0) { if (o.watts) edit(() => { delete o.watts; }); } else if (v > 0 && v < 1e6) { if (v !== o.watts) edit(() => { o.watts = v; }); } else { toast('Could not read that. Try 1200 or 1.2 kW'); renderPanel(); } });
}
const wattsRow = (label, id, o, hint = 'like 60') => `<div class="row"><label>${label}</label><input id="${id}" type="text" value="${o.watts > 0 ? esc(o.watts.toLocaleString()) : ''}" placeholder="${esc(hint)}"></div>`;
// How far something is from two sides of the model, or of the walls when there is none.
export const spots = (o, edge, x = 'eX', y = 'eY') => (edge ? `<div class="row extra" title="${edge.tip}"><label>From ${theSide('left')}</label><input id="${x}" type="text" value="${esc(fmtZ(o.x - edge.x))}"></div>
  <div class="row extra" title="${edge.tip}"><label>From ${theSide('back')}</label><input id="${y}" type="text" value="${esc(fmtZ(o.y - edge.y))}"></div>` : '');
export const bindSpots = (o, edge, x = 'eX', y = 'eY') => { if (!edge) return; const any = () => -1e6; bindLenInput($(`#${x}`), () => o.x - edge.x, v => { o.x = edge.x + v; }, true, true, any); bindLenInput($(`#${y}`), () => o.y - edge.y, v => { o.y = edge.y + v; }, true, true, any); };

function wirePanel(el, w) {
  const r = circuits().get(w.id), { load: l, size: z } = r, known = l.watts > 0, chosen = GAUGES.includes(w.gauge) ? w.gauge : '';
  el.innerHTML = `${nameRow(w, wireName({ n: w.n }))}
    <div class="row"><label>Power</label><select id="wSys">${systems().map(k => `<option value="${k}"${k === w.sys ? ' selected' : ''}>${SYS[k].name}</option>`).join('')}</select></div>
    <div class="fitRow"><span>From</span><b>${esc(r.from.name)}</b></div>
    <div class="fitRow"><span>To</span><b>${esc(r.to.name)}</b></div>
    <div class="fitRow"><span>Length</span><b>${esc(fmt(r.inches))}</b></div>
    <div class="fitRow"><span>With slack</span><b>${feetText(r.feet)}</b></div>
    <div class="fitRow"><span>Carries</span><b>${known ? `${wattsText(l.watts)} · ${ampsText(z.amps)}` : 'not known yet'}</b></div>
    ${wattsRow('Watts, if you know better', 'wWatts', w, known && !l.typed ? String(Math.round(l.watts)) : 'like 60')}
    <div class="row"><label>Wire size</label><select id="wGauge"><option value="">${z && z.gauge ? `Suggested: ${z.gauge} AWG` : 'Suggested'}</option>${GAUGES.map(g => `<option value="${g}"${g === chosen ? ' selected' : ''}>${g} AWG</option>`).join('')}</select></div>
    ${z && z.fuse !== null ? `<div class="fitRow"><span>${SYS[w.sys].ac ? 'Breaker' : 'Fuse'}</span><b>${z.fuse} A ${r.guard.on ? `on ${esc(wireName(r.guard.on))}` : `at ${esc(r.guard.at)}`}</b></div>` : ''}
    ${z && z.drop !== null ? `<div class="fitRow"><span>Voltage lost</span><b>${z.drop.toFixed(1)}%${r.total > z.drop + 0.05 ? `, ${r.total.toFixed(1)}% in all` : ''}</b></div>` : ''}
    ${r.beside && z ? `<p class="muted">${plural(r.beside, 'other wire')} ${r.beside === 1 ? 'runs' : 'run'} along with it, which is counted in the size.</p>` : ''}
    ${r.guard.on && z ? `<p class="muted">The ${fuseWord(r)} on ${esc(wireName(r.guard.on))} protects this one too, so it has to be thick enough for that.</p>` : ''}
    ${notesHtml(r.notes)}`;
  bindName(w); bindWatts('#wWatts', w);
  $('#wSys').onchange = e => edit(() => { w.sys = e.target.value; });
  $('#wGauge').onchange = e => edit(() => { if (e.target.value) w.gauge = e.target.value; else delete w.gauge; });
}
export const notesHtml = L => L.map(n => `<p class="muted${n.bad ? ' bad' : ''}">${esc(n.t)}.</p>`).join('');
const wiresText = L => (L.length ? `<p class="muted">On ${L.map(w => `${esc(wireName(w))} (${SYS[w.sys].name})`).join(', ')}.</p>` : '<p class="muted">No wire goes to it yet.</p>');
function devicePanel(el, d) {
  if (isLoad(d)) { markerPanel(el, d); return; }
  const edge = planEdge(), b = d.on && byId(S.boxes, d.on), wet = isWet(d), W = wiresAt('dev', d.id);
  el.innerHTML = `<div class="row"><label>Type</label><select id="eKind">${kindsFor(wet).map(k => `<option value="${k}"${k === d.kind ? ' selected' : ''}>${KINDS[k].name}</option>`).join('')}</select></div>
    ${nameRow(d, deviceName({ kind: d.kind, n: d.n }))}
    ${KINDS[d.kind].role === 'load' ? wattsRow(d.kind === 'outlet' ? 'Watts, for what you plug in' : 'Watts it uses', 'eWatts', d) : ''}
    <div class="row"><label>Height</label><input id="eZ" type="text" value="${esc(fmtZ(d.z))}"></div>
    ${spots(d, edge)}${lbsRow(d)}
    ${wet ? pipesText(pipesAt('dev', d.id)) + notesHtml(notesOf('dev', d.id)) : ''}${!wet || W.length ? wiresText(W) : ''}${b ? `<p class="muted">It is on ${esc(linkName({ t: 'box', id: b.id }))} and moves with it.</p>` : ''}`;
  bindName(d); bindWatts('#eWatts', d); bindSpots(d, edge); bindLbsRow(d);
  bindLenInput($('#eZ'), () => d.z, v => { d.z = v; }, true, true, wet ? lowTank : lowZ);
  $('#eKind').onchange = e => edit(() => { d.kind = e.target.value; d.n = 0; d.n = Math.max(0, ...S.devices.filter(q => q.kind === d.kind).map(q => q.n)) + 1; });
}
function zonePanel(el, z) {
  const edge = planEdge();
  el.innerHTML = `${nameRow(z, 'Don\'t drill')}
    <div class="row"><label>${pairWords('left')}</label><input id="zW" type="text" value="${esc(fmt(z.w))}"></div>
    <div class="row"><label>${pairWords('front')}</label><input id="zD" type="text" value="${esc(fmt(z.d))}"></div>
    ${spots(z, edge)}
    <p class="muted">A wire or pipe that goes below the floor in here turns red. The app can't know where drilling is dangerous: use the guide from the maker of the vehicle.</p>`;
  bindName(z); bindSpots(z, edge); bindLenInput($('#zW'), () => z.w, v => { z.w = v; }); bindLenInput($('#zD'), () => z.d, v => { z.d = v; });
}
// Fills "Selected" when that is a wire, a pipe, a device or a "don't drill" area. Returns false when it is something else.
export function wiringPanel(el) {
  const make = { wire: [S.wires, wirePanel], pipe: [S.pipes, pipePanel], dev: [S.devices, devicePanel], zone: [S.zones, zonePanel] }[sel.type]; if (!make) return false;
  const o = byId(make[0] || [], sel.id); if (!o) { setSel([]); renderPanel(); return true; }
  make[1](el, o); return true;
}

// ---- what a box is, electrically ----
let unfolded = false;   // opened by hand, on a box that isn't electrical
export function powerHtml(b) {
  const role = roleOf(b), L = wiresAt('box', b.id), W = ROLES[role].watts;
  return `<details class="extra" id="bxPower"${role !== 'none' || L.length || tool === 'wire' || unfolded ? ' open' : ''}><summary>Power</summary>
    <div class="row"><label>This is</label><select id="bRole">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}"${k === role ? ' selected' : ''}>${r.name}</option>`).join('')}</select></div>
    ${W ? wattsRow(W, 'bWatts', b, 'like 1200') : ''}${L.length ? wiresText(L) : ''}</details>`;
}
export function bindPower(b) {
  $('#bxPower summary').onclick = () => { unfolded = !$('#bxPower').open; };
  $('#bRole').onchange = e => edit(() => { b.role = e.target.value; });
  bindWatts('#bWatts', b);
}
// A name is being typed. The name of a box (b, when it is just one) also says what it is, until that is chosen by hand.
export function renamed(b) {
  if (b && $('#bxPower') && $('#bRole').value !== roleOf(b)) { $('#bxPower').outerHTML = powerHtml(b); bindPower(b); }
  if (b && $('#bxWater') && $('#bUse').value !== waterOf(b)) { $('#bxWater').outerHTML = waterHtml(b); bindWater(b); }
  if (b) loadRenamed(b);
  renderElecPanel();
}
