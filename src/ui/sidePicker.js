// "Which side is which?": a picture of the model from each of the four sides, with a name under each.
// Opens after the first STEP import, and from Imported or the View menu at any time.
import { S } from '../state.js';
import { $ } from '../dom.js';
import { clamp, dist } from '../geom.js';
import { after, snapshot } from '../history.js';
import { wallU, wh } from '../model/walls.js';
import { sidePictures } from '../render/sidePics.js';
import { arrange, SIDES, sideLabel, sides, setSides } from '../sides.js';
import { worldShown } from '../step/store.js';
import { closeModal, esc, openModal, toast } from './feedback.js';

const PW = 720, PH = 340;   // picture size in pixels; shown at about half that
const FROM = { front: 'bottom', back: 'top', left: 'left', right: 'right' };

// An upright block on the line p-q (plan points), as triangles.
function block(p, q, t, z0, z1) {
  const L = dist(p, q) || 1, nx = -(q.y - p.y) / L * t / 2, ny = (q.x - p.x) / L * t / 2, pos = [];
  for (const z of [z0, z1]) pos.push(p.x + nx, p.y + ny, z, q.x + nx, q.y + ny, z, q.x - nx, q.y - ny, z, p.x - nx, p.y - ny, z);
  return { pos, idx: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7] };
}
// What the pictures show: the model and the boxes, or the walls and boxes when the plan has no model.
function scene() {
  const w = worldShown(), items = [];
  for (const b of S.boxes) items.push(block({ x: b.x, y: b.y + b.d / 2 }, { x: b.x + b.w, y: b.y + b.d / 2 }, b.d, b.z0, b.z1));
  if (!w) for (const l of S.walls) {
    if (l.invis) continue;
    const { u, L } = wallU(l), z0 = l.z0 || 0, z1 = wh(l), at = s => ({ x: l.a.x + u.x * s, y: l.a.y + u.y * s });
    const add = (s0, s1, a, b) => { if (s1 - s0 > 0.01 && b - a > 0.01) items.push(block(at(s0), at(s1), l.t || 1, a, b)); };
    let cur = 0;
    for (const o of S.openings.filter(o => o.wallId === l.id).sort((a, b) => a.pos - b.pos)) {
      const s0 = clamp(o.pos, cur, L), s1 = clamp(o.pos + o.width, s0, L);
      add(cur, s0, z0, z1); add(s0, s1, z0, Math.min(o.sill, z1)); add(s0, s1, Math.max(o.head, z0), z1); cur = s1;
    }
    add(cur, L, z0, z1);
  }
  let bb = w ? w.bb.slice() : null;
  for (const { pos } of items) for (let i = 0; i < pos.length; i += 3) {
    if (!bb) bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let a = 0; a < 3; a++) { bb[a] = Math.min(bb[a], pos[i + a]); bb[a + 3] = Math.max(bb[a + 3], pos[i + a]); }
  }
  return bb && { items: w ? [...w.items, ...items] : items, bb };
}

// then: what goes on once the names are set (also when they already were right).
export function openSidePicker(first = false, then = null) {
  if ($('#modal').style.display === 'flex') return;   // another window is open (an import, for example)
  let base = sides(), m = base, picks = [];   // picks: the sides set by hand, newest first
  const what = S.underlay ? 'model' : 'plan';
  openModal(`<h2>Which side is which?</h2>
    <p class="muted">${first ? 'The app can\'t tell which way your model faces. ' : ''}Set the sides in any order. The ones you haven't set yet follow along; the ones you have set keep their names. Opposite sides always go together. Only the names change: nothing in the plan moves.</p>
    <div class="sideGrid">${SIDES.map(v => `<div class="sideCard"><canvas data-pic="${v}" width="${PW}" height="${PH}" role="img" aria-label="${esc(`The ${what} seen from the ${FROM[v]} of the plan`)}"></canvas>
      <div class="row"><label>Seen from the ${FROM[v]} of the plan</label><select data-view="${v}" aria-label="${esc(`Name of the side seen from the ${FROM[v]} of the plan`)}">${SIDES.map(n => `<option value="${n}">${sideLabel(n)}</option>`).join('')}</select></div></div>`).join('')}</div>
    ${first ? '<p class="muted">You can open this again at any time, under Imported or in the View menu.</p>' : ''}
    <div class="btnrow"><button class="primary" id="sdGo">Use these names</button><button class="plain" id="sdUsual">Reset names</button><button class="plain" id="mClose">${first ? 'Skip' : 'Cancel'}</button></div>`);
  const grid = $('.sideGrid'), show = () => grid.querySelectorAll('select').forEach(s => { s.value = m[s.dataset.view]; });
  show();
  const set = (view, name) => { picks = [[view, name], ...picks.filter(p => p[0] !== view)]; m = arrange(base, picks); show(); };
  grid.querySelectorAll('select').forEach(s => {
    s.onchange = () => set(s.dataset.view, s.value);
    s.onpointerdown = () => set(s.dataset.view, s.value);   // choosing the name it already has sends no change event
  });
  $('#sdUsual').onclick = () => { base = Object.fromEntries(SIDES.map(v => [v, v])); m = base; picks = []; show(); };
  $('#mClose').onclick = closeModal;
  $('#sdGo').onclick = () => {
    closeModal();
    const old = sides(); if (SIDES.some(v => old[v] !== m[v])) { snapshot(); setSides(m); after(); toast('Side names changed'); }
    if (then) then();
  };
  drawPictures(grid);
}
// One pair of sides at a time, so the window appears (and can be used) before the pictures are ready.
async function drawPictures(grid) {
  const open = () => grid.isConnected && $('#modal').style.display === 'flex', pause = () => new Promise(r => setTimeout(r, 30));
  const ctx = v => grid.querySelector(`[data-pic="${v}"]`).getContext('2d');
  const note = t => { for (const v of SIDES) { const c = ctx(v); c.clearRect(0, 0, PW, PH); c.fillStyle = '#9aa3ae'; c.font = '26px system-ui,sans-serif'; c.textAlign = 'center'; c.fillText(t, PW / 2, PH / 2); } };
  note('Drawing…'); await pause(); if (!open()) return;
  const sc = scene(); if (!sc) { note('Nothing to show yet'); return; }
  for (const across of ['x', 'y']) {
    const pics = sidePictures(sc.items, sc.bb, across, PW, PH);
    for (const v in pics) ctx(v).putImageData(new ImageData(pics[v], PW, PH), 0, 0);
    await pause(); if (!open()) return;
  }
  grid.dataset.ready = '1';
}
