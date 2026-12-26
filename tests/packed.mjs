// The finished app in release/win-unpacked, the same files as in the installer: run npm run dist first. The other suites couldn't get into it,
// and that is on purpose: whoever starts it can only give it a plan to open ("electronFuses" in package.json, and the switches in
// electron/main.js). So this starts it like another program on the computer would, and looks at it from the outside. To see that everything
// still works in there, also an import with its helper processes, it makes a copy with a door in it.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { check, root, sleep, tempDir } from './lib.mjs';
import { makeStep, VAN } from './stepfixture.mjs';

const asar = createRequire(import.meta.url)('@electron/asar');   // (comes with electron-builder)
const DIR = path.join(root, 'release', 'win-unpacked'), EXE = 'Floor Plan Sketcher.exe', INSIDE = path.join('resources', 'app.asar');
const PLAN = JSON.stringify({ format: 'floorplan-sketcher', v: 1, walls: [{ id: 'w', a: { x: 0, y: 0 }, b: { x: 120, y: 0 }, t: 4 }], openings: [], boxes: [], dims: [], labels: [], fills: [] });

// Start it in a profile of its own, without a window.
function start(dir, args, more = {}, ud = tempDir()) {
  const env = { ...process.env, FPS_USER_DATA: ud, FPS_TEST_HIDDEN: '1' }; for (const k of ['ELECTRON_RUN_AS_NODE', 'VITE_DEV_SERVER_URL', 'NODE_OPTIONS']) delete env[k];
  return { ud, child: spawn(path.join(dir, EXE), args, { env: { ...env, ...more }, stdio: 'ignore' }) };
}
const quit = child => spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
const freePort = () => new Promise(r => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const answers = port => fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
const until = async (fn, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const v = await fn(); if (v) return v; } return null; };

