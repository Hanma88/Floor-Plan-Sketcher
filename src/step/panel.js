// What the app keeps of an imported model, in two of the panels that hang from the menu bar (ui/drops.js). In Layout: what shows of it, and
// whether boxes have to fit. In Imported (#stepBox): the floor and the sides, the files, the parts that were removed or made transparent,
// and where each view slices the model.
import { S } from '../state.js';
import { $ } from '../dom.js';
import { fmt, fmtZ, noLen, parseLen, parseZ } from '../units.js';
import { after, snapshot } from '../history.js';
import { esc, toast } from '../ui/feedback.js';
import { setFloorAt, startFloorPick } from './floor.js';
import { misfits } from './fit.js';
import { clearOf, cutHeight, geometryComing, geoOf, levelCut, missingGeometry, removedOf, sectionLines } from './store.js';
import { takeBack } from './parts.js';
import { shortNames } from './fileNames.js';
import { lbsOf } from '../load/model.js';
import { bindLbs, lbsInput, putLbs, TAKEN } from '../load/panel.js';
import { importStep } from './importer.js';
import { pairName, theSide } from '../sides.js';
import { openSidePicker } from '../ui/sidePicker.js';
import { closeDrop } from '../ui/drops.js';
import { popupUnder } from '../ui/popup.js';

const NO_SHAPES = 'The imported model has no shapes here. Plan text is copied without them, and a damaged file can lose them. Open the .fplan file or an older version of it, or import the STEP file again.';
const open = new Set();   // what is unfolded: a list ('removed', 'clear', 'slices') or a file (its id)
const edit = fn => { snapshot(); fn(S.underlay); after(); };
const plural = n => `${n.toLocaleString()} ${n === 1 ? 'part' : 'parts'}`;

