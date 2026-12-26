// The desktop shell: loading from app://, security settings, no way out to the internet, and menu commands reaching the page.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, launch, root, sleep, tempDir } from './lib.mjs';

// Click a menu item by its labels, ignoring the & access-key marks: menuClick(app, 'View', 'Plan').
export async function menuClick(app, ...labels) {
  await app.evaluate(({ Menu }, labels) => {
    let items = Menu.getApplicationMenu().items, item = null;
    for (const l of labels) {
      item = items.find(i => i.label.replace(/&/g, '') === l);
      if (!item) throw new Error('No menu item ' + l);
      items = item.submenu ? item.submenu.items : [];
    }
    item.click();
  }, labels);
  await sleep(150);   // the command reaches the page asynchronously
}

export async function shell() {
  console.log('\nDesktop shell');
  const { app, page, errors } = await launch();
  check(page.url() === 'app://floorplan/index.html', 'loads the built app from app://', page.url());
  const csp = await page.evaluate(async () => (await fetch('index.html')).headers.get('content-security-policy') || '');
  check(csp.includes("script-src 'self'"), 'Content-Security-Policy header is set');
  const inline = await page.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.__inl=1'; document.head.appendChild(s); return window.__inl === 1; });
  check(!inline, 'inline scripts are blocked');
  await sleep(100); errors.length = 0;   // that test logs a CSP error on purpose
  const api = await page.evaluate(() => Object.keys(window.desktop || {}).sort().join(','));
  check(api.length > 0, `window.desktop is present (${api})`);
  const node = await page.evaluate(() => typeof require + ' ' + typeof process);
  check(node === 'undefined undefined', 'no Node.js in the page');

  await page.evaluate(() => { location.href = 'https://example.com/'; });
  await sleep(500);
  check(page.url() === 'app://floorplan/index.html', 'navigating away is blocked');
  await app.evaluate(({ shell }) => { globalThis.__out = []; shell.openExternal = async u => { globalThis.__out.push(u); }; });
  await page.evaluate(() => { window.open('about:blank'); window.open('https://example.com/'); const a = document.createElement('a'); a.href = 'https://example.com/'; a.target = '_blank'; document.body.append(a); a.click(); a.remove(); });
  await sleep(300);
  const wins = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), out = await app.evaluate(() => globalThis.__out.join());
  check(wins === 1 && !out, 'opening new windows is blocked, also in the web browser', `${wins} ${out}`);
  const may = await page.evaluate(async () => { const r = []; for (const name of ['geolocation', 'notifications', 'camera', 'microphone', 'clipboard-read']) r.push(await navigator.permissions.query({ name }).then(q => q.state, () => 'no')); return r.join(); });
  const write = await page.evaluate(() => navigator.permissions.query({ name: 'clipboard-write' }).then(q => q.state));
  check(!/granted|prompt/.test(may) && write === 'granted', 'the page may copy to the clipboard, and has no permission for anything else', `${may} ${write}`);

  // Nothing gets out. A small server on this computer stands for the internet: whatever is tried, it must not hear a thing.
  const heard = [], server = http.createServer((q, r) => { heard.push(q.url); r.end('x'); }); await new Promise(r => server.listen(0, '127.0.0.1', r)); const web = `http://127.0.0.1:${server.address().port}`; await fetch(`${web}/self`); check(heard.join() === '/self', '(the server for this test listens)', heard.join()); heard.length = 0;
  await page.evaluate(async web => { new Image().src = `${web}/image`; await fetch(`${web}/fetch`, { mode: 'no-cors' }).catch(() => {}); try { navigator.sendBeacon(`${web}/beacon`, 'x'); } catch { /* refused */ } try { new WebSocket(`${web.replace('http', 'ws')}/socket`); } catch { /* refused */ } }, web);
  // Not even in a window without any of the rules of the page.
  await app.evaluate(async ({ BrowserWindow }, web) => { const w = new BrowserWindow({ show: false }); await w.loadURL(`data:text/html,<img src="${web}/bare"><script>fetch('${web}/script').catch(()=>{})</script>`).catch(() => {}); await w.loadURL(`${web}/page`).catch(() => {}); w.destroy(); }, web);
  // Nor in the hidden one that makes PDFs, with a page that tries to go somewhere else.
  const pdf = path.join(tempDir('fps-shell-'), 'Page.pdf'), other = path.join(path.dirname(pdf), 'other.txt'), O = pathToFileURL(other).href; fs.writeFileSync(other, 'another file on the disk');
  await app.evaluate(({ dialog, session }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); globalThis.__read = []; session.fromPartition('print').webRequest.onCompleted(d => { globalThis.__read.push(d.url); }); }, pdf);
  const made = await page.evaluate(({ web, O }) => window.desktop.savePdf({ svg: `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><image href="${web}/svg" width="9" height="9"/></svg><img src="${web}/img"><link rel="stylesheet" href="${web}/css"><meta http-equiv="refresh" content="0;url=${web}/refresh"><iframe src="${O}"></iframe><meta http-equiv="refresh" content="0;url=${O}">`, widthIn: 4, heightIn: 4, suggest: 'Page' }), { web, O }); await sleep(400); const read = await app.evaluate(() => globalThis.__read);
  check(made?.name === 'Page.pdf' && fs.readFileSync(pdf).subarray(0, 4).toString() === '%PDF' && !heard.length, 'nothing in the app can reach the internet, whatever is tried', `${JSON.stringify(made)} ${heard.join()}`); check(read.length === 1 && read[0].endsWith('/page.html'), 'and the page of a PDF reads no other file on the disk', read.map(u => u.split('/').pop()).join()); server.close(); server.closeAllConnections(); errors.length = 0;

  // About names what others made, and opens the file with the licenses. That has to be about the versions that are really in the app.
  await app.evaluate(({ dialog, shell }) => { globalThis.__about = []; const ask = dialog.showMessageBox; dialog.showMessageBox = async (_w, o) => { globalThis.__about.push(o); dialog.showMessageBox = ask; return { response: 1 }; }; shell.openPath = async f => { globalThis.__about.push(f); return ''; }; });
  await menuClick(app, 'Help', 'About Floor Plan Sketcher'); const [about, file] = await app.evaluate(() => globalThis.__about), text = file ? fs.readFileSync(file, 'utf8') : '', pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  check(about.buttons[1] === 'Licenses' && ['Open CASCADE', 'three.js', 'Electron'].every(n => about.detail.includes(n)) && path.basename(file || '') === 'THIRD-PARTY-LICENSES.txt', 'About names the software by others, and opens their licenses', JSON.stringify(about));
  check(text.includes(`occt-import-js ${pkg.dependencies['occt-import-js']}`) && text.includes(`three.js r${pkg.devDependencies.three.split('.')[1]}`) && /three\.js authors/.test(text) && /LESSER GENERAL PUBLIC LICENSE/.test(text) && /END OF TERMS AND CONDITIONS/.test(text), 'and those are of the versions in the app');

  // Menu commands reach the page.
  await menuClick(app, 'View', 'Front');
  check(await page.evaluate(() => document.querySelector('#views button.active').dataset.mode) === 'front', 'View > Front switches view');
  await menuClick(app, 'View', 'Plan');
  await menuClick(app, 'Tools', 'Measure');
  check(await page.evaluate(() => document.querySelector('#tools button.active')?.dataset.tool) === 'dim', 'Tools > Measure picks the tool');
  await page.evaluate(() => document.querySelector('#exampleBtn').click());
  const walls = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher')).walls.length);
  const before = await walls();
  await menuClick(app, 'Edit', 'Select all items');
  await menuClick(app, 'Edit', 'Delete selected');
  const deleted = await walls();
  await menuClick(app, 'Edit', 'Undo');
  const undone = await walls();
  await menuClick(app, 'Edit', 'Redo');
  check(before > 0 && deleted === 0 && undone === before && await walls() === 0, `Select all, Delete, Undo, Redo from the menu (${before}→${deleted}→${undone}→0)`);
  check(errors.length === 0, 'no page errors', errors.join(' | '));
  await app.close();
}
