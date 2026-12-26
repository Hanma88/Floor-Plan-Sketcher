// Shared helpers for the desktop tests: launch the real Electron app with a throwaway profile.
import { _electron } from 'playwright-core';
import electronPath from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// The temporary folders of a run go when it ends, whatever way it ends. Electron can hold on to files in its profile for a
// moment after it was closed, longer when all the suites run at the same time, so this tries for up to eight seconds.
const made = [];
process.on('exit', () => {
  for (const d of made) for (let i = 0; i < 40 && fs.existsSync(d); i++) { if (i) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* still in use */ } }
});
export function tempDir(prefix = 'fps-test-') { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); made.push(d); return d; }

// Launch the app on the built dist/ (or on a dev server with devUrl). userData is a temp folder,
// so recent files, window size and saved plans never touch the real ones.
export async function launch({ userData = tempDir(), args = [], devUrl = '', hidden = true } = {}) {
  const env = { ...process.env, FPS_USER_DATA: userData };
  if (hidden) env.FPS_TEST_HIDDEN = '1'; else delete env.FPS_TEST_HIDDEN;
  delete env.ELECTRON_RUN_AS_NODE;
  if (devUrl) env.VITE_DEV_SERVER_URL = devUrl; else delete env.VITE_DEV_SERVER_URL;
  const app = await _electron.launch({ executablePath: electronPath, args: ['.', ...args], cwd: root, env });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForLoadState('load');
  return { app, page, userData, errors };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
// The shapes of an imported model come a little after its plan was opened, later still on a busy computer. This waits until they are read.
export const shapesRead = page => page.waitForFunction(() => !/^Reading/.test(document.querySelector('#noShapes').textContent), null, { timeout: 15000, polling: 50 });

// Reading shapes takes as long as the test wants: until __go() in the page.
export const holdShapes = page => page.evaluate(() => { const was = window.DecompressionStream; let go; const wait = new Promise(r => { go = r; }); window.DecompressionStream = class { constructor(how) { const d = new was(how); this.writable = d.writable; this.readable = d.readable.pipeThrough(new TransformStream({ transform: async (c, out) => { await wait; out.enqueue(c); } })); } }; window.__go = () => { window.DecompressionStream = was; go(); }; });

// Pictures of the 3D view, to compare. The graphics card doesn't draw a see-through scene the same to the last pixel every time (some dozen
// pixels are off by a step or two), so two pictures of the same thing are seldom equal. take: keeps the picture and returns its number.
// changed: are many pixels clearly another color in the second one?
export const looks = page => ({
  take: () => page.evaluate(() => { const cv = document.querySelector('#cv3'), c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(cv, 0, 0); return (window.__looks = window.__looks || []).push(g.getImageData(0, 0, c.width, c.height)) - 1; }),
  changed: (a, b) => page.evaluate(([a, b]) => { const p = window.__looks[a].data, q = window.__looks[b].data; let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 12) n++; return p.length !== q.length || n > 300; }, [a, b]),
});

// What can be done with what is selected: the menu of a right click, opened here with the ⋯ next to "Selected". choose: takes one of its
// entries, by its id (itemMenu.js). choices: what it offers, like "✓Show measurements | Delete", with "(why)" at those that can't be used.
export const choose = (page, id) => page.evaluate(id => { document.querySelector('#selMore').click(); document.querySelector(`#popup [data-do="${id}"]`).click(); }, id);
export const shown = page => page.evaluate(() => [...document.querySelectorAll('#popup button')].map(b => b.querySelector('i').textContent + b.querySelector('span').textContent + (b.disabled ? ` (${b.querySelector('small').textContent})` : '')).join(' | '));
export const choices = async page => { await page.evaluate(() => document.querySelector('#selMore').click()); const t = await shown(page); await page.evaluate(() => document.querySelector('#popup')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))); return t; };

let failures = 0;
export function check(ok, label, detail = '') {
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
  return ok;
}
export const failed = () => failures;
