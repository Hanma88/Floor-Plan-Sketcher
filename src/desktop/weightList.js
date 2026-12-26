// The weight list (File > Weight list…, or the button in "Total weight"): what everything weighs that goes into the
// vehicle, how much of that each axle and each side carries, and what it is together with the vehicle. The weights can be typed right
// in it. On screen and as a PDF or on paper. Items with the same name and the same weight are one line.
import { S } from '../state.js';
import { $ } from '../dom.js';
import { fmt, fmtZ } from '../units.js';
import { boxColor, boxName } from '../render/boxLook.js';
import { closeModal, esc, openModal, toast } from '../ui/feedback.js';
import { changeSetting } from '../elec/panel.js';
import { startAxles } from '../load/axles.js';
import { lbsText } from '../load/balance.js';
import { devLbs, isLoad, lbsOf, setLoad, standing, weights } from '../load/model.js';
import { addWeight, bindLbs, lbsInput, putLbs, showThing, TAKEN } from '../load/panel.js';
import { openVehicle } from '../load/vehicle.js';
import { bindPages, pagesHtml, tablePages } from './tables.js';

const PARTS = ['front', 'rear', 'left', 'right'], num = v => (v === null || v === undefined ? '–' : lbsText(v).slice(0, -3));
const keyOf = t => (t.kind === 'out' ? `out ${t.src} ${t.k}` : `${t.kind} ${t.o ? t.o.id : ''}`);
const nameOf = t => (t.kind === 'out' ? `Taken out: ${t.name}` : t.kind === 'box' && !boxName(t.o) && !t.o.name ? `${t.name}, ${[t.o.w, t.o.d, t.o.z1 - t.o.z0].map(fmt).join(' × ')}` : t.name);
// The lines of the list. groups: which things are on the same line (their keys), to keep that as it is while weights are being typed.
export function weightRows(r = weights(), groups = null) {
  const at = new Map(r.all.map(t => [keyOf(t), t])), rank = t => (t.must && t.lbs === null ? 0 : t.kind === 'out' ? 3 : t.lbs === null ? 2 : 1);
  const G = groups || [...Map.groupBy(r.all, t => JSON.stringify([t.kind, nameOf(t), t.lbs, t.kind === 'box' && boxColor(t.o)])).values()].map(q => q.map(keyOf));
  const rows = G.map(g => {
    const L = g.map(k => at.get(k)).filter(Boolean); if (!L.length) return null; const t = L[0], known = L.filter(q => q.lbs !== null), lbs = known.length ? known.reduce((n, q) => n + q.lbs, 0) : null;
    const s = r.X && known.length ? known.map(q => standing(r.X, q.lbs, q.p)).reduce((a, b) => Object.fromEntries(PARTS.map(k => [k, a[k] + b[k]]))) : {};
    return { keys: g, things: L, t, kind: t.kind, name: nameOf(t), color: t.kind === 'box' ? boxColor(t.o) : null, n: L.length, one: t.lbs, about: t.about, lbs, ...s };
  }).filter(Boolean);
  return groups ? rows : rows.sort((a, b) => rank(a.t) - rank(b.t) || Math.abs(b.lbs ?? 0) - Math.abs(a.lbs ?? 0) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
// What it adds up to: { name, lbs, front, rear, left, right (when those are known), strong }.
export function weightSums(r, rows) {
  const V = S.load || {}, added = r.X ? rows.filter(q => q.lbs !== null).reduce((a, q) => { for (const k of PARTS) a[k] += q[k]; return a; }, { front: 0, rear: 0, left: 0, right: 0 }) : {}, out = [{ name: 'What goes in', lbs: r.added, ...added }];
  if (r.empty !== null) out.push({ name: 'The vehicle, empty', lbs: r.empty, ...(r.stands ? { front: V.front, rear: V.rear } : {}), ...(r.X ? { left: r.empty / 2, right: r.empty / 2 } : {}) }, { name: 'Altogether', lbs: r.total, ...r.stands, ...r.sides, strong: true });
  const may = { lbs: V.gross ?? null, front: V.maxFront ?? null, rear: V.maxRear ?? null }; if (!Object.values(may).some(v => v !== null)) return out;
  out.push({ name: 'It may weigh', ...may }); if (r.total === null) return out;
  const is = { lbs: r.total, front: r.stands?.front, rear: r.stands?.rear }, left = Object.fromEntries(Object.keys(may).map(k => [k, may[k] === null || is[k] === undefined ? null : may[k] - is[k]])); if (Object.values(left).some(v => v !== null)) out.push({ name: 'Can still go in', ...left, strong: true });
  return out;
}
const CARE = 'These numbers are for planning. Weigh the vehicle on a truck scale before a trip, each axle on its own, with people, water and everything else in it.';
const about = (r, rows) => [
  r.missing.length ? `${r.missing.length === 1 ? 'One thing has' : `${r.missing.length} things have`} no weight yet, so the real total is higher.` : '',
  r.states ? `Water tanks: ${r.states[r.state].toLowerCase()}.` : '', r.up !== null ? `The middle of what goes in is ${fmtZ(r.up)} above the floor.` : '',
  rows.some(q => q.about && q.t.lbs) ? 'Weights with “about” are worked out from sizes and lengths.' : '',
].filter(Boolean).join(' ');
const eachText = q => (q.one === null ? '?' : `${q.about ? 'about ' : ''}${num(q.one)}`);
const cols = r => [{ k: 'name', name: 'Item' }, { k: 'n', name: 'Qty', w: 30 }, { k: 'each', name: 'Each', sub: 'lb', w: 76 }, { k: 'lbs', name: 'Together', sub: 'lb', w: 66 }, ...(r.X ? [['front', 'Front axle'], ['rear', 'Rear axle'], ['left', 'Left side'], ['right', 'Right side']].map(([k, name]) => ({ k, name, sub: 'lb', w: 66 })) : [])];
export function weightPages(paper) {
  const r = weights(), rows = weightRows(r), C = cols(r), text = q => Object.fromEntries(C.map(({ k }) => [k, k === 'name' ? q.name : k === 'n' ? String(q.n ?? '') : k === 'each' ? (q.t ? eachText(q) : '') : num(q[k])]));
  return tablePages({ paper, kind: 'Weight list', cols: C, rows: [...rows.map(q => ({ ...text(q), color: q.color })), ...weightSums(r, rows).map((q, i) => ({ ...text(q), ...Object.fromEntries(C.slice(3).filter(c => q[c.k] === null || q[c.k] === undefined).map(c => [c.k, ''])), strong: true, over: !i }))], foot: [...r.look.map(l => `${l.t}.`), about(r, rows), CARE].filter(Boolean) });
}

// ---- the window ----
export function openWeightList() {
  let r = weights(), rows = weightRows(r); if (!rows.length && !r.X && !S.load) { toast('Draw a box first. The list shows what everything weighs'); return; }
  const groups = rows.map(q => q.keys);   // the lines stay where they are while weights are typed, so that Tab goes on to the next one
  const typed = q => ['box', 'open', 'wall', 'dev', 'out'].includes(q.kind), C = cols(r).slice(3);
  openModal(`<h2>Weight list</h2><div id="ilTable">${rows.length ? '' : '<p class="muted">Nothing is in it yet. Draw a box, or add a weight for people and gear.</p>'}<table class="items loads"><thead><tr><th></th><th>Item</th><th>Qty</th><th>Each</th>${C.map(c => `<th>${c.name}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((q, i) => `<tr data-i="${i}"${q.t.item ? ' title="Show it in the drawing"' : ' class="still"'}><td><span class="chip"${q.color ? ` style="background:${esc(q.color)}"` : ''}></span></td><td>${esc(q.name)}</td><td>${q.n}</td><td>${typed(q) ? lbsInput(`wl${i}`, null, '') : ''}</td>${C.map(() => '<td></td>').join('')}</tr>`).join('')}</tbody><tfoot></tfoot></table></div><div id="wlLook"></div>
    <div class="row ilPaper" id="wlTanks"></div><p class="muted" id="ilNote"></p><p class="muted">${CARE}</p>
    <div class="btnrow"><button class="plain" id="wlAdd">Add a weight</button><button class="plain" id="wlCar">Vehicle’s numbers…</button><button class="plain" id="wlAxles">Set the axles…</button></div>${pagesHtml()}`);
  const now = i => rows.find(q => q.keys === groups[i]), typedLbs = q => (q.kind === 'dev' ? devLbs(q.t.o) : lbsOf(q.t.o));
  const fill = () => {
    r = weights(); rows = weightRows(r, groups);
    document.querySelectorAll('#ilTable tbody tr').forEach((tr, i) => {
      const q = now(i); if (!q) return; const inp = $(`#wl${i}`);
      if (inp) { const v = typedLbs(q); inp.value = v === null ? '' : lbsText(v).slice(0, -3); inp.placeholder = q.t.must ? 'missing' : '–'; } else tr.children[3].textContent = eachText(q);
      C.forEach((c, k) => { tr.children[4 + k].textContent = num(q[c.k]); });
    });
    $('#ilTable tfoot').innerHTML = weightSums(r, rows).map(q => `<tr${q.strong ? ' class="strong"' : ''}><td></td><td colspan="3">${q.name}</td>${C.map(c => `<td${q.name === 'Can still go in' && q[c.k] < -0.5 ? ' class="bad"' : ''}>${q[c.k] === null || q[c.k] === undefined ? '' : num(q[c.k])}</td>`).join('')}</tr>`).join('');
    $('#wlLook').innerHTML = r.look.map(l => `<p class="muted${l.bad ? ' bad' : ''}">${esc(l.t)}.</p>`).join('');
    $('#wlTanks').innerHTML = r.states ? `<label for="wlTank">Water tanks</label><select id="wlTank">${Object.entries(r.states).map(([k, t]) => `<option value="${k}"${k === r.state ? ' selected' : ''}>${t}</option>`).join('')}</select>` : '';
    if (r.states) $('#wlTank').onchange = e => { changeSetting(setLoad, { tanks: e.target.value }); openWeightList(); };
    $('#ilNote').textContent = `Weights are in pounds. ${about(r, rows)}${rows.length ? ' Click a line to find it in the drawing.' : ''}`;
  };
  rows.forEach((q, i) => {   // a weight counts for everything on that line
    bindLbs($(`#wl${i}`), () => typedLbs(now(i)), v => now(i).things.forEach(({ o }) => putLbs(o, v)), q.kind === 'out' ? TAKEN : q.kind === 'dev' && isLoad(q.t.o) ? true : undefined); $(`#wl${i}`)?.addEventListener('change', fill);
  });
  document.querySelectorAll('#ilTable tbody tr').forEach((tr, i) => { tr.onclick = e => { if (e.target.closest('input')) return; const q = now(i); if (q && q.t.item) { closeModal(); showThing(q.t); } }; });   // what was taken out, and wires and pipes together, have no place to show
  $('#wlAdd').onclick = () => { closeModal(); addWeight(); }; $('#wlCar').onclick = () => openVehicle(openWeightList); $('#wlAxles').onclick = () => { closeModal(); startAxles(); };
  bindPages('weight list', weightPages); fill();
}
