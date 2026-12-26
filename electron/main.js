// Electron main process: one window, the app:// protocol that serves the built files, menus,
// and closing safely when there are unsaved changes.
import { app, BrowserWindow, dialog, protocol, screen, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allowPath, closedCleanly, doc, fileFromArgv, initFiles, setStartupFile } from './files.js';
import { keepBare, showHelp } from './help.js';
import { initIpc, originOf } from './ipc.js';
import { installMenu, rebuildMenu } from './menu.js';
import { offline } from './offline.js';
import { initPdf } from './pdf.js';
import { initStep } from './step.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const distDir = path.join(root, 'dist');
// The installed app takes only the plan to open from whoever starts it. Switches that make Electron listen to other programs don't count
// there (on Windows they can start with --, - or /), nor does the address of other pages, which scripts/dev.mjs gives it while it is being
// developed. (The rest is in "electronFuses" in package.json: it can't be started as plain Node.js or with a debugger. tests/packed.mjs tries.)
if (app.isPackaged) for (const a of process.argv.slice(1)) { const s = /^(?:--|-|\/)([^=]+)/.exec(a); if (s) app.commandLine.removeSwitch(s[1].toLowerCase()); }
const DEV_URL = (!app.isPackaged && process.env.VITE_DEV_SERVER_URL) || '';
const APP_URL = 'app://floorplan/index.html', HELP_URL = DEV_URL ? new URL('help.html', DEV_URL).href : 'app://floorplan/help.html';
const ORIGIN = originOf(DEV_URL || 'app://floorplan/');
export const APP_NAME = 'Floor Plan Sketcher';

// Tests point userData at a temporary folder so they never touch real settings or recent files.
// It must be set before the single-instance lock, which is kept per userData folder.
if (process.env.FPS_USER_DATA) app.setPath('userData', process.env.FPS_USER_DATA);
app.setName(APP_NAME);
app.setAppUserModelId('local.floorplan-sketcher');

// One window, one app: opening a plan from Explorer while the app runs hands it to the running app.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    const f = fileFromArgv(argv);
    if (f) { allowPath(f); send('openPath', f); }
  });
  setStartupFile(fileFromArgv(process.argv));
}

// app:// must be registered as a standard, secure scheme before the app is ready, so pages
// loaded from it get a normal origin (localStorage, module scripts, fetch all work as on http).
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

async function serveApp(req) {
  const u = new URL(req.url);
  if (u.host !== 'floorplan') return new Response('Not found', { status: 404 });
  let rel = decodeURIComponent(u.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(distDir, rel));
  if (!file.startsWith(distDir + path.sep)) return new Response('Not found', { status: 404 });
  let data;
  try { data = await fs.promises.readFile(file); } catch { return new Response('Not found', { status: 404 }); }
  const ext = path.extname(file).toLowerCase();
  const headers = new Headers({ 'Content-Type': MIME[ext] || 'application/octet-stream' });
  if (ext === '.html') headers.set('Content-Security-Policy', CSP);
  return new Response(data, { status: 200, headers });
}

// ---- window position and size, remembered between runs ----
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadWindowState() {
  const def = { width: 1400, height: 900, maximized: false };
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if (!(s.width >= 400 && s.height >= 300)) return def;
    // Ignore a saved position that is no longer on any screen (monitor unplugged, resolution changed).
    if (Number.isFinite(s.x) && Number.isFinite(s.y)) {
      const visible = screen.getAllDisplays().some(d => {
        const a = d.workArea;
        return s.x < a.x + a.width - 50 && s.x + s.width > a.x + 50 && s.y >= a.y - 10 && s.y < a.y + a.height - 50;
      });
      if (!visible) { delete s.x; delete s.y; }
    }
    return { ...def, ...s };
  } catch { return def; }
}
function saveWindowState(win) {
  try {
    const b = win.getNormalBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() }));
  } catch { /* not important */ }
}

export let mainWindow = null;
export const send = (cmd, arg) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('cmd', cmd, arg); };
let allowClose = false, gone = false;   // closing was agreed on; the page crashed, or doesn't answer
const devIcon = path.join(root, 'build', 'icon.png'), icon = !app.isPackaged && fs.existsSync(devIcon) ? devIcon : undefined;

