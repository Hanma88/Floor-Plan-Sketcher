// Desktop app only: File > Import STEP…. Pick one or more .stp/.step files, choose parts in a tree
// (skip small parts, skip duplicates, each group as a fixed model outline, boxes or one box), then the
// STEP utility process meshes them while a progress dialog shows how far it is. The page stays responsive.
import { S, uid } from '../state.js';
import { $ } from '../dom.js';
import { FAR, fmt, LONGEST, parseLen } from '../units.js';
import { after, snapshot } from '../history.js';
import { fit } from '../viewport.js';
import { closeModal, esc, openModal, toast } from '../ui/feedback.js';
import { showError } from '../desktop/document.js';
import { addGeometry, clearOf, decodeGeo, encodeGeo, geometryReady, geoOf, removedOf, roomBeside } from './store.js';
import { normName } from '../../electron/step/names.js';
import { openSidePicker } from '../ui/sidePicker.js';

const D = () => window.desktop;
let busy = false, onProgress = null, listening = false;

const size3 = b => Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
function xfBox(M, b) {
  const o = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 8; k++) {
    const p = [k & 1 ? b[3] : b[0], k & 2 ? b[4] : b[1], k & 4 ? b[5] : b[2]];
    for (let r = 0; r < 3; r++) { const v = M[r] * p[0] + M[3 + r] * p[1] + M[6 + r] * p[2] + M[9 + r]; if (v < o[r]) o[r] = v; if (v > o[3 + r]) o[3 + r] = v; }
  }
  return o;
}
const uni = (a, b) => (!a ? b.slice() : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3]), Math.max(a[4], b[4]), Math.max(a[5], b[5])]);
const mb = n => n >= 1e9 ? (n / 1073741824).toFixed(1) + ' GB' : (n / 1048576).toFixed(n < 1e7 ? 1 : 0) + ' MB';
const plural = (n, w, ws = w + 's') => `${n.toLocaleString()} ${n === 1 ? w : ws}`;
const cleanErr = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// Boxes in model coordinates, for spotting the same part already in the plan or in another file.
class BoxIndex {
  constructor(tol) { this.tol = tol; this.cells = new Map(); this.left = 3e8; }   // left: only made-up files have so many parts in one place that it is ever used up
  key(b, dx = 0, dy = 0, dz = 0) { return [0, 1, 2].map((a, i) => Math.round((b[a] + b[a + 3]) / 2) + [dx, dy, dz][i]).join(','); }
  add(b, nn) { const k = this.key(b); const c = this.cells.get(k); if (c) c.push([b, nn]); else this.cells.set(k, [[b, nn]]); }
  has(b, nn) {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++)
      for (const [o, on] of this.cells.get(this.key(b, dx, dy, dz)) || []) { if (--this.left < 0) return false; if (on === nn && o.every((v, i) => Math.abs(v - b[i]) <= this.tol)) return true; }
    return false;
  }
}
function planIndex(tol, skipSource) {
  const ix = new BoxIndex(tol);
  if (S.underlay) for (const s of S.underlay.sources) {
    if (s.id === skipSource) continue;
    const g = geoOf(s.geo); if (!g) continue;
    for (const it of g.inst) ix.add(xfBox(it.M, g.parts[it.p].bb), normName(it.n));
  }
  return ix;
}

// ---- progress dialog ----
const PHASE = { read: 'Reading', prepare: 'Preparing parts', write: 'Writing part files', mesh: 'Building shapes' };
function showProgress(title, what) {
  openModal(`<h2>${esc(title)}</h2>
    <p id="stPhase">${esc(what)}</p>
    <div class="stBar"><div id="stFill"></div></div>
    <p class="muted" id="stNote">Large files take a few minutes. The app stays responsive while this runs.</p>
    <div class="btnrow"><button class="plain" id="stCancel">Cancel</button></div>`);
  $('#modal').classList.add('busy');
  $('#stCancel').onclick = () => { $('#stPhase').textContent = 'Canceling…'; D().stepCancel(); };
}
function progressText(p, name) {
  const pct = p.total ? Math.min(100, Math.floor(p.done / p.total * 100)) : 0;
  const count = p.phase === 'prepare' || p.phase === 'mesh';
  let t = p.phase === 'read' ? `Reading ${name}` : PHASE[p.phase] || 'Working';
  if (p.pass && p.phase === 'mesh') t = 'Trying again with less detail';
  return { t: count ? `${t}… ${p.done.toLocaleString()} of ${p.total.toLocaleString()}` : `${t}… ${pct}%`, pct };
}
function listen(name) {
  if (!listening) { D().onStepProgress(p => onProgress && onProgress(p)); listening = true; }
  onProgress = p => {
    const el = $('#stPhase'); if (!el || el.textContent === 'Canceling…') return;
    const { t, pct } = progressText(p, name()); el.textContent = t; $('#stFill').style.width = pct + '%';
  };
}

