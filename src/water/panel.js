// Water and air on the page around the drawing: "All water and air" on the right side (what shows, what the tanks hold,
// what needs a look), what "Selected" says about a pipe or duct, and what a box is for them. The box of the tool and its hints
// are shared with the wiring (elec/panel.js).
import { lineTool, S, tool, wiring } from '../state.js';
import { $ } from '../dom.js';
import { clamp } from '../geom.js';
import { fmt, fmtZ, fracIn, noLen, parseZ } from '../units.js';
import { setSel } from '../selection.js';
import { setTool } from '../input/tools.js';
import { draw } from '../render/draw.js';
import { gapText } from '../step/fit.js';
import { esc, toast } from '../ui/feedback.js';
import { renderPanel } from '../ui/panel.js';
import { section, sum } from '../ui/sections.js';
import { runCommand } from '../desktop/bridge.js';
import { feetText } from '../elec/circuits.js';
import { bindName, bindSetting, changeSetting, edit, nameRow, notesHtml, plural, spot } from '../elec/panel.js';
import { flatPts, itemOf, nextNumber } from '../elec/model.js';
import { rejoin } from '../elec/route.js';
import { cfmText, gallonText, isTank, notesOf, plumbing, sizeText } from './check.js';
import { FALLS, gallonsOf, isWet, pipeName, pipesAt, PIPES, setWater, sizeOf, typedGallons, USES, usualSize, water, waterOf } from './model.js';
import { carries, POUNDS, sizesOf } from './sizes.js';

const pounds = gallons => `${(Math.round(gallons * POUNDS / 5) * 5).toLocaleString()} lb`;

// ---- "All water and air" ----
// What the tanks hold, in a few words: "40 gallons", or "40 gal fresh, 30 gray".
function holds(tanks) {
  const all = use => tanks.filter(t => t.use === use).reduce((n, t) => n + t.gallons, 0), [f, g] = ['fresh', 'gray'].map(all), num = v => gallonText(v).replace(/ gallons?$/, '');
  return f && g ? `${num(f)} gal fresh, ${num(g)} gray` : gallonText(f || g);
}
export function renderWaterPanel() {
  const P = S.pipes || [], { tanks, look } = plumbing(), wet = P.length > 0 || (S.devices || []).some(isWet), box = section('waterBox', wet || tanks.length > 0 || tool === 'pipe'); if (!box) return;
  const e = water(), used = Object.keys(PIPES).filter(k => P.some(w => w.sys === k)), MOST = 6, ducts = used.includes('duct') || (tool === 'pipe' && wiring.sys === 'duct');
  sum('waterBox', tanks.length ? holds(tanks) : P.length ? plural(P.length, used.length === 1 && used[0] === 'duct' ? 'duct' : 'pipe') : '', look.length, look.some(q => q.bad));
  box.innerHTML = `<div class="row"><label class="cb"><input type="checkbox" id="waShow"${e.hide ? '' : ' checked'}> Show pipes and ducts</label></div>
    ${used.length < 2 || e.hide ? '' : used.map(k => `<div class="row"><label class="cb"><input type="checkbox" data-off="${k}"${e.off.includes(k) ? '' : ' checked'}> ${spot(k)}${PIPES[k].name} <span class="muted">(${P.filter(w => w.sys === k).length})</span></label></div>`).join('')}
    ${tanks.map(t => `<div class="fitRow"><span>${esc(t.name)}</span><b>${gallonText(t.gallons)}, ${pounds(t.gallons)}</b></div>`).join('')}
    <div class="row"><label>Extra length, for cutting (%)</label><input id="waSlack" type="number" min="0" max="100" step="1" value="${e.slack}"></div>
    <div class="row"><label>Drains go down, per foot</label><select id="waFall">${FALLS.map(v => `<option value="${v}"${v === e.fall ? ' selected' : ''}>${sizeText(v)}${v === 0.25 ? ' (usual)' : ''}</option>`).join('')}</select></div>
    ${ducts ? `<div class="row"><label>Insulation around ducts (inches)</label><input id="waWrap" type="number" min="0" max="4" step="0.25" value="${e.wrap}"></div>` : ''}
    ${look.length ? `<p class="lookHead">${plural(look.length, 'thing')} to look at</p>${look.slice(0, MOST).map((q, i) => `<button class="plain look${q.bad ? ' bad' : ''}" data-look="${i}">${q.tag ? `<b>${esc(q.tag)}</b><span>` : `<span><b>${esc(q.name)}:</b> `}${esc(q.t)}</span></button>`).join('')}${look.length > MOST ? `<p class="muted">and ${look.length - MOST} more</p>` : ''}` : ''}
    ${wet || tanks.length ? '<div class="btnrow"><button class="plain" id="waList">Water parts list…</button></div>' : ''}
    <p class="muted">Sizes, slopes and gallons here are for planning. Check them against the instructions of what you buy.</p>`;
  if ($('#waList')) $('#waList').onclick = () => runCommand('waterList');
  $('#waShow').onchange = ev => changeSetting(setWater, { hide: !ev.target.checked });
  box.querySelectorAll('[data-off]').forEach(cb => { cb.onchange = () => changeSetting(setWater, { off: cb.checked ? e.off.filter(k => k !== cb.dataset.off) : [...e.off, cb.dataset.off] }); });
  $('#waFall').onchange = ev => changeSetting(setWater, { fall: parseFloat(ev.target.value) });
  bindSetting('#waSlack', 'slack', setWater, water); bindSetting('#waWrap', 'wrap', setWater, water);
  box.querySelectorAll('[data-look]').forEach(b => { b.onclick = () => find(look[b.dataset.look].item); });
}
// Selects something of the water, and shows it when it is hidden.
export function find(item) {
  if (lineTool()) setTool('select');
  const w = item.type === 'pipe' && S.pipes.find(q => q.id === item.id), e = water(), kinds = w ? [w.sys] : item.type === 'dev' ? pipesAt('dev', item.id).map(q => q.sys) : [];
  if (item.type !== 'box' && (e.hide || kinds.some(k => e.off.includes(k)))) setWater({ hide: false, off: e.off.filter(k => !kinds.includes(k)) });
  setSel([item]); renderPanel(); draw();
}

