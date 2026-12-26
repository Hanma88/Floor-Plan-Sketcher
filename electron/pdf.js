// Export PDF, Print and Save image. The page sends a finished page as SVG (or several: svgs) with its paper size;
// a hidden window lays each out on a page of exactly that size, then prints them to PDF or to a printer.
import { BrowserWindow, dialog, session } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { docFolder } from './files.js';
import { handle, mainWin } from './ipc.js';
import { offline } from './offline.js';

const MAX_SVG = 64 * 1024 * 1024;
const safeName = s => String(s || 'Floor plan').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 120) || 'Floor plan';

function checkPage(p) {
  const svgs = p && (p.svgs || [p.svg]);
  const ok = Array.isArray(svgs) && svgs.length > 0 && svgs.length <= 500 && svgs.every(s => typeof s === 'string' && s.startsWith('<svg')) &&
    svgs.reduce((n, s) => n + s.length, 0) < MAX_SVG && [p.widthIn, p.heightIn].every(n => Number.isFinite(n) && n >= 2 && n <= 60);
  if (!ok) throw new Error('Bad page');
  return { ...p, svgs };
}
// Several pages are a hair shorter than the paper, because a page cut off by rounding would add a blank one after it.
const several = (svgs, h) => ({ style: `html,body{height:auto;overflow:visible}div{height:${h - 0.02}in;overflow:hidden;break-after:page}div:last-child{break-after:auto}`, body: svgs.map(s => `<div>${s}</div>`).join('') });
const pageHtml = ({ svgs, widthIn: w, heightIn: h }) => { const m = svgs.length > 1 ? several(svgs, h) : { style: '', body: svgs[0] }; return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>@page{size:${w}in ${h}in;margin:0}html,body{margin:0;padding:0;width:${w}in;height:${h}in;overflow:hidden;background:#fff}svg{display:block}${m.style}</style>
</head><body>${m.body}</body></html>`; };

// Load the page in a hidden window, run fn(webContents), then clean up. The window runs no scripts, stays on its page and has no way out.
async function withPage(page, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-print-'));
  const file = path.join(dir, 'page.html');
  fs.writeFileSync(file, pageHtml(page), 'utf8');
  const ses = session.fromPartition('print'); offline(ses, { file });   // (kept in memory only)
  const w = new BrowserWindow({ show: false, parent: mainWin() || undefined,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, javascript: false, spellcheck: false } });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', e => e.preventDefault());
  try { await w.loadFile(file); return await fn(w.webContents); }
  finally { w.destroy(); fs.rmSync(dir, { recursive: true, force: true }); }
}

export const makePdf = page => withPage(page, wc => wc.printToPDF({
  pageSize: { width: page.widthIn, height: page.heightIn },   // inches
  margins: { top: 0, bottom: 0, left: 0, right: 0 }, printBackground: true, preferCSSPageSize: true,
}));

async function savePdf(page) {
  page = checkPage(page);
  const r = await dialog.showSaveDialog(mainWin(), {
    title: 'Export PDF', defaultPath: path.join(docFolder(), `${safeName(page.suggest)}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (r.canceled || !r.filePath) return null;
  try { fs.writeFileSync(r.filePath, await makePdf(page)); }
  catch (e) { return { error: `Could not save the PDF: ${e.message}` }; }
  return { path: r.filePath, name: path.basename(r.filePath) };
}

function printPage(page) {
  page = checkPage(page);
  return withPage(page, wc => new Promise(resolve => {
    wc.print({ silent: false, printBackground: true, margins: { marginType: 'none' },
      pageSize: { width: Math.round(page.widthIn * 25400), height: Math.round(page.heightIn * 25400) } },   // microns
    (ok, reason) => resolve({ ok, reason: ok ? '' : String(reason || '') }));
  }));
}

async function saveImage(bytes, suggest) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 200 * 1024 * 1024) throw new Error('Bad image');
  const r = await dialog.showSaveDialog(mainWin(), {
    title: 'Save image', defaultPath: path.join(docFolder(), `${safeName(suggest)}.png`),
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  });
  if (r.canceled || !r.filePath) return null;
  try { fs.writeFileSync(r.filePath, bytes); }
  catch (e) { return { error: `Could not save the image: ${e.message}` }; }
  return { path: r.filePath, name: path.basename(r.filePath) };
}

export function initPdf() {
  handle('pdf:save', savePdf);
  handle('pdf:print', printPage);
  handle('image:save', saveImage);
}
