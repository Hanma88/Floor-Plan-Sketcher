// "Vehicle's numbers…": what it may weigh, what it weighs empty, and where its wheels are. One undo step.
import { S } from '../state.js';
import { $ } from '../dom.js';
import { fmt, fmtZ, parseLen, parseZ } from '../units.js';
import { toward } from '../sides.js';
import { closeModal, esc, openModal, toast } from '../ui/feedback.js';
import { edit } from '../elec/panel.js';
import { readLbs } from './balance.js';
import { axles, body, frontEdge, LEAST, MOST, usualTrack } from './model.js';

const lb = v => (v ? `${v.toLocaleString('en-US', { maximumFractionDigits: 2 })} lb` : ''), HUB = -11;   // how high the middle of a wheel is when nobody clicked it: that far below the floor of a van
// back: opens what it was opened from again.
export function openVehicle(back = null) {
  const V = S.load || {}, X = axles(), b = body(), edge = b && frontEdge(b), s = toward('front').s, row = (id, name, value, hint = '') => `<div class="row"><label for="${id}">${name}</label><input id="${id}" type="text" value="${esc(value)}" placeholder="${esc(hint)}"></div>`;
  openModal(`<div class="vehicle"><h2>The vehicle’s numbers</h2>
    <p class="lookHead">What it may weigh</p><p class="muted">These are on the sticker in the frame of the driver’s door.</p>
    ${row('vGross', 'Altogether (GVWR)', lb(V.gross), 'like 9,000')}${row('vMaxF', 'On the front axle (GAWR FRT)', lb(V.maxFront), 'like 4,500')}${row('vMaxR', 'On the rear axle (GAWR RR)', lb(V.maxRear), 'like 5,500')}
    <p class="lookHead">What it weighs empty</p><p class="muted">Without people, cargo and what is drawn in this plan. A truck scale shows each axle on its own. The maker often gives only the total, as the curb weight: then leave the axles open.</p>
    ${row('vFront', 'On the front axle', lb(V.front))}${row('vRear', 'On the rear axle', lb(V.rear))}${row('vEmpty', 'Together (curb weight)', V.front && V.rear ? lb(V.front + V.rear) : lb(V.empty))}
    <p class="lookHead">Where the wheels are</p>
    ${b ? `<p class="muted">Type these, or click the wheels with “Set the axles…”.${X ? ' When you change only the wheelbase, the rear axle stays where it is.' : ''}</p>
    ${row('vOver', `Front edge of the ${S.underlay ? 'model' : 'walls'} to the front axle`, X ? fmtZ(s * (edge - X.front)) : '', 'like 2\'-6"')}${row('vBase', 'Front axle to rear axle (wheelbase)', X ? fmt(X.base) : '', 'like 12\'-4"')}${row('vTrack', 'Left wheels to right wheels (track)', V.track ? fmt(V.track) : '', `about ${fmt(usualTrack(b))}`)}` : '<p class="muted">You can type these once there is a model, or walls.</p>'}
    <div class="btnrow"><button class="primary" id="vGo">Use these numbers</button><button class="plain" id="mClose">Cancel</button></div></div>`);
  const done = () => { closeModal(); if (back) back(); }; $('#mClose').onclick = done;
  const both = () => { const [f, r] = ['#vFront', '#vRear'].map(id => readLbs($(id).value)); $('#vEmpty').disabled = f > 0 && r > 0; if (f > 0 && r > 0) $('#vEmpty').value = lb(f + r); };
  $('#vFront').oninput = $('#vRear').oninput = both; both();
  document.querySelectorAll('.vehicle input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#vGo').click(); } }));
  $('#vGo').onclick = () => {
    const text = id => $(id).value.trim(), changed = id => text(id) !== $(id).defaultValue;   // not by comparing lengths: those are shown rounded
    const bad = (id, t) => { toast(t); $(id).focus(); $(id).select(); return true; }, out = {}, far = 'Could not read that distance. Try 12\'-4" or 148"';
    for (const [id, k] of [['#vGross', 'gross'], ['#vMaxF', 'maxFront'], ['#vMaxR', 'maxRear'], ['#vFront', 'front'], ['#vRear', 'rear'], ['#vEmpty', 'empty']]) { const v = readLbs($(id).value); if (v === null) continue; if (!(v >= 1 && v <= MOST) && bad(id, 'Could not read that weight. Try 9,000 or 4,080 kg')) return; out[k] = v; }
    // One axle and the total say what the other one is.
    if (out.empty && !out.front !== !out.rear) { const known = out.front ? 'front' : 'rear', other = out.front ? 'rear' : 'front'; if (!(out.empty - out[known] >= 1) && bad(`#v${known === 'front' ? 'Front' : 'Rear'}`, 'One axle can’t carry more than the whole vehicle weighs')) return; out[other] = out.empty - out[known]; }
    if (out.front && out.rear) delete out.empty; else if ((out.front || out.rear) && bad(out.front ? '#vRear' : '#vFront', 'Fill in both axles, or only what it weighs together')) return;
    if (V.axles) out.axles = V.axles; if (V.track) out.track = V.track;
    if (b) {
      const over = parseZ($('#vOver').value), base = parseLen($('#vBase').value), track = parseLen($('#vTrack').value), [o, w] = ['#vOver', '#vBase'].map(changed);
      if (!text('#vOver') !== !text('#vBase') && bad(text('#vOver') ? '#vBase' : '#vOver', 'Fill in both distances, or click the wheels with “Set the axles…”')) return;
      if (!text('#vOver')) { if (X) delete out.axles; } else {
        if (!(Math.abs(over) <= 1200) && bad('#vOver', far)) return; if (!(base >= LEAST && base <= 1200) && bad('#vBase', far)) return;
        // Only the wheelbase is new: the rear axle stays, because its wheels are where the body shows an opening for them.
        if (o || w) { const L = X && !w ? X.base : base, front = X && !o ? X.rear + s * L : edge - s * over; out.axles = { a: toward('front').a, p: [front, front - s * L], z: V.axles ? V.axles.z : HUB }; }
      }
      if (!text('#vTrack')) delete out.track; else { if (!(track >= 12 && track <= 240) && bad('#vTrack', far)) return; if (changed('#vTrack')) out.track = track; }
    }
    const same = o => JSON.stringify(Object.entries(o).sort()); if (same(out) !== same(V)) edit(() => { if (Object.keys(out).length) S.load = out; else delete S.load; });
    done();
  };
}