export function renderStepPanel() {
  const id = document.activeElement?.id, u = S.underlay;
  const coming = geometryComing(), says = $('#noShapes');
  says.textContent = !missingGeometry() ? '' : coming ? 'Reading the imported model…' : NO_SHAPES; says.classList.toggle('bad', !coming);
  layoutPart(u); importedPart(u);
  if (id && document.activeElement?.id !== id && /^u[A-Z]/.test(id)) $(`#${id}`)?.focus({ preventScroll: true });   // a tick box that was ticked with the keyboard
}
// ---- in Layout ----
function layoutPart(u) {
  const box = $('#layoutModel'), bad = u ? misfits().length : 0; if (!u) { box.innerHTML = ''; return; }
  const tick = (id, on, text) => `<div class="row"><label class="cb"><input type="checkbox" id="${id}"${on ? ' checked' : ''}> ${text}</label></div>`;
  box.innerHTML = `<h3>Imported model</h3>
    ${tick('uShow', !u.hidden, 'Show the model')}${tick('uPic', !u.noPic, 'Show its outside behind the lines')}${tick('uFit', !u.noFit, 'Check that boxes fit')}
    ${bad ? `<p class="muted bad" id="uBad">${bad === 1 ? '1 box goes' : bad + ' boxes go'} into the model, shown in red.</p>` : ''}`;
  $('#uShow').onchange = e => edit(x => { x.hidden = !e.target.checked; });
  $('#uPic').onchange = e => edit(x => { if (e.target.checked) delete x.noPic; else x.noPic = true; });
  $('#uFit').onchange = e => edit(x => { if (e.target.checked) delete x.noFit; else x.noFit = true; });
}
// ---- Imported ----
function importedPart(u) {
  const body = $('#importedBody');
  if (!u) {
    body.innerHTML = `<p class="muted">Nothing is imported yet. A STEP file (.stp or .step), like a vehicle from its maker, shows in every view, and you draw inside and around it.</p>
      <div class="btnrow"><button class="primary" id="uImport">Import a STEP file…</button></div>`;
    $('#uImport').onclick = () => importStep(); return;
  }
  for (const d of body.querySelectorAll('[data-list]')) if (d.open) open.add(d.dataset.list); else open.delete(d.dataset.list);
  const L = sectionLines(), lowest = L ? L.bb[2] : null, names = shortNames(u.sources.map(s => s.name)), many = u.sources.length > 1;
  const count = R => R.reduce((n, r) => n + r.i.length, 0), goneOf = (s, j) => { const g = geoOf(s.geo); return removedOf(s).reduce((n, r) => n + r.i.filter(i => g && g.inst[i] && g.inst[i].g === j).length, 0); };
  // One line for a file. One with several groups of parts has a triangle, and each group can be hidden on its own.
  const files = u.sources.map((s, i) => { const G = s.groups.map((g, j) => ({ g, j, n: g.n - goneOf(s, j) })).filter(q => q.n > 0); return { s, i, G, left: s.parts - count(removedOf(s)), shown: G.filter(q => !q.g.hidden).length }; }), tris = files.some(f => f.G.length > 1);
  const file = ({ s, i, G, left, shown }) => { const out = G.length > 1 && open.has(s.id); return `<div class="file" title="${esc(s.name)}">${tris ? (G.length > 1 ? `<button class="tri" data-out="${esc(s.id)}" aria-expanded="${out}" title="What is in it">${out ? '▼' : '▶'}</button>` : '<span class="tri"></span>') : ''}<label class="cb"><input type="checkbox" data-f="${i}"${shown && shown === G.length ? ' checked' : ''}${left > 0 ? '' : ' disabled'}><span>${esc(names[i])}</span></label><span>${left > 0 ? plural(left) : 'all removed'}</span><button class="more" data-more="${i}" aria-haspopup="menu" title="Replace or remove this file" aria-label="Replace or remove this file">⋯</button></div>
      ${out ? G.map(({ g, j, n }) => `<div class="row sub"><label class="cb"><input type="checkbox" data-g="${i}:${j}"${g.hidden ? '' : ' checked'}> ${esc(g.name)} <span class="muted">(${esc(n.toLocaleString())})</span></label></div>`).join('') : ''}`; };
  // The parts that were removed (key 'removed') or made transparent ('clear'), of all files, each with a button that takes that back.
  const list = (key, of, title, one, all) => { const R = u.sources.flatMap((s, i) => of(s).map((r, k) => ({ r, i, k })).reverse()); return !R.length ? '' : `<details class="stGone" data-list="${key}"${open.has(key) ? ' open' : ''}><summary>${title}: ${count(R.map(q => q.r)).toLocaleString()}</summary>
      ${R.map(({ r, i, k }) => { const n = esc(String(r.n)); return `<div class="row"><span class="stName" title="${n}${many ? `, in ${esc(names[i])}` : ''}">${n}${r.i.length > 1 ? ` <span class="muted">(${esc(r.i.length)})</span>` : ''}</span>${key === 'removed' ? lbsInput(`uOut${i}_${k}`, lbsOf(r), 'lb', 'What it weighs, when you know. The vehicle gets that much lighter') : ''}<button class="plain" data-back="${i}:${key}:${k}">${one}</button></div>`; }).join('')}
      ${R.length > 1 ? `<div class="btnrow"><button class="plain" data-back="all:${key}">${all}</button></div>` : ''}</details>`; };
  // A number, with what it is measured from under its name.
  const num = (id, name, from, value, more = '') => `<div class="row"><label for="${id}">${name}<small>${from}</small></label><input id="${id}" type="text" value="${esc(value)}"${more}></div>`;
  const level = (id, name, z, own) => num(id, name, /^−/.test(fmtZ(z)) ? 'below the floor, with a minus' : 'above the floor', fmtZ(z), own ? ` title="Just under the ${own} unless you type a height. Leave it empty to go back to that"` : '');
  body.innerHTML = `<div id="stepBox">${L ? '' : `<p class="muted bad">${NO_SHAPES}</p>`}
    ${L ? num('uFloor', 'Floor height', 'above the model\'s lowest point', fmtZ(-lowest)) : ''}
    <div class="btnrow">${L ? '<button class="plain" id="uPick">Set the floor…</button>' : ''}<button class="plain" id="uSides">Which side is which?</button></div>
    <h3>Files</h3>${files.map(file).join('')}
    <div class="btnrow"><button class="plain" id="uImport">Import another file…</button></div>
    ${list('removed', removedOf, 'Removed parts', 'Bring back', 'Bring all back')}
    ${list('clear', clearOf, 'Transparent parts', 'Make solid', 'Make all solid')}
    <details id="uSlices" class="stGone" data-list="slices"${open.has('slices') ? ' open' : ''}><summary>Where each view slices the model</summary>
    <p class="muted">So that you can see inside, every view except 3D shows the model sliced open.</p>
    ${level('uCut', 'Plan view', cutHeight())}
    ${num('uExtra', 'More plan slices', 'in lighter lines', (u.extra || []).map(fmt).join(', '), ' placeholder="e.g. 1\', 6\'"')}
    ${L ? `${num('uFy', `${pairName('front')} views`, `in from ${theSide('back')}`, fmt(L.fy - L.bb[1]))}
    ${num('uLx', `${pairName('left')} views`, `in from ${theSide('left')}`, fmt(L.lx - L.bb[0]))}
    ${level('uTz', 'Top view', levelCut('top'), 'roof')}
    ${level('uBz', 'Bottom view', levelCut('bottom'), 'floor')}
    <p class="muted">When a box is selected, the slice goes through that box instead, except in the plan.</p>` : ''}</details></div>`;
  const box = $('#stepBox'), all = (s, f) => box.querySelectorAll(s).forEach(f);

  $('#uSides').onclick = () => { closeDrop(); openSidePicker(); };
  $('#uImport').onclick = () => importStep();
  const len = (id, apply, ok = v => v >= 0) => {
    const el = $(id); if (!el) return;
    const go = () => { const v = parseLen(el.value); if (Number.isFinite(v) && ok(v)) edit(x => apply(x, v)); else { toast(noLen(el.value, 'Could not read that. Try 4\' or 48"')); renderStepPanel(); } };
    el.addEventListener('change', go); el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); });
  };
  len('#uCut', (x, v) => { x.cut = v; });
  len('#uFy', (x, v) => { x.fy = L.bb[1] + v; });
  len('#uLx', (x, v) => { x.lx = L.bb[0] + v; });
  if (L) {
    for (const [id, k] of [['#uTz', 'tz'], ['#uBz', 'bz']]) {   // below the floor counts too; empty: where the app puts it
      const el = $(id); el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); });
      el.addEventListener('change', () => { const v = el.value.trim() ? parseZ(el.value) : null; if (v === null || Number.isFinite(v)) edit(x => { if (v === null) delete x[k]; else x[k] = v; }); else { toast(noLen(el.value, 'Could not read that. Try 7\' or -14"')); renderStepPanel(); } });
    }
    $('#uPick').onclick = () => { closeDrop(); startFloorPick(); };
    const el = $('#uFloor');
    el.addEventListener('change', () => { const v = parseZ(el.value); if (!Number.isFinite(v)) toast(noLen(el.value, 'Could not read that. Try 1\'2 or 14"')); else if (fmtZ(v) === fmtZ(-lowest)) toast('The floor is already there'); else setFloorAt(lowest + v); renderStepPanel(); });
    el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); });
  }
  $('#uExtra').addEventListener('change', e => {
    const parts = e.target.value.split(/[,;]+/).map(t => t.trim()).filter(Boolean), vals = parts.map(parseLen);
    if (vals.some(v => !(v >= 0))) { toast('Could not read that. Separate heights with commas, like 1\', 6\''); renderStepPanel(); return; }
    edit(x => { x.extra = vals.slice(0, 8); });
  });
  all('[data-f]', cb => { const f = files[+cb.dataset.f]; cb.indeterminate = f.shown > 0 && f.shown < f.G.length;   // half ticked: the next click shows all of it
     cb.onchange = () => edit(x => { for (const g of x.sources[f.i].groups) g.hidden = !cb.checked; }); });
  all('[data-g]', cb => { cb.onchange = () => { const [i, j] = cb.dataset.g.split(':').map(Number); edit(x => { x.sources[i].groups[j].hidden = !cb.checked; }); }; });
  all('[data-out]', b => { b.onclick = () => { const id = b.dataset.out; if (!open.delete(id)) open.add(id); renderStepPanel(); }; });
  all('[data-more]', b => { const i = +b.dataset.more; b.onclick = () => popupUnder(b, [{ id: 'replace', text: 'Replace…', run: () => importStep(S.underlay.sources[i].id) }, { id: 'remove', text: 'Remove', danger: true, run: () => removeFile(i) }]); });
  u.sources.forEach((s, i) => removedOf(s).forEach((r, k) => { const now = () => { const x = S.underlay && S.underlay.sources[i]; return (x && removedOf(x)[k]) || {}; }; bindLbs($(`#uOut${i}_${k}`), () => lbsOf(now()), v => putLbs(now(), v), TAKEN); }));
  all('[data-back]', b => { b.onclick = () => { const [i, key, k] = b.dataset.back.split(':'); if (i === 'all') takeBack(key); else takeBack(key, +i, +k); }; });
}
function removeFile(i) {
  snapshot(); S.underlay.sources.splice(i, 1); if (!S.underlay.sources.length) delete S.underlay; after();
  toast('Model removed. Press Undo to bring it back.');
}
