// File > Older versions…, the copies kept each time a plan is saved (electron/versions.js).
import { $ } from '../dom.js';
import { closeModal, esc, openModal } from '../ui/feedback.js';
import { runFileCommand } from './document.js';

function whenText(t, sec) {
  const now = Date.now(), d = new Date(t), time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}) }), mid = x => new Date(x).setHours(0, 0, 0, 0), ago = Math.round((mid(now) - mid(t)) / 864e5);
  const date = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
  return `${ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : date}, ${time}`;
}
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export async function openVersions() {
  const plans = await window.desktop.listVersions();
  const about = '<p class="muted">Each time you save, the plan as it was before is kept here: the last 5, plus the last one from each of 7 earlier days.';
  if (!plans.length) { openModal(`<h2>Older versions</h2>${about}</p><p>There are none yet. The first one is kept when you save changes to a plan you already saved.</p><div class="btnrow"><button class="primary" id="mClose">OK</button></div>`); $('#mClose').onclick = closeModal; return; }
  openModal(`<h2>Older versions</h2>${about} Opening one changes nothing until you save. Then it replaces the plan, and the plan it replaces is kept here.</p>
    <div class="row verPlan"><label for="vPlan">Plan</label><select id="vPlan">${plans.map((p, i) => `<option value="${i}" title="${esc(p.path)}">${esc(p.name)}${p.current ? ' (open now)' : ` in ${esc(p.folder)}`}</option>`).join('')}</select></div>
    <div id="vList"></div><div class="btnrow"><button class="plain" id="mClose">Close</button></div>`);
  $('#mClose').onclick = closeModal;
  const show = () => {
    const p = plans[$('#vPlan').value], when = p.versions.map(v => whenText(v.time)), sec = new Set(when).size < when.length;   // two within a minute
    $('#vList').innerHTML = p.versions.map((v, i) => `<div class="verRow"><b>${esc(sec ? whenText(v.time, true) : when[i])}</b><span class="muted">${v.boxes === undefined ? '' : `${count(v.boxes, 'box', 'boxes')}, ${count(v.walls, 'wall', 'walls')}`}</span><button class="plain" data-i="${i}">Open</button></div>`).join('');
    document.querySelectorAll('#vList button').forEach(b => { b.onclick = () => runFileCommand('openVersion', { key: p.key, id: p.versions[b.dataset.i].id }); });
  };
  $('#vPlan').onchange = show; show();
}