// ---- the Selected panel for a pipe or duct ----
export const pipesText = L => (L.length ? `<p class="muted">On ${L.map(w => esc(pipeName(w))).join(', ')}.</p>` : '<p class="muted">No pipe goes to it yet.</p>');
// One end of it. Its height can be typed when it is on a box, or on nothing: in the plan that can't be seen.
const endHtml = (q, id, start) => `<div class="fitRow"><span>${start ? 'From' : 'To'}</span><b>${esc(q.name)}</b></div>
  ${!q.link || q.link.t === 'box' ? `<div class="row"><label>Height ${start ? 'at its start' : 'at its end'}</label><input id="${id}" type="text" value="${esc(fmtZ(q.p.z))}"></div>` : `<div class="fitRow"><span>Height ${start ? 'at its start' : 'at its end'}</span><b>${esc(fmtZ(q.p.z))}</b></div>`}`;
function bindEnd(id, w, q) {
  const inp = $(id); if (!inp) return; inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
  inp.addEventListener('change', () => {
    const z = parseZ(inp.value), b = q.link && itemOf(q.link), k = q.end ? 'b' : 'a'; if (Math.abs(z - q.p.z) < 1e-6) { inp.value = fmtZ(q.p.z); return; }
    if (!Number.isFinite(z) || (b && (z < b.z0 - 0.01 || z > b.z1 + 0.01))) { toast(Number.isFinite(z) ? `${q.name} goes from ${fmtZ(b.z0)} to ${fmtZ(b.z1)}` : noLen(inp.value, 'Could not read that. Try 8" or 1\'6"')); inp.value = fmtZ(q.p.z); return; }
    edit(() => { if (b) w[k] = { ...q.link, o: { ...q.link.o, z: clamp(z - b.z0, 0, b.z1 - b.z0) } }; else w.pts = rejoin(flatPts(w), q.end, { ...q.p, z }); });
  });
}
export function pipePanel(el, w) {
  const r = plumbing().lines.get(w.id), duct = w.sys === 'duct', usual = usualSize(w), own = sizesOf(w.sys).includes(w.size) ? w.size : null;
  const row = (a, b) => `<div class="fitRow"><span>${a}</span><b>${esc(b)}</b></div>`;
  el.innerHTML = `${nameRow(w, pipeName({ sys: w.sys, n: w.n }))}
    <div class="row"><label>Carries</label><select id="piSys">${Object.entries(PIPES).map(([k, p]) => `<option value="${k}"${k === w.sys ? ' selected' : ''}>${p.name}</option>`).join('')}</select></div>
    ${endHtml(r.from, 'piA', true)}${endHtml(r.to, 'piB', false)}
    ${row('Length', fmt(r.inches))}${row('With extra', feetText(r.feet))}
    <div class="row"><label>Size</label><select id="piSize"><option value="">Usual: ${sizeText(usual)}</option>${sizesOf(w.sys).map(v => `<option value="${v}"${v === own ? ' selected' : ''}>${sizeText(v)}</option>`).join('')}</select></div>
    ${r.pumped ? '<p class="muted">Water is pumped through it, so it doesn’t need a slope.</p>' : ''}
    ${r.gravity && !r.short ? row('Goes down', fmt(r.from.p.z - r.to.p.z)) + row('Could start lower by', r.spare > 0.1 ? gapText(r.spare) : 'nothing') : ''}
    ${duct ? row('Air in it', r.flow ? `about ${cfmText(r.flow)}` : 'not known yet') + row('This size carries', `up to ${cfmText(carries(sizeOf(w)))}`) : ''}
    ${notesHtml(r.notes)}`;
  bindName(w); bindEnd('#piA', w, r.from); bindEnd('#piB', w, r.to);
  $('#piSys').onchange = e => edit(() => { w.sys = e.target.value; w.n = nextNumber(S.pipes.filter(q => q !== w && q.sys === w.sys)); if (!sizesOf(w.sys).includes(w.size)) delete w.size; });
  $('#piSize').onchange = e => edit(() => { if (e.target.value) w.size = parseFloat(e.target.value); else delete w.size; });
}

