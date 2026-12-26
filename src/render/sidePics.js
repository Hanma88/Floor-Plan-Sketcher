// Small shaded pictures of a model seen from two opposite sides, for the "Which side is which?" window
// and, faintly, behind the model's outline in the side views and in Top and Bottom (step/draw.js).
// A plain depth buffer in JavaScript: one pass over the triangles gives both sides, so a model with
// millions of triangles takes a moment, without a second copy of it on the graphics card.
// items: [{ pos: x, plan y, height, …; idx }] in inches, bb: [x0, y0, z0, x1, y1, z1].
// across 'x' gives the views front (near = large plan y) and back; 'y' gives left (near = small x) and right; 'z' gives top and
// bottom, which has the bottom edge of the plan at the top. U, V, D: the axes across, up and away in the picture.
export const pictureAxes = across => ({ x: [0, 2, 1], y: [1, 2, 0], z: [0, 1, 2] }[across]);
// Pixels per inch in a picture of w × h. The middle of bb is in the middle of the picture.
export function pictureScale(bb, across, w, h) {
  const [U, V] = pictureAxes(across), pad = Math.round(h * 0.06);
  return Math.min((w - 2 * pad) / Math.max(bb[U + 3] - bb[U], 1e-6), (h - 2 * pad) / Math.max(bb[V + 3] - bb[V], 1e-6));
}
export function sidePictures(items, bb, across, w, h, col = [196, 204, 216]) {
  const [U, V, D] = pictureAxes(across), sgn = across === 'y' ? 1 : -1, k = pictureScale(bb, across, w, h), kv = V === 2 ? k : -k;   // heights go up in the picture, plan y goes down
  const ox = w / 2 - k * (bb[U] + bb[U + 3]) / 2, oy = h / 2 + kv * (bb[V] + bb[V + 3]) / 2, n = w * h;
  const near = new Float32Array(n).fill(Infinity), far = new Float32Array(n).fill(-Infinity), ns = new Float32Array(n), fs = new Float32Array(n);
  const put = (i, d, s) => { if (d < near[i]) { near[i] = d; ns[i] = s; } if (d > far[i]) { far[i] = d; fs[i] = s; } };
  for (const { pos, idx } of items) for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(len > 0)) continue;
    const s = 0.34 + 0.66 * Math.abs(D === 1 ? ny : D ? nz : nx) / len;
    const ax = ox + k * pos[a + U], bx = ox + k * pos[b + U], cx = ox + k * pos[c + U], ay = oy - kv * pos[a + V], by = oy - kv * pos[b + V], cy = oy - kv * pos[c + V];
    const ad = sgn * pos[a + D], bd = sgn * pos[b + D], cd = sgn * pos[c + D];
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    let hit = false;
    if (Math.abs(area) > 1e-9) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5, wb = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / area, wc = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / area;
      if (wb < -1e-6 || wc < -1e-6 || wb + wc > 1 + 1e-6) continue;
      put(y * w + x, ad + wb * (bd - ad) + wc * (cd - ad), s); hit = true;
    }
    // Smaller than a pixel: it still marks the pixel its middle is in, so fine meshes have no holes.
    if (!hit) { const x = Math.floor((ax + bx + cx) / 3), y = Math.floor((ay + by + cy) / 3); if (x >= 0 && x < w && y >= 0 && y < h) put(y * w + x, (ad + bd + cd) / 3, s); }
  }
  const depth = Math.max(bb[D + 3] - bb[D], 1e-6), step = Math.max(1.5, depth * 0.012), front = sgn > 0 ? bb[D] : -bb[D + 3];
  // dir 1: seen from the near side; -1: from the far side, which is also mirrored left to right (the bottom: top to bottom).
  const paint = (buf, shade, dir) => {
    const out = new Uint8ClampedArray(n * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, d = buf[i]; if (!Number.isFinite(d)) continue;
      const jump = j => !Number.isFinite(buf[j]) || Math.abs(buf[j] - d) > step;
      const edge = !x || !y || jump(i - 1) || jump(i - w), away = dir > 0 ? d - front : front + depth - d;
      const v = shade[i] * (1 - 0.4 * Math.min(1, Math.max(0, away / depth))) * (edge ? 0.6 : 1), o = (dir > 0 ? i : across === 'z' ? (h - 1 - y) * w + x : y * w + w - 1 - x) * 4;
      out[o] = col[0] * v; out[o + 1] = col[1] * v; out[o + 2] = col[2] * v; out[o + 3] = 255;
    }
    return out;
  };
  const A = paint(near, ns, 1), B = paint(far, fs, -1);
  return across === 'x' ? { front: A, back: B } : across === 'y' ? { left: A, right: B } : { top: A, bottom: B };
}
