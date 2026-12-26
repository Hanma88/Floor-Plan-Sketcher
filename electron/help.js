// The help, in a window of its own that stays in front of the app, so that it can be read while something is tried out. It is a page
// without any access: no preload, no menu, and it can't go anywhere else. It closes with the app.
import { app, BrowserWindow } from 'electron';

let win = null, last = null;   // last: where it was put, until the app is closed

export function showHelp({ parent, url, icon, name }) {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); return; }
  const b = parent.getContentBounds(), w = Math.min(900, b.width - 40), h = Math.min(640, b.height - 40);
  // Beside the right side of the app, where it covers the least of the drawing.
  win = new BrowserWindow({ x: Math.max(b.x + 20, b.x + b.width - 300 - w - 24), y: b.y + Math.min(70, b.height - h - 20), width: w, height: h, ...last, minWidth: 460, minHeight: 300,
    parent, show: false, backgroundColor: '#0f1115', title: `Help — ${name}`, icon, minimizable: false, fullscreenable: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  const own = win; own.removeMenu();
  if (!process.env.FPS_TEST_HIDDEN) own.once('ready-to-show', () => own.show());
  own.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  own.webContents.on('will-navigate', e => e.preventDefault());
  for (const e of ['move', 'resize']) own.on(e, () => { if (!own.isDestroyed()) last = own.getNormalBounds(); });   // (when Esc closes it there is no "close")
  own.on('closed', () => { if (win === own) win = null; });
  own.loadURL(url);
}
// Setting the menu bar again gives one to every window.
export function keepBare() { if (win && !win.isDestroyed()) win.removeMenu(); }
app.on('before-quit', () => { last = null; });