// ---- the parts dialog ----
function chooseParts(trees, replace) {
  const inPlan = planIndex(0.25, replace);
  const between = new BoxIndex(0.05);
  const F = trees.map(({ file, t }) => {
    const n = t.nodes.length, kids = t.nodes.map(() => []);
    t.nodes.forEach((nd, i) => { if (nd.p >= 0) kids[nd.p].push(i); });
    const cross = new Int8Array(n);   // 1: already in the plan, 2: in a file listed above
    t.nodes.forEach((nd, i) => {
      if (!nd.h || nd.dup >= 0) return;
      const nn = normName(nd.n);
      if (inPlan.has(nd.b, nn)) cross[i] = 1; else if (between.has(nd.b, nn)) cross[i] = 2;
    });
    t.nodes.forEach(nd => { if (nd.h && nd.dup < 0) between.add(nd.b, normName(nd.n)); });
    return { file, t, kids, cross, off: new Uint8Array(n), open: new Set(), mode: t.groups.map(() => 'model'), fileOff: false };
  });
  const prev = (replace && S.underlay && S.underlay.sources.find(s => s.id === replace)) || null;
  const o = prev && prev.opts ? prev.opts : { min: 12, defeature: 0.5, deflection: 0.1 };
  const one = F.length === 1, f0 = F[0].t;
  const info = one ? `${esc(f0.name)} · ${mb(f0.size)}${f0.system ? ' · ' + esc(f0.system) : ''} · ${esc(f0.units.join(', ') || 'mm')} · ${plural(f0.products, 'product')}`
    : `${F.length} files · ${mb(F.reduce((s, f) => s + f.t.size, 0))}`;
  openModal(`<h2>Import STEP${replace ? ' (replace)' : ''}</h2>
    <p class="muted">${info}</p>${F.filter(f => f.t.cut).map(f => `<p class="bad">${one ? 'This file' : esc(f.t.name)} stops before its end, so parts of it may be missing. It may not have been copied or downloaded completely.</p>`).join('')}
    <div class="stepGrid">
      <div class="stepTree" id="stTree"></div>
      <div class="stepOpts">
        <div class="row"><label>Skip parts smaller than</label><input id="stMin" type="text" value="${esc(fmt(o.min))}"></div>
        <div class="row"><label>Leave out holes and faces smaller than</label><input id="stDef" type="text" value="${esc(fmt(o.defeature))}"></div>
        <div class="row"><label>Surface accuracy</label><select id="stAcc">${[[0.05, 'Fine (0.05")'], [0.1, 'Normal (0.1")'], [0.25, 'Coarse (¼")']].map(([v, l]) => `<option value="${v}"${v === o.deflection ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
        <p class="muted">Each group comes in as a <b>Model</b> (a fixed outline to draw around, shown sliced open in every view but 3D), as <b>Boxes</b> (one editable box per part) or as <b>One box</b>.</p>
        <p id="stSum" class="stSum"></p>
      </div>
    </div>
    <div class="btnrow"><button class="primary" id="stGo">Import</button><button class="plain" id="mClose">Cancel</button></div>`);

  let min = o.min;
  const recount = f => {
    const nd = f.t.nodes, n = nd.length, eff = new Uint8Array(n), elig = new Int32Array(n), inc = new Int32Array(n);
    for (let i = 0; i < n; i++) eff[i] = f.fileOff || f.off[i] || (nd[i].p >= 0 && eff[nd[i].p]) ? 1 : 0;
    for (let i = n - 1; i >= 0; i--) {
      const x = nd[i];
      if (x.h && x.f && x.dup < 0 && !f.cross[i] && size3(x.b) >= min) { elig[i]++; if (!eff[i]) inc[i]++; }
      if (x.p >= 0) { elig[x.p] += elig[i]; inc[x.p] += inc[i]; }
    }
    Object.assign(f, { eff, elig, inc });
  };
  const picked = f => f.t.nodes.map((x, i) => i).filter(i => f.t.nodes[i].h && f.t.nodes[i].f && !f.eff[i] && f.t.nodes[i].dup < 0 && !f.cross[i] && size3(f.t.nodes[i].b) >= min);
  const row = (f, fi, i, depth) => {
    const x = f.t.nodes[i], k = f.kids[i], g = f.t.groups.findIndex(gr => gr.root === i);
    const tog = k.length ? `<span class="stTog" data-t="${fi}:${i}">${f.open.has(i) ? '▾' : '▸'}</span>` : '<span class="stTog"></span>';
    const label = g >= 0 ? f.t.groups[g].name : x.n;
    let note;
    if (!k.length && x.h) note = !x.f ? 'lines only' : x.dup >= 0 ? 'duplicate' : f.cross[i] === 1 ? 'already in the plan' : f.cross[i] === 2 ? 'in a file above' : size3(x.b) < min ? `${fmt(size3(x.b))}, too small` : fmt(size3(x.b));
    else note = f.elig[i] ? `${f.inc[i].toLocaleString()} of ${f.elig[i].toLocaleString()}` : 'all small or duplicates';
    const dim = (!k.length && x.h && (!x.f || x.dup >= 0 || f.cross[i] || size3(x.b) < min)) || (k.length && !f.elig[i]);
    const sel = g >= 0 ? `<select data-m="${fi}:${g}">${[['model', 'Model'], ['boxes', 'Boxes'], ['one', 'One box']].map(([v, l]) => `<option value="${v}"${f.mode[g] === v ? ' selected' : ''}>${l}</option>`).join('')}</select>` : '';
    let h = `<div class="stRow${dim ? ' dim' : ''}" style="padding-left:${depth * 16}px">${tog}<input type="checkbox" data-c="${fi}:${i}"${f.eff[i] ? '' : ' checked'}><span class="stName" title="${esc(x.n)}">${esc(label)}</span><span class="stNote">${esc(note)}</span>${sel}</div>`;
    if (f.open.has(i)) for (const c of k.slice(0, 2000)) h += row(f, fi, c, depth + 1);
    return h;
  };
  const render = () => {
    const tree = $('#stTree'), top = tree.scrollTop;
    let h = '';
    F.forEach((f, fi) => {
      const inc = f.t.groups.reduce((s, g) => s + f.inc[g.root], 0), elig = f.t.groups.reduce((s, g) => s + f.elig[g.root], 0);
      if (!one) h += `<div class="stRow stFile"><span class="stTog"></span><input type="checkbox" data-f="${fi}"${f.fileOff ? '' : ' checked'}><span class="stName">${esc(f.t.name)}</span><span class="stNote">${inc.toLocaleString()} of ${elig.toLocaleString()}</span></div>`;
      for (const g of f.t.groups) h += row(f, fi, g.root, one ? 0 : 1);
    });
    tree.innerHTML = h; tree.scrollTop = top;
    tree.querySelectorAll('input[data-c]').forEach(cb => { const [fi, i] = cb.dataset.c.split(':').map(Number), f = F[fi]; cb.indeterminate = !f.eff[i] && f.inc[i] < f.elig[i]; });
    // summary
    let parts = 0, small = 0, dups = 0, lines = 0; const pds = new Set();
    for (const f of F) {
      f.t.nodes.forEach((x, i) => {
        if (!x.h) return;
        if (!x.f) lines++;
        else if (x.dup >= 0 || f.cross[i]) dups++;
        else if (size3(x.b) < min) small++;
        else if (!f.eff[i]) { parts++; pds.add(f.t.key + ':' + x.pd); }
      });
    }
    const secs = F.reduce((s, f) => s + f.t.size / 150e6, 0) + pds.size * 0.45 / 3;
    $('#stSum').innerHTML = parts ? `<b>${plural(parts, 'part')}</b> to import (${plural(pds.size, 'different shape')}).<br>${plural(small, 'part')} smaller than ${esc(fmt(min))} and ${plural(dups, 'duplicate')} left out${lines ? `, and ${plural(lines, 'part')} drawn only as lines (sealant, welds, wire routes)` : ''}.<br>This takes ${secs < 60 ? 'under a minute' : `about ${Math.ceil(secs / 60)} minutes`}.`
      : 'Nothing to import: tick some parts, or lower the size limit.';
    $('#stGo').disabled = !parts;
  };
  const refresh = () => { F.forEach(recount); render(); };
  refresh();

  const tree = $('#stTree');
  tree.addEventListener('click', e => {
    const t = e.target.closest('[data-t]'); if (!t) return;
    const [fi, i] = t.dataset.t.split(':').map(Number), f = F[fi];
    if (f.open.has(i)) f.open.delete(i); else f.open.add(i);
    render();
  });
  tree.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.f) { F[+el.dataset.f].fileOff = !el.checked; refresh(); return; }
    if (el.dataset.m) { const [fi, g] = el.dataset.m.split(':').map(Number); F[fi].mode[g] = el.value; return; }
    if (!el.dataset.c) return;
    const [fi, i] = el.dataset.c.split(':').map(Number), f = F[fi], nd = f.t.nodes;
    if (!el.checked) f.off[i] = 1;
    else {
      // Tick this item and everything in it; an unticked parent is ticked, with its other items left out.
      const st = [i]; while (st.length) { const j = st.pop(); f.off[j] = 0; st.push(...f.kids[j]); }
      f.fileOff = false;
      for (let c = i, p = nd[i].p; p >= 0; c = p, p = nd[p].p) if (f.off[p]) { f.off[p] = 0; for (const s of f.kids[p]) if (s !== c) f.off[s] = 1; }
    }
    refresh();
  });
  const minEl = $('#stMin');
  const setMin = () => { const v = parseLen(minEl.value); if (v >= 0) { min = v; minEl.value = fmt(v); refresh(); } else { minEl.value = fmt(min); toast('Could not read that. Try 12" or 1\''); } };
  minEl.addEventListener('change', setMin);
  minEl.addEventListener('keydown', e => { if (e.key === 'Enter') { setMin(); minEl.blur(); } });

  return new Promise(resolve => {
    $('#mClose').onclick = () => { closeModal(); resolve(null); };
    $('#stGo').onclick = () => {
      const dv = parseLen($('#stDef').value);
      const opts = { min, defeature: dv >= 0 ? Math.min(dv, 12) : 0.5, deflection: parseFloat($('#stAcc').value) || 0.1 };
      resolve({ opts, files: F.map(f => ({ file: f.file, t: f.t, nodes: picked(f), mode: f.mode })).filter(x => x.nodes.length) });
    };
  });
}

// ---- adding the result to the plan ----
function planBox(b, u, name) {
  const r = v => Math.round(v * 1000) / 1000;
  return { id: uid(), x: r(b[0] + u.dx), y: r(u.dy - b[4]), w: r(Math.max(b[3] - b[0], 0.01)), d: r(Math.max(b[4] - b[1], 0.01)), z0: r(b[2] + u.dz), z1: r(Math.max(b[5], b[2] + 0.01) + u.dz), name };
}
// The assemblies above the parts of a file, up to the group they are in: node -> its number in `list`.
function assemblies(t) {
  const list = [], at = new Map();
  const add = i => { if (at.has(i)) return at.get(i); const nd = t.nodes[i], root = t.groups[nd.g].root, k = list.length; at.set(i, k); list.push({ n: nd.n, p: -1 }); if (i !== root && nd.p >= 0) list[k].p = add(nd.p); return k; };
  return { list, of: i => { const nd = t.nodes[i]; return add(nd.k || i === t.groups[nd.g].root || nd.p < 0 ? i : nd.p); } };
}
// Is a model in the same place as the one it replaces? Then it is the same van (or house), and keeps the floor and the rest.
function samePlace(a, b) {
  const v = q => [0, 1, 2].reduce((m, k) => m * Math.max(0, q[k + 3] - q[k] + 1), 1), both = [0, 1, 2, 3, 4, 5].map(k => (k < 3 ? Math.max(a[k], b[k]) : Math.min(a[k], b[k])));
  return [0, 1, 2].every(k => both[k] <= both[k + 3]) && v(both) >= Math.min(v(a), v(b)) / 2;
}
async function apply(results, opts, replace) {
  // Offsets: the first model in a plan starts at the plan's top-left, standing on the floor (height 0).
  let all = null;
  for (const { r } of results) for (const it of r.inst) all = uni(all, xfBox(it.M, r.parts[it.part].bb));
  if (!all) { toast('Nothing was imported'); return; }
  const old = replace && S.underlay && S.underlay.sources.find(s => s.id === replace), oldGeo = old && geoOf(old.geo), boxOf = i => { const it = oldGeo.inst[i]; return it && xfBox(it.M, oldGeo.parts[it.p].bb); };
  const keep = S.underlay && (S.underlay.sources.some(s => s.id !== replace) || (!!oldGeo && samePlace(oldGeo.inst.map((it, i) => boxOf(i)).reduce(uni, null), all)));
  // Parts that were taken out of the replaced model stay out, and those made transparent stay that way: the same name in the same place.
  const [gone, clear] = [removedOf, clearOf].map(of => (oldGeo ? of(old).map(r => ({ n: r.n, lbs: r.lbs, was: r.i.map(i => [boxOf(i), oldGeo.inst[i] && normName(oldGeo.inst[i].n)]).filter(w => w[0]) })) : []));
  const among = (L, b, nn) => L.findIndex(r => r.was.some(w => w[1] === nn && w[0].every((v, k) => Math.abs(v - b[k]) <= 0.25)));
  const listed = (L, m) => [...m].sort((a, b) => a[0] - b[0]).map(([w, i]) => ({ n: L[w].n, i, ...(L[w].lbs === undefined ? {} : { lbs: L[w].lbs }) }));
  const r3 = v => Math.round(v * 1000) / 1000;
  const u = keep ? JSON.parse(JSON.stringify(S.underlay)) : { v: 1, dx: r3(-all[0]), dy: r3(all[4]), dz: r3(-all[2]), cut: 48, extra: [], fy: null, lx: null, hidden: false, sources: [] };
  if (replace) u.sources = u.sources.filter(s => s.id !== replace);
  // A plan has room for 8,333 feet each way (units.js). A file with a wrong unit, or one part that got lost, can be larger than that.
  if ([0, 1, 2].some(a => all[a + 3] - all[a] > LONGEST) || [all[0] + u.dx, all[3] + u.dx, u.dy - all[1], u.dy - all[4], all[2] + u.dz, all[5] + u.dz].some(v => Math.abs(v) > FAR)) throw new Error('Its parts are more than 8,333 feet apart, or too far from the rest of the plan. The file may have a wrong unit, or a part in the wrong place that you can leave out.');
  const seen = planIndex(0.05, replace), boxes = [], added = [], room = roomBeside(u.sources);
  let dups = 0, asBox = 0, models = 0, stayOut = 0;
  for (const { file, t, r, mode } of results) {
    const asm = assemblies(t), out = new Map(), thin = new Map(), parts = [], map = new Map(), inst = [], perGroup = t.groups.map(() => 0), one = new Map();
    for (const it of r.inst) {
      const nd = t.nodes[it.node], part = r.parts[it.part], wb = xfBox(it.M, part.bb), nn = normName(nd.n);
      if (seen.has(wb, nn)) { dups++; continue; }
      seen.add(wb, nn);
      if (part.how === 'box') asBox++;
      const md = mode[nd.g] || 'model';
      if (md === 'boxes') { boxes.push(planBox(wb, u, nd.n)); continue; }
      if (md === 'one') { one.set(nd.g, uni(one.get(nd.g), wb)); continue; }
      let k = map.get(it.part);
      if (k === undefined) { k = parts.length; map.set(it.part, k); parts.push({ n: part.name, pos: part.pos, idx: part.idx, bb: part.bb, how: part.how }); }
      let w = among(gone, wb, nn), at = out; if (w >= 0) stayOut++; else { w = among(clear, wb, nn); at = thin; } if (w >= 0) at.set(w, [...(at.get(w) || []), inst.length]);
      inst.push({ p: k, M: Float64Array.from(it.M), g: nd.g, n: nd.n, a: asm.of(it.node) });
      perGroup[nd.g]++;
    }
    for (const [g, b] of one) boxes.push(planBox(b, u, t.groups[g].name));
    if (inst.length) {
      const enc = await encodeGeo({ parts, inst, asm: asm.list }), geo = await decodeGeo(enc, room), id = 'g' + uid();
      added.push([id, geo]);
      u.sources.push({ id: uid(), geo: id, name: file.name, size: file.size, date: file.date || 0, opts, parts: inst.length,
        groups: t.groups.map((g, j) => ({ name: g.name, n: perGroup[j], ...(old && old.groups.some(o => o.hidden && o.name === g.name) ? { hidden: true } : {}) })),
        ...(out.size ? { removed: listed(gone, out) } : {}), ...(thin.size ? { clear: listed(clear, thin) } : {}) });
      models += inst.length;
    }
  }
  for (const [id, geo] of added) addGeometry(id, geo);
  snapshot();
  if (u.sources.length) S.underlay = u; else delete S.underlay;
  S.boxes.push(...boxes);
  after(); fit();
  const bits = [];
  if (models) bits.push(`${plural(models, 'part')} as a model`);
  if (boxes.length) bits.push(plural(boxes.length, 'box', 'boxes'));
  let msg = bits.length ? `Imported ${bits.join(' and ')}` : 'Nothing new was imported';
  if (dups) msg += ` · ${plural(dups, 'duplicate')} skipped`;
  if (stayOut) msg += ` · ${plural(stayOut, 'removed part')} left out`;
  if (asBox) msg += ` · ${plural(asBox, 'part')} too detailed, shown as boxes`;
  toast(msg);
}

export async function importStep(replace) {
  if (busy) return;
  busy = true;
  let names = [], cur = 0, ask = false;
  try {
    const files = await D().stepOpenDialog();
    if (!files) return;
    names = files.map(f => f.name);
    listen(() => names[cur] || '');
    showProgress('Import STEP', `Reading ${names[0]}…`);
    const trees = [];
    for (cur = 0; cur < files.length; cur++) trees.push({ file: files[cur], t: await D().stepScan(files[cur].path) });
    await geometryReady();   // duplicates are found with the shapes of what the plan has already, and those may still be being read
    const choice = await chooseParts(trees, replace);   // the dialog stays open until Import or Cancel
    if (!choice) return;
    showProgress('Import STEP', 'Preparing parts…');
    const results = [];
    for (cur = 0; cur < choice.files.length; cur++) {
      const x = choice.files[cur];
      results.push({ ...x, r: await D().stepMesh({ key: x.t.key, nodes: x.nodes, defeature: choice.opts.defeature, deflection: choice.opts.deflection }) });
    }
    $('#stPhase').textContent = 'Adding to the plan…';
    // The first model in a plan: ask which side is the front (the names stay as they are if that is skipped).
    const first = !S.underlay && !S.sides && !S.boxes.some(b => b.name);
    await apply(results, choice.opts, replace);
    closeModal();
    ask = first && (!!S.underlay || S.boxes.some(b => b.name));
  } catch (e) {
    const m = cleanErr(e);
    closeModal();
    if (/cancelled/.test(m)) toast('Import canceled'); else showError('Could not import the STEP file', m);
  } finally {
    busy = false; onProgress = null;
    $('#modal').classList.remove('busy');
    D().stepFinish();
  }
  if (ask) openSidePicker(true);
}
