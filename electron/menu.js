// The window's menu bar. Each item sends a command name to the page (see src/desktop/bridge.js).
// Shortcuts the page already handles itself (Ctrl+Z, Delete, V, W, ...) are only shown in the menu
// (registerAccelerator: false), so the page keeps handling them and they
// still work normally inside text boxes. New shortcuts (Ctrl+N, Ctrl+O, Ctrl+S, ...) belong to the menu.
// Layout and Imported have no menu: a click on one opens a panel in the page (src/ui/drops.js), because a menu can't hold numbers to type.
import { Menu } from 'electron';
import { clearRecent, recentFiles } from './files.js';

let opts = null;

export function installMenu(o) { opts = o; rebuildMenu(); }

export function rebuildMenu() {
  const { send, isDev, about, help, drop, changed } = opts;
  const item = (label, name, arg, accel, own = false) => ({ label, click: () => send(name, arg),
    ...(accel ? { accelerator: accel, registerAccelerator: own } : {}) });
  const cmd = (label, name, arg, accel) => item(label, name, arg, accel, false);   // the page handles the key
  const own = (label, name, accel) => item(label, name, null, accel, true);       // the menu handles the key
  const recent = recentFiles();
  const template = [
    { label: '&File', submenu: [
      own('&New', 'new', 'Ctrl+N'),
      own('&Open…', 'open', 'Ctrl+O'),
      { label: 'Open &recent', submenu: recent.length ? [
        ...recent.map((p, i) => ({ label: `${i < 9 ? '&' + (i + 1) : i + 1}  ${p.replace(/&/g, '&&')}`, click: () => send('openPath', p) })),
        { type: 'separator' },
        { label: '&Clear recent list', click: clearRecent },
      ] : [{ label: 'No recent plans', enabled: false }] },
      { type: 'separator' },
      own('&Save', 'save', 'Ctrl+S'),
      own('Save &as…', 'saveAs', 'Ctrl+Shift+S'),
      own('Older &versions…', 'versions'),
      { type: 'separator' },
      own('Export &image…', 'exportImage'),
      own('Export P&DF…', 'exportPdf'),
      own('Pr&int…', 'print', 'Ctrl+P'),
      own('Item &list…', 'itemList'),
      own('&Wire list…', 'wireList'),
      own('Wat&er parts list…', 'waterList'),
      own('Wei&ght list…', 'weightList'),
      { type: 'separator' },
      own('&Copy plan text', 'copyPlanText'),
      own('&Paste plan text…', 'pastePlanText'),
      { type: 'separator' },
      own('Import S&TEP…', 'importStep'),
      { type: 'separator' },
      { label: 'E&xit', role: 'quit' },
    ] },
    { label: '&Edit', submenu: [
      cmd('&Undo', 'undo', null, 'Ctrl+Z'),
      cmd('&Redo', 'redo', null, 'Ctrl+Y'),
      { type: 'separator' },
      { label: 'Cu&t', role: 'cut', registerAccelerator: false },
      { label: '&Copy', role: 'copy', registerAccelerator: false },
      { label: '&Paste', role: 'paste', registerAccelerator: false },
      cmd('Dupl&icate', 'duplicate', null, 'Ctrl+D'),
      cmd('Place at a di&stance…', 'place', null, 'M'),
      { type: 'separator' },
      cmd('Select &all items', 'selectAll', null, 'Ctrl+A'),
      cmd('&Delete selected', 'delete', null, 'Delete'),
    ] },
    { label: '&Tools', submenu: [
      cmd('&Select', 'tool', 'select', 'V'),
      cmd('&Wall', 'tool', 'wall', 'W'),
      cmd('D&oor', 'tool', 'door'),
      cmd('W&indow', 'tool', 'window'),
      cmd('&Box', 'tool', 'box'),
      cmd('&Measure', 'tool', 'dim', 'D'),
      cmd('&Text', 'tool', 'label', 'T'),
      cmd('&Fill', 'tool', 'fill', 'B'),
      cmd('Wi&ring', 'tool', 'wire', 'E'),
      cmd('W&ater', 'tool', 'pipe', 'P'),
      cmd('&Pan', 'tool', 'pan', 'H'),
    ] },
    { label: '&View', submenu: [
      cmd('&Plan', 'view', 'plan'),
      cmd('&Front', 'view', 'front'),
      cmd('&Back', 'view', 'back'),
      cmd('&Left', 'view', 'left'),
      cmd('&Right', 'view', 'right'),
      cmd('&Top', 'view', 'top'),
      cmd('Botto&m', 'view', 'bottom'),
      cmd('&3D', 'view', '3d'),
      cmd('&Which side is which?', 'sides'),
      { type: 'separator' },
      cmd('Zoom &in', 'zoomIn', null, 'Plus'),
      cmd('Zoom &out', 'zoomOut', null, '-'),
      cmd('&Fit drawing to window', 'fit'),
      { type: 'separator' },
      { label: 'Full &screen', role: 'togglefullscreen' },
      ...(isDev ? [{ type: 'separator' }, { label: 'Reload', role: 'reload' }, { label: 'Developer tools', role: 'toggleDevTools' }] : []),
    ] },
    { label: '&Layout', click: () => drop('layout') },
    { label: '&Imported', click: () => drop('imported') },
    { label: '&Help', submenu: [
      { label: '&How to use', accelerator: 'F1', click: help },
      cmd('Load an &example', 'example'),
      { type: 'separator' },
      { label: '&About Floor Plan Sketcher', click: about },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template)); changed();
}
