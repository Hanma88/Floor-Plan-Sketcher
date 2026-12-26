// Request handlers the page can call (through preload.cjs). Every call is checked: it must come
// from the app's own page in the main window.
import { ipcMain } from 'electron';

// URL.origin is "null" for custom schemes such as app://, so compare scheme and host instead.
export const originOf = u => { const x = new URL(u); return `${x.protocol}//${x.host}`; };

let origin = '', getWindow = () => null;
export function initIpc(o) { origin = o.origin; getWindow = o.getWindow; }
export const mainWin = () => getWindow();

export function handle(name, fn) {
  ipcMain.handle(name, (e, ...a) => {
    let ok = false; try { ok = originOf(e.senderFrame.url) === origin; } catch { /* no frame */ }
    if (!ok || e.sender.id !== getWindow()?.webContents.id) throw new Error('Not allowed');
    return fn(...a);
  });
}