// ---- what a box is, for water and air ----
let unfolded = false;   // opened by hand, on a box that has nothing to do with them
export function waterHtml(b) {
  const use = waterOf(b), L = pipesAt('box', b.id), own = typedGallons(b), full = gallonsOf(b), num = (label, id, v, hint) => `<div class="row"><label>${label}</label><input id="${id}" type="text" value="${v ? esc(v) : ''}" placeholder="${esc(hint)}"></div>`;
  return `<details class="extra" id="bxWater"${use !== 'none' || L.length || tool === 'pipe' || unfolded ? ' open' : ''}><summary>Water and air</summary>
    <div class="row"><label>This is</label><select id="bUse">${Object.entries(USES).map(([k, u]) => `<option value="${k}"${k === use ? ' selected' : ''}>${u.name}</option>`).join('')}</select></div>
    ${isTank(use) ? `${num('Gallons, if you know', 'bGal', own && fracIn(own), gallonText(gallonsOf({ ...b, gal: 0 })))}<p class="muted">${own ? '' : `This size holds about ${gallonText(full)}. `}Full, the water weighs ${pounds(full)}.</p>` : ''}
    ${use === 'air' ? num('Air it moves (cfm)', 'bCfm', b.cfm > 0 && String(b.cfm), 'like 400') : ''}
    ${use !== 'none' || L.length ? pipesText(L) : ''}${notesHtml(notesOf('box', b.id))}</details>`;
}
export function bindWater(b) {
  $('#bxWater summary').onclick = () => { unfolded = !$('#bxWater').open; };
  $('#bUse').onchange = e => edit(() => { b.water = e.target.value; });
  for (const [id, key, most, example] of [['#bGal', 'gal', 1000, '30'], ['#bCfm', 'cfm', 5000, '400']]) {
    const inp = $(id); if (!inp) continue; inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('change', () => {
      const m = /^\s*([\d,]*\.?\d+)\s*(gal(lons?)?|cfm)?\.?\s*$/i.exec(inp.value), v = m ? parseFloat(m[1].replace(/,/g, '')) : inp.value.trim() ? NaN : 0;
      if (!(v >= 0 && v <= most)) { toast(`Could not read that. Try ${example}`); renderPanel(); } else if (v !== (b[key] || 0)) edit(() => { if (v) b[key] = v; else delete b[key]; });
    });
  }
}
