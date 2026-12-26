// Lines that water runs down by itself: drains, and the hose that fills a tank. They are drawn like wires, level and straight
// up and down, and are kept that way in the plan. This works out how high every corner really has to be so that the line
// falls all the way. Plain arithmetic without app imports.
const EPS = 0.01, UNDER = -0.05;

// pts: from the high end to the low end; both stay where they are. fall: inches down per inch across. low: how far above the
// floor its middle is when it lies on it. Every corner keeps the height it was drawn at if it can. It goes up when the rest
// couldn't run downhill from there, and down when the high end is lower than that. Returns
// { pts: the same corners at their real heights, short: how much the high end is too low (0: it works), floor: it is the
// floor that is in the way and not the low end, spare: how much lower the high end could be }.
export function downhill(pts, fall, low = 0) {
  const n = pts.length, last = n - 1, down = pts.map((p, i) => (i ? fall * Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0)), least = p => (p.z < UNDER ? -Infinity : low);
  const need = [], want = []; need[last] = want[last] = pts[last].z;
  for (let i = last - 1; i >= 0; i--) { const lo = i ? least(pts[i]) : -Infinity; need[i] = Math.max(lo, need[i + 1] + down[i + 1]); want[i] = Math.max(pts[i].z, lo, want[i + 1] + down[i + 1]); }
  const short = need[0] - pts[0].z, bad = short > EPS, all = down.reduce((a, b) => a + b, 0); let can = pts[0].z;
  return {
    pts: pts.map((p, i) => { can -= down[i]; return { x: p.x, y: p.y, z: i === 0 || i === last ? p.z : bad ? need[i] : Math.min(can, want[i]) }; }),
    short: bad ? short : 0, floor: bad && need[0] > pts[last].z + all + EPS, spare: bad ? 0 : Math.max(0, -short),
  };
}
// The line as drawn, with its level stretches at the height they really got (their low end). For dragging one: it starts from
// where it is seen. A stretch that begins or ends at an end of the line stays at that height.
export function leveled(pts, real) {
  const out = pts.map(p => ({ ...p })), same = (i, j) => Math.abs(pts[i].z - pts[j].z) < EPS;
  for (let i = 0; i < pts.length; i++) {
    let j = i; while (j + 1 < pts.length && same(j, j + 1)) j++;
    if (i > 0 && j < pts.length - 1) { const z = Math.min(...real.slice(i, j + 1).map(p => p.z)); for (let k = i; k <= j; k++) out[k].z = z; }
    i = j;
  }
  return out;
}
// The spot on a path that is nearest to p: { i, t (as in spotAt of route.js), p, s (how far along the path) }.
export function nearestOn(pts, p) {
  let best = null, s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, L = Math.hypot(u.x, u.y, u.z);
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * u.x + (p.y - a.y) * u.y + (p.z - a.z) * u.z) / L / L)) : 0, q = { x: a.x + u.x * t, y: a.y + u.y * t, z: a.z + u.z * t }, d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    if (!best || d < best.d - 1e-9) best = { i: i - 1, t, p: q, d, s: s + L * t };
    s += L;
  }
  return best;
}
// The turns a path makes, of more than 30°: what needs an elbow. A slope is no turn.
export function turns(pts) {
  const way = []; let n = 0;
  for (let i = 1; i < pts.length; i++) { const u = [pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z], L = Math.hypot(...u); if (L > 0.5) way.push(u.map(v => v / L)); }
  for (let i = 1; i < way.length; i++) if (way[i].reduce((s, v, k) => s + v * way[i - 1][k], 0) < 0.866) n++;
  return n;
}
