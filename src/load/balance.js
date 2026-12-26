// Weight: adding it up, and how much of it stands on each axle and each wheel. Plain arithmetic without app imports (the tests run
// it in Node), in pounds and inches.
//
// A vehicle stands on its axles like a board on two supports: what is over an axle rests on that one, what is halfway rests on both, and
// what is behind the rear axle presses that one down and lifts the front a little. From side to side it is the same with the wheels.
// Where something is, is given as `back` (how far behind the front axle), `right` (how far to the right of the middle) and `up`.

// All of it together: { lbs, and for each direction the sum of weight times distance }.
export const sum = things => things.reduce((s, q) => ({ lbs: s.lbs + q.lbs, back: s.back + q.lbs * q.back, right: s.right + q.lbs * q.right, up: s.up + q.lbs * q.up }), { lbs: 0, back: 0, right: 0, up: 0 });
// How much of that stands on each axle (`base` apart), and on the wheels of each side (`track` apart).
export const onAxles = (m, base) => ({ front: m.lbs - m.back / base, rear: m.back / base });
export const onSides = (m, track) => ({ left: m.lbs / 2 - m.right / track, right: m.lbs / 2 + m.right / track });
// On each wheel: [front left, front right, rear left, rear right]. What is off to one side leans on both wheels of that side: each axle
// has the same part of its load on the right.
export function onWheels(m, base, track) {
  const a = onAxles(m, base), r = m.lbs ? onSides(m, track).right / m.lbs : 0.5;
  return [a.front * (1 - r), a.front * r, a.rear * (1 - r), a.rear * r];
}
// The empty vehicle as one of the things, from what stands on its axles. It is taken to be even from side to side.
export const emptyOne = (front, rear, base) => ({ lbs: front + rear, back: base * rear / (front + rear), right: 0, up: 0 });

// ---- weights in older plans ----
// Until 2026-12-26 the weight of a box could be worked out from its size (`made`): a cabinet as six sides of ½" or ¾" plywood, in pounds a
// square foot, or something solid, in pounds a cubic foot. What that came to, rounded as it was shown. null: there is no such way.
const MADE = { ply12: { foot: 1.45 }, ply34: { foot: 2.15 }, solid: { cubic: 34 } };
export function madeWeight(how, w, d, h) {
  const m = typeof how === 'string' && Object.hasOwn(MADE, how) ? MADE[how] : null; if (!m) return null;
  return shown(m.foot ? 2 * (w * d + w * h + d * h) / 144 * m.foot : w * d * h / 1728 * m.cubic);
}

// ---- as text ----
// "85", "1,250 lb", "84.5 lbs", "38 kg", and with a minus. Empty: null. Anything else: NaN (also "38,5": that could mean 385).
export function readLbs(t) {
  if (!t.trim()) return null;
  const m = /^\s*([-−+]?)\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d*\.?\d+|\d+\.)\s*(lbs?\.?|pounds?|#|kgs?\.?|kilo(?:gram)?s?)?\s*$/i.exec(t); if (!m) return NaN;
  const v = parseFloat(m[2].replace(/,/g, '')), lbs = /^k/i.test(m[3] || '') ? Math.round(v * 22.0462) / 10 : v; return m[1] === '-' || m[1] === '−' ? -lbs : lbs;
}
// Small weights to a tenth of a pound, others to a whole one.
const shown = a => (a < 99.95 ? Math.round(a * 10) / 10 : Math.round(a));
export function lbsText(v) { const n = shown(Math.abs(v)); return `${v < 0 && n ? '−' : ''}${n.toLocaleString('en-US')} lb`; }
