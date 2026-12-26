// The only desktop functions the page can call. It runs sandboxed: no Node, no file access.
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('desktop', {
  // Menu commands and requests from the app: cb(name, arg)
  onCommand: cb => { ipcRenderer.on('cmd', (_e, name, arg) => cb(name, arg)); },
  // Files. Results are { path, name, text } / { path, name } / { error } / null when canceled.
  startup: () => call('file:startup'),
  openDialog: () => call('file:open-dialog'),
  readFile: path => call('file:read', path),
  saveFile: (text, opts) => call('file:save', text, opts),
  // Older versions, kept at each save: [{ key, path, name, folder, current, versions: [{ id, time, boxes, walls }] }], and one of them.
  listVersions: () => call('file:versions'),
  readVersion: (key, id) => call('file:read-version', key, id),
  setDocument: (path, dirty, opening) => call('file:set-doc', { path, dirty, opening }),
  askSave: name => call('file:ask-save', name),
  closeWindow: () => call('file:close-window'),
  flushAutosave: () => call('file:flush'),
  // Output. page = { svg, widthIn, heightIn, suggest }; image = PNG bytes (Uint8Array).
  savePdf: page => call('pdf:save', page),
  printPage: page => call('pdf:print', page),
  saveImage: (bytes, suggest) => call('image:save', bytes, suggest),
  // STEP import. stepOpenDialog() -> [{ path, name, size, date }] | null; stepScan(path) -> tree;
  // stepMesh({ key, nodes, defeature, deflection }) -> { parts, inst }; progress arrives through onStepProgress.
  stepOpenDialog: () => call('step:open-dialog'),
  stepScan: path => call('step:scan', path),
  stepMesh: req => call('step:mesh', req),
  stepCancel: () => call('step:cancel'),
  stepFinish: () => call('step:finish'),
  onStepProgress: cb => { ipcRenderer.on('step:progress', (_e, p) => cb(p)); },
});
