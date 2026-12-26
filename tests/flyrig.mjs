// What the tests of flying through the 3D view share (fly.mjs, flyfree.mjs). Where the camera is comes from what three.js sends
// to the graphics card, and the frames only run when the test says so: every move has an exact answer. (With nothing at all in
// the picture, not even the grid, nothing is drawn and cam() still tells the view before that.)
import fs from 'node:fs';
import path from 'node:path';
import { launch, shapesRead, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, RIBBED } from './stepfixture.mjs';

export const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol, far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), r2 = v => Math.round(v * 100) / 100, say = c => `eye ${c.eye.map(r2)}, sight ${c.sight.map(r2)}, ${r2(c.fov)}°`;
export const BOX = (id, x, y, w, d, z0, z1, more) => ({ id, x, y, w, d, z0, z1, ...more }), angle = c => Math.atan2(c.sight[1], c.sight[0]), turned = (a, b) => { const d = angle(b) - angle(a); return Math.atan2(Math.sin(d), Math.cos(d)); };

export async function flyRig() {
  const dir = tempDir('fps-fly-'), van = path.join(dir, 'ribbed.stp'), base = path.join(dir, 'Base.fplan');
  fs.writeFileSync(van, makeStep(RIBBED));
  const { app, page, errors } = await launch(), end = async () => { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
  try {
    const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher'))), box = async id => (await plan()).boxes.find(b => b.id === id), click1 = s => page.evaluate(s => document.querySelector(s).click(), s), text = s => page.evaluate(s => document.querySelector(s).textContent.replace(/\s+/g, ' '), s), { keyboard: K } = page;
    await page.evaluate(() => {
      const P = WebGL2RenderingContext.prototype, name = new Map(), get = P.getUniformLocation, set = P.uniformMatrix4fv; window.__cam = {};
      P.getUniformLocation = function (p, n) { const l = get.call(this, p, n); if (l) name.set(l, n); return l; };
      P.uniformMatrix4fv = function (l, t, v) { const n = name.get(l); if (/^(view|projection)Matrix$/.test(n) && !this.getParameter(this.FRAMEBUFFER_BINDING)) window.__cam[n] = [...v]; return set.call(this, l, t, v); };   // (what isn't drawn on the screen has a camera of its own)
      window.__q = []; window.__t = 1000; window.requestAnimationFrame = f => window.__q.push(f);
      window.__run = sec => { let n = 0; for (const end = window.__t + sec * 1000 - 1e-6; window.__t < end && window.__q.length; n++) { window.__t += 1000 / 60; const q = window.__q; window.__q = []; for (const f of q) f(window.__t); } return n; };
    });
    const cam = async () => { const { v, p, size } = await page.evaluate(() => { const r = document.querySelector('#cv3').getBoundingClientRect(); return { v: window.__cam.viewMatrix, p: window.__cam.projectionMatrix, size: [r.width, r.height] }; }), e = [0, 1, 2].map(i => -(v[i * 4] * v[12] + v[i * 4 + 1] * v[13] + v[i * 4 + 2] * v[14]));
      return { eye: [e[0], e[2], e[1]], sight: [-v[2], -v[10], -v[6]], fov: 2 * Math.atan(1 / p[5]) * 180 / Math.PI, size,
        px([x, y, z]) { const q = [x, z, y, 1], a = [0, 1, 2].map(r => q.reduce((s, k, i) => s + v[i * 4 + r] * k, 0)); return a[2] > -0.5 ? null : [size[0] / 2 * (1 + p[0] * a[0] / -a[2]), size[1] / 2 * (1 - p[5] * a[1] / -a[2])]; } }; };
    const run = sec => page.evaluate(s => window.__run(s), sec), rest = async () => { await run(3); return page.evaluate(() => window.__q.length); }, hold = async (keys, sec) => { for (const k of keys) await K.down(k); await run(sec); for (const k of keys) await K.up(k); await rest(); return cam(); };
    const steady = async key => { await K.down(key); await run(0.6); const a = await cam(); await run(1); const b = await cam(); await K.up(key); await rest(); return [a, b]; };   // a second at full speed
    const send = (list, o = {}) => page.evaluate(([list, o]) => { const cv = document.querySelector('#cv3'), r = cv.getBoundingClientRect(); cv.setPointerCapture = () => {}; for (const [type, x, y, id = 1] of list) cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: o.touch ? 'touch' : 'mouse', isPrimary: id === 1, button: type === 'pointermove' ? -1 : o.button || 0, buttons: type === 'pointerup' ? 0 : [1, 4, 2][o.button || 0], clientX: r.left + x, clientY: r.top + y, shiftKey: !!o.shift, ctrlKey: !!o.ctrl, altKey: !!o.alt })); return cv.style.cursor; }, [list, o]);
    const dragPx = async (a, b, o) => { await send([['pointermove', ...a], ['pointerdown', ...a], ...[.25, .5, .75, 1].map(t => ['pointermove', a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]), ['pointerup', ...b]], o); await rest(); return cam(); };
    // The right button turns the view. A few pixels would only be a click, so a short way goes out and back first.
    const turnPx = async (a, b, o) => { if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 5) return dragPx(a, b, { button: 2, ...o }); await send([['pointermove', ...a], ['pointerdown', ...a], ['pointermove', a[0] + 30, a[1]], ['pointermove', ...b], ['pointerup', ...b]], { button: 2, ...o }); await rest(); return cam(); }, click = async (p, o) => { const q = (await cam()).px(p); await send([['pointermove', ...q], ['pointerdown', ...q], ['pointerup', ...q]], o); };
    const wheel = async (n, dy) => { await page.evaluate(([n, dy]) => { for (let i = 0; i < n; i++) document.querySelector('#cv3').dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true })); }, [n, dy]); await rest(); return cam(); };
    const show = async () => { if (await page.evaluate(() => document.querySelector('#views .active').dataset.mode) !== '3d') { await click1('#views button[data-mode="3d"]'); await page.waitForFunction(() => { const c = document.querySelector('#cv3'); return c && c.style.display === 'block'; }, null, { timeout: 15000, polling: 50 }); } }; let first = null; const see = async () => { await show(); if (first !== null && (await cam()).sight[2] > 0) await hold(['KeyR'], 0.1); await click1('#fitBtn'); let c = await cam(); if (first === null) first = angle(c); const d = first - angle(c); if (Math.abs(d) > 1e-6) c = await turnPx([20, 400], [20 + Math.atan2(Math.sin(d), Math.cos(d)) / 0.008, 400]); return c; };   // always from the same side
    let count = 0; const open = async (data, wait) => { const name = `T${++count}`, f = path.join(dir, name + '.fplan'); fs.writeFileSync(f, JSON.stringify({ format: 'floorplan-sketcher', v: 1, settings: { snap: false }, walls: [], openings: [], boxes: [], dims: [], labels: [], fills: [], ...data })); await stubDialogs(app, { open: f, ask: 'discard' }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(([t, w]) => document.title.startsWith(t + '.fplan —') && (!w || document.querySelector(w)), [name, wait], { timeout: 8000 }); await shapesRead(page); };
    const land = async () => { await see(); await K.down('ArrowUp'); for (let i = 0; i < 80 && (await cam()).eye[2] > 60.001; i++) await run(0.1); await run(0.3); await K.up('ArrowUp'); await rest(); return cam(); };
    // Turns to a direction in the plan (0: to the right, 90: down, as in the plan) and up or down, with the right button from (x, y).
    const face = async (deg, up = 0, [x, y] = [30, 700]) => { const c = await cam(), d = Math.atan2(Math.sin(deg * Math.PI / 180 - angle(c)), Math.cos(deg * Math.PI / 180 - angle(c))), e = Math.asin(c.sight[2]) - up * Math.PI / 180; return turnPx([x, y], [x + d / 0.005, y + e / 0.005]); };
    const wall = (id, x0, y0, x1, y1) => ({ id, a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, t: 6 }), HOUSE = { walls: [wall('N', 0, 0, 240, 0), wall('E', 240, 0, 240, 180), wall('S', 240, 180, 0, 180), wall('W', 0, 180, 0, 0)] }, ROOM = { x0: 0, x1: 240, y0: 0, y1: 180, h: 96 };
    const color = async (p, s = '#cv3', r = 2) => { const q = (await cam()).px(p); return page.evaluate(([[x, y], s, r]) => { const c = document.querySelector(s), t = document.createElement('canvas'), k = c.width / c.getBoundingClientRect().width; t.width = c.width; t.height = c.height; const g = t.getContext('2d'); g.drawImage(c, 0, 0); const d = g.getImageData((x - r) * k, (y - r) * k, Math.max(1, 2 * r * k), Math.max(1, 2 * r * k)).data, out = []; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) out.push([d[i], d[i + 1], d[i + 2]]); return out; }, [q, s, r]); };
    const isBlue = ([r, g, b]) => Math.abs(r - 96) < 30 && Math.abs(g - 165) < 30 && Math.abs(b - 250) < 30;
    // A plan with an imported model: its walls at y 0 to 1 and 59 to 60, x 0 to 100, its floor at height 0, its top at 61", the ground under it at -15.
    const model = async () => {
      await click1('#views button[data-mode="plan"]'); await stubDialogs(app, { open: van, save: base }); await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 }); await click1('#stGo'); await page.waitForSelector('.sideGrid', { timeout: 60000 }); await click1('#mClose');
      await page.evaluate(() => { const e = document.querySelector('#uFloor'); e.value = '15"'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await menuClick(app, 'File', 'Save as…'); await page.waitForFunction(() => /^Base\.fplan —/.test(document.title), null, { timeout: 8000 }); return JSON.parse(fs.readFileSync(base, 'utf8'));
    };
    return { app, page, errors, end, dir, plan, box, click1, text, K, cam, run, rest, hold, steady, send, dragPx, turnPx, click, wheel, show, see, side: () => first, open, land, face, HOUSE, ROOM, color, isBlue, model };
  } catch (e) { await end(); throw e; }
}