export async function packed() {
  console.log('\nThe finished app');
  if (!fs.existsSync(path.join(DIR, EXE))) { check(false, 'there is one: run npm run dist first'); return; }

  // What is in it.
  const own = d => fs.readdirSync(path.join(root, d), { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(root, path.join(e.parentPath, e.name)));
  const old = ['dist', 'electron'].flatMap(own).filter(f => { try { return !asar.extractFile(path.join(DIR, INSIDE), f).equals(fs.readFileSync(path.join(root, f))); } catch { return true; } });
  check(!old.length, 'it has the code of now (or else: npm run dist)', old.join());
  const more = asar.listPackage(path.join(DIR, INSIDE)).filter(f => !/^[\\/](dist|electron|package\.json|node_modules([\\/]occt-import-js)?)([\\/]|$)/.test(f)); check(!more.length, 'and nothing that doesn\'t belong in it', more.slice(0, 5).join());

  const beside = [['LICENSE.txt', 'LICENSE'], ['THIRD-PARTY-LICENSES.txt', 'THIRD-PARTY-LICENSES.txt']].filter(([a, b]) => { try { return !fs.readFileSync(path.join(DIR, a)).equals(fs.readFileSync(path.join(root, b))); } catch { return true; } }).map(([a]) => a);
  check(!beside.length && ['LICENSE.electron.txt', 'LICENSES.chromium.html'].every(f => fs.existsSync(path.join(DIR, f))), 'the licenses are with it: its own, and those of everything in it', beside.join());
  check(!fs.readdirSync(path.join(DIR, 'resources')).some(f => /update/i.test(f)), 'and no address to look for updates');
  // Without an author in package.json, the file would keep the company that Electron's own has.
  const exe = fs.readFileSync(path.join(DIR, EXE)), spot = exe.indexOf(Buffer.from('CompanyName\0', 'utf16le'), exe.lastIndexOf(Buffer.from('VS_VERSION_INFO', 'utf16le'))), company = exe.toString('utf16le', spot + 24, spot + 160).replace(/^\0+/, '').split('\0')[0], { author } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  check(spot > 0 && author && company === author, 'and its file says that it is by the authors of the app', company);

  // Everything that it could be started with to get into it. It has to open the plan all the same.
  const asked = [], web = http.createServer((q, r) => { asked.push(q.url); r.end('<title>Another page</title>'); }); await new Promise(r => web.listen(0, '127.0.0.1', r));
  const mark = path.join(tempDir(), 'ran.txt'), code = path.join(path.dirname(mark), 'code.cjs'); fs.writeFileSync(code, `require('fs').writeFileSync(${JSON.stringify(mark)}, 'x');`);
  const [p1, p2, p3, p4] = [await freePort(), await freePort(), await freePort(), await freePort()], tries = [
    ['another page', [], { VITE_DEV_SERVER_URL: `http://127.0.0.1:${web.address().port}/` }], ['as plain Node.js', [], { ELECTRON_RUN_AS_NODE: '1' }], ['with more code', [], { NODE_OPTIONS: `--require ${code.replace(/\\/g, '/')}` }],
    ['a debugger', [`--inspect=${p1}`], {}, p1], ['remote control', [`--remote-debugging-port=${p2}`], {}, p2], ['with one dash', [`-remote-debugging-port=${p3}`], {}, p3], ['with a slash', [`/Remote-Debugging-Port=${p4}`], {}, p4],
  ].map(([name, args, env, port], i) => { const ud = tempDir(), plan = path.join(ud, 'Plan.fplan'); fs.writeFileSync(plan, PLAN); return { name, port, plan, ...start(DIR, i % 2 ? [plan, ...args] : [...args, plan], env, ud) }; });
  try {
    const opened = t => { try { const s = JSON.parse(fs.readFileSync(path.join(t.ud, 'session.json'), 'utf8')); return s.path === t.plan && !s.opening; } catch { return false; } };
    await until(() => tries.every(opened)); await sleep(800); const shut = tries.filter(t => !opened(t)).map(t => t.name), got = []; for (const t of tries) if (t.port && await answers(t.port)) got.push(t.name);
    if (asked.length) got.push(tries[0].name); if (fs.existsSync(mark)) got.push('more code ran');
    check(!shut.length, `it opens the plan it is given, in ${tries.length} ways of starting it`, shut.join()); check(!got.length, 'and none of them gets into it: other pages, code, a debugger, remote control', got.join());
  } finally { for (const t of tries) quit(t.child); web.close(); web.closeAllConnections(); }

  // The same program with the same locks, but for a door: it can be driven, and it answers the questions for a file by itself.
  const copy = tempDir(), src = tempDir(), files = tempDir(), at = n => path.join(files, n);
  const link = (from, to) => { fs.mkdirSync(to, { recursive: true }); for (const e of fs.readdirSync(from, { withFileTypes: true })) { if (/^app\.asar/.test(e.name)) continue; const a = path.join(from, e.name), b = path.join(to, e.name); if (e.isDirectory()) link(a, b); else try { fs.linkSync(a, b); } catch { fs.copyFileSync(a, b); } } };
  link(DIR, copy); asar.extractAll(path.join(DIR, INSIDE), src); const main = path.join(src, 'electron', 'main.js'), text = fs.readFileSync(main, 'utf8'), shut = /^if \(app\.isPackaged\) for .*$/m;
  check(shut.test(text), '(the line that makes the door is there)');
  fs.writeFileSync(main, `${text.replace(shut, '')}\nconst say = JSON.parse(process.env.FPS_SAY); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [say.step] }); dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: /pdf/i.test(JSON.stringify(o.filters)) ? say.pdf : say.plan });\n`);
  await asar.createPackageWithOptions(src, path.join(copy, INSIDE), { unpackDir: '{node_modules/occt-import-js,electron/step}' });
  fs.writeFileSync(at('VAN.stp'), makeStep(VAN)); const port = await freePort(), run = start(copy, [`--remote-debugging-port=${port}`], { FPS_SAY: JSON.stringify({ step: at('VAN.stp'), plan: at('Van.fplan'), pdf: at('Van.pdf') }) });
  try {
    check(await until(() => answers(port)), '(a copy that lets the test in)'); const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`), page = await until(() => browser.contexts()[0].pages().find(p => p.url().startsWith('app://')));
    const click = s => page.evaluate(s => document.querySelector(s).click(), s), errors = []; page.on('pageerror', e => errors.push(String(e))); await page.waitForFunction(() => /Floor Plan Sketcher/.test(document.title) && !!document.querySelector('#uImport'), null, { polling: 100, timeout: 15000 });
    await click('#uImport'); await page.waitForSelector('#stTree .stRow', { timeout: 20000 }); await click('#stGo');
    const got = await page.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('floorplan-sketcher') || '{}'); return s.underlay && { parts: s.underlay.sources[0].parts, boxes: s.boxes.length }; }, null, { polling: 100, timeout: 40000 }).then(h => h.jsonValue(), () => null);
    check(got?.parts === 5 && got.boxes === 0, 'a CAD file can be imported in it, every part in its real shape', JSON.stringify(got));
    await page.evaluate(() => { document.querySelector('#mClose')?.click(); }); await click('#pdfBtn'); await page.waitForSelector('#pPrev svg', { timeout: 10000 }); await click('#pSave'); const pdf = await until(() => fs.existsSync(at('Van.pdf')) && fs.readFileSync(at('Van.pdf')).subarray(0, 4).toString() === '%PDF', 15000);
    check(!!pdf, 'a PDF can be saved from it'); await click('#saveBtn'); const saved = await until(() => { try { return JSON.parse(fs.readFileSync(at('Van.fplan'), 'utf8')); } catch { return null; } }, 10000);
    check(Object.keys(saved?.stepData || {}).length === 1, 'and the plan, with the model in it'); check(!errors.length, 'no page errors', errors.slice(0, 3).join(' | ')); await browser.close();
  } finally { quit(run.child); }
}