function createWindow() {
  const st = loadWindowState();
  const win = new BrowserWindow({
    x: st.x, y: st.y, width: st.width, height: st.height, minWidth: 720, minHeight: 480,
    show: false, backgroundColor: '#0f1115', title: APP_NAME,
    icon,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  mainWindow = win;
  // Automated tests keep the window hidden, so a real mouse or keyboard can't interfere with them.
  if (!process.env.FPS_TEST_HIDDEN) {
    if (st.maximized) win.maximize();
    win.once('ready-to-show', () => win.show());
  }

  // The page may never open other windows or go anywhere else. There are no web links in it.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { let o = ''; try { o = originOf(url); } catch { /* bad URL */ } if (o !== ORIGIN) e.preventDefault(); });

  // With unsaved changes, closing asks the page, which asks Save / Don't save / Cancel and then
  // calls closeWindow(). If the page has crashed or hung, closing is never blocked, and nobody was
  // asked: then the changes stay on record as unsaved, and the next start brings them back.
  // While a plan is still being opened, the page may be stuck in it. If it doesn't answer within two
  // seconds it is, and stays on record as such: the next start asks before it opens that plan again.
  let wait = null;
  win.on('close', e => {
    if ((doc.dirty || doc.opening) && !allowClose && !gone) {
      e.preventDefault(); send('close');
      if (doc.opening && !wait) wait = setTimeout(() => { wait = null; if (doc.opening && !win.isDestroyed()) { gone = true; win.close(); } }, 2000);
      return;
    }
    if (!gone) closedCleanly();
    saveWindowState(win);
  });
  win.webContents.on('render-process-gone', () => { gone = true; });
  win.on('unresponsive', () => { gone = true; });
  win.on('responsive', () => { gone = false; });
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  win.loadURL(DEV_URL || APP_URL);
  return win;
}

app.whenReady().then(() => {
  if (!gotLock) return;
  protocol.handle('app', serveApp);
  // Deny every permission request (camera, notifications, ...) except writing to the clipboard.
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => perm === 'clipboard-sanitized-write');
  offline(session.defaultSession, { dev: DEV_URL });
  initIpc({ origin: ORIGIN, getWindow: () => mainWindow });
  initFiles({ recentChanged: rebuildMenu, closeWindow: () => { allowClose = true; mainWindow?.close(); } });
  initPdf();
  initStep();
  installMenu({ send, isDev: !app.isPackaged, about: showAbout, help: openHelp, drop, changed: keepBare });
  createWindow();
});

// Make sure the autosaved plan (localStorage) is on disk before the app exits.
app.on('before-quit', () => { session.defaultSession.flushStorageData(); });
app.on('window-all-closed', () => app.quit());

const openHelp = () => { if (mainWindow) showHelp({ parent: mainWindow, url: HELP_URL, icon, name: APP_NAME }); };
// Layout and Imported in the menu bar open a panel of the page right under their name, so the page gets to know where the pointer is. With
// the keyboard (Alt+L, Alt+I) it can be anywhere, and that is no help. (Electron calls every click on a name without a menu a key.)
function drop(name) {
  if (!mainWindow) return;
  const p = screen.getCursorScreenPoint(), b = mainWindow.getContentBounds(), up = b.y - p.y;
  send('drop', { name, x: up > 0 && up < 40 && p.x >= b.x && p.x < b.x + b.width ? p.x - b.x : null });
}
// What others made that is in the app, and the licenses it is under. The installer puts the file next to the program ("extraFiles" in package.json).
const LICENSES = path.join(app.isPackaged ? path.dirname(process.execPath) : root, 'THIRD-PARTY-LICENSES.txt');
async function showAbout() {
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'info', title: `About ${APP_NAME}`, message: APP_NAME, buttons: ['OK', 'Licenses'], defaultId: 0, cancelId: 0, noLink: true,
    detail: `Version ${app.getVersion()}\n\nFree to use and to change, without any warranty (MIT license).\n\nIt contains software by others: Open CASCADE Technology and occt-import-js (LGPL 2.1), three.js (MIT), and Electron ${process.versions.electron} with Chromium ${process.versions.chrome}.`,
  });
  if (response === 1) shell.openPath(LICENSES);
}
