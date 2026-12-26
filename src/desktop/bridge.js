// Runs the commands of the window's menu bar (sent by electron/menu.js), and those of the toolbar's file buttons.
import { $ } from '../dom.js';
import { isFileCommand, runFileCommand } from './document.js';
import { openItemList } from './itemList.js';
import { openWaterList } from './waterList.js';
import { openWeightList } from './weightList.js';
import { openWireList } from './wireList.js';
import { openImageDialog, openPrintDialog } from './print.js';
import { openVersions } from './versions.js';
import { importStep } from '../step/importer.js';
import { openSidePicker } from '../ui/sidePicker.js';
import { closeDrop, toggleDrop } from '../ui/drops.js';

// Menu items that mirror a keyboard shortcut replay that key, so the menu and the keyboard
// behave exactly the same (including being ignored while a dialog is open).
const KEYS = { undo: { key: 'z', ctrlKey: true }, redo: { key: 'y', ctrlKey: true },
  selectAll: { key: 'a', ctrlKey: true }, duplicate: { key: 'd', ctrlKey: true }, place: { key: 'm' }, delete: { key: 'Delete' } };

export function runCommand(name, arg) {
  if (name !== 'drop') closeDrop();
  if ($('#modal').classList.contains('busy') && name !== 'close' && name !== 'openPath') return;   // something waits for an answer, or is being imported
  if (isFileCommand(name)) { runFileCommand(name, arg); return; }
  if (KEYS[name]) { window.dispatchEvent(new KeyboardEvent('keydown', { ...KEYS[name], bubbles: true, cancelable: true })); return; }
  switch (name) {
    case 'exportImage': openImageDialog(); break;
    case 'importStep': importStep(); break;
    case 'exportPdf': openPrintDialog('pdf'); break;
    case 'print': openPrintDialog('print'); break;
    case 'itemList': openItemList(); break;
    case 'wireList': openWireList(); break;
    case 'waterList': openWaterList(); break;
    case 'weightList': openWeightList(); break;
    case 'versions': openVersions(); break;
    case 'tool': $(`#tools button[data-tool="${arg}"]`)?.click(); break;
    case 'view': $(`#views button[data-side="${arg}"]`)?.click(); break;
    case 'sides': openSidePicker(); break;
    case 'zoomIn': $('#zoomIn').click(); break;
    case 'zoomOut': $('#zoomOut').click(); break;
    case 'fit': $('#fitBtn').click(); break;
    case 'drop': toggleDrop(arg.name, arg.x); break;
  }
}

export function initDesktop() {
  for (const [id, cmd] of [['openBtn', 'open'], ['saveBtn', 'save'], ['imgBtn', 'exportImage'], ['pdfBtn', 'exportPdf'], ['listBtn', 'itemList']]) $(`#${id}`).onclick = () => runCommand(cmd);
  window.desktop.onCommand(runCommand);
}
