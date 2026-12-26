// The open plan file, unsaved changes, and the File menu commands.
// The plan is autosaved to localStorage on every edit (history.js save()); here we compare it with what was
// last opened or saved to know whether there are unsaved changes.
import { defaults, hist, mode, redoStack, S, set, view, viewStore } from '../state.js';
import { $ } from '../dom.js';
import { after, cancelDrafts, setOnSaved } from '../history.js';
import { setSel } from '../selection.js';
import { fit, setMode } from '../viewport.js';
import { closeModal, esc, openModal, toast } from '../ui/feedback.js';
import { syncSettingsUI } from '../ui/settings.js';
import { openPlanTextModal } from '../ui/fileMenu.js';
import { geometryReady, keptShapes, loadStepData, restoreGeometry, stepDataOf } from '../step/store.js';
import { draw } from '../render/draw.js';
import { forget3D } from '../render/view3d.js';
import { planFrom } from '../planFile.js';

const KEY = 'floorplan-sketcher', APP = 'Floor Plan Sketcher';
const D = () => window.desktop;

let docPath = null, docName = 'Untitled';
let baseline = null;   // the plan as last opened or saved (JSON); null = never saved, always "changed"
let dirty = false;
let busy = false;      // one file command at a time
let opening = false, turn = 0;   // a plan is being opened, and not all of it was drawn yet; how many were opened

export const currentName = () => docName;
export const currentBaseName = () => docName.replace(/\.[^.]+$/, '');

function update() {
  document.title = `${docName}${dirty ? '*' : ''} — ${APP}`;
  D().setDocument(docPath, dirty, opening);
}
let flushT = null;
function onSaved(json) {
  const d = baseline === null || json !== baseline;
  if (d !== dirty || opening) { dirty = d; opening = false; update(); }   // whoever can change something has the plan open
  // Chromium writes localStorage to disk lazily; ask for it soon after edits so crash recovery is current.
  if (dirty) { clearTimeout(flushT); flushT = setTimeout(() => D().flushAutosave(), 800); }
}
function setDoc(path, name, clean) {
  docPath = path; docName = name || 'Untitled';
  baseline = clean ? JSON.stringify(S) : null; dirty = !clean;
  update();
}
// After New or Open, undo must not reach back into the previous plan, and side views fit the new one.
function freshStart() { hist.length = 0; redoStack.length = 0; for (const k in viewStore) delete viewStore[k]; forget3D(); }
// The plan as JSON; an imported STEP model's triangles go in stepData (compressed).
const fileText = () => { const sd = stepDataOf(S.underlay); return JSON.stringify({ format: 'floorplan-sketcher', ...S, ...(sd ? { stepData: sd } : {}) }, null, 2); };

// Makes a plan (from planFrom) the open one. All or nothing: when anything goes wrong on the way, the plan that was open stays as it was, name
// and all, so that Save never puts half a plan into a good file. False then.
async function openPlan(p, { path = null, name }, clean) {
  const was = S, at = { ...view }, now = turn + 1;
  try {
    await D().setDocument(path, !clean, true);   // on record before it is drawn: when the app gets stuck in this plan, the next start knows (askStuck)
    setOnSaved(null); set.S(p.plan); setSel([]); cancelDrafts(); closeModal(); syncSettingsUI(); after(); fit();
  } catch (e) {
    console.warn(e); set.S(was); setSel([]); cancelDrafts(); closeModal(); syncSettingsUI(); after(); set.view(at); draw(); setOnSaved(onSaved); update(); return false;
  }
  turn = now; opening = true; setOnSaved(onSaved); freshStart(); setDoc(path, name, clean);
  const shapes = p.stepData ? loadStepData(p.stepData) : S.underlay ? restoreGeometry() : null;
  Promise.resolve(shapes).then(() => { if (shapes && turn === now) fit(); if (turn === now && opening) { opening = false; update(); } }).catch(e => console.warn(e));
  if (p.gone.length || p.odd.length) tellDamage(p, path && name);
  return true;
}
const DAMAGED = 'is damaged in a way that the app can\'t work with.';
const readPlan = text => { try { return planFrom(text); } catch (e) { console.warn(e); return null; } };
// A plan opened, but not all of it could be read. name: of its file, when it came from one.
function tellDamage({ gone, odd }, name) {
  const all = L => esc(L.length < 2 ? L.join('') : `${L.slice(0, -1).join(', ')} and ${L[L.length - 1]}`);
  openModal(`<h2>Part of this plan could not be read</h2><p>${name ? esc(name) : 'The plan text'} is damaged.${gone.length ? ` This was left out: <b>${all(gone)}</b>.` : ''}${odd.length ? ` Something was wrong in <b>${all(odd)}</b>, and has its usual value now, so check the sizes there.` : ''}</p>
    ${name ? '<p class="muted">The file stays as it is until you save. <b>File &gt; Older versions…</b> may still have the plan as it was before.</p>' : ''}<div class="btnrow"><button class="primary" id="mClose">OK</button></div>`);
  $('#mClose').onclick = closeModal;
}

export function showError(title, msg) {
  openModal(`<h2>${esc(title)}</h2><p class="muted">${esc(msg)}</p><div class="btnrow"><button class="primary" id="mClose">OK</button></div>`);
  $('#mClose').onclick = closeModal;
}

// Save / Don't save / Cancel when there are unsaved changes. True means go ahead.
async function confirmDiscard() {
  if (!dirty) return true;
  const a = await D().askSave(docName);
  if (a === 'save') return doSave(false);
  return a === 'discard';
}
async function doSave(as) {
  await geometryReady();   // right after opening, the model's shapes are still being read, and the file would be saved without them
  const r = await D().saveFile(fileText(), { as, suggest: currentBaseName() });
  if (!r) return false;
  if (r.error) { showError('Could not save the plan', r.error); return false; }
  setDoc(r.path, r.name, true);
  toast(r.notKept ? `Saved ${r.name}, but the version before it could not be kept` : `Saved ${r.name}`);
  return true;
}
async function openText(r) {
  const p = readPlan(r.text); if (!p) { showError('Could not open the plan', `${r.name} is not a floor plan file.`); return false; }
  if (!await openPlan(p, r, true)) { showError('Could not open the plan', `${r.name} ${DAMAGED} The plan you had open is still here, and no file was changed.`); return false; }
  toast(`Opened ${r.name}`);
  return true;
}
async function openPath(p) {
  if (!await confirmDiscard()) return;
  const r = await D().readFile(p);
  if (r && r.error) { showError('Could not open the plan', `${p.split(/[\\/]/).pop()}: ${r.error}`); return; }
  if (r) await openText(r);
}
// Pasted plan text opens as a new, unsaved plan, so it can never overwrite the file that was open.
async function openPasted(text) {
  const p = readPlan(text); if (!p) { toast('That text is not a saved plan'); return; }
  if (!await confirmDiscard()) return;
  if (await openPlan(p, { name: 'Untitled' }, false)) toast('Plan opened'); else showError('Could not open the plan', `That text ${DAMAGED}`);
}

function blank() {
  turn++; opening = false;
  const d = defaults();
  set.S({ ...d, settings: { ...S.settings } });   // a new plan keeps the current settings
  setSel([]); cancelDrafts(); closeModal(); syncSettingsUI(); after(); fit();
}

const commands = {
  async new() {
    if (!await confirmDiscard()) return;
    blank(); freshStart();
    setDoc(null, 'Untitled', true);
  },
  // The example (Help menu) is a plan of its own: it never lands in the one that is open.
  async example() {
    if (!await confirmDiscard()) return;
    if (mode !== 'plan') setMode('plan');
    blank(); $('#exampleBtn').click(); freshStart();
    setDoc(null, 'Untitled', true);
  },
  async open() {
    if (!await confirmDiscard()) return;
    const r = await D().openDialog();
    if (r && r.error) { showError('Could not open the plan', r.error); return; }
    if (r) await openText(r);
  },
  openPath,
  // An older version opens as unsaved changes to its plan, so nothing is replaced until the user saves.
  async openVersion({ key, id }) {
    const r = await D().readVersion(key, id);   // before asking to save: that could be the save that drops this version
    const p = r.error ? null : readPlan(r.text); if (!p) { showError('Could not open that version', r.error || 'It is damaged.'); return; }
    if (!await confirmDiscard()) return;
    if (await openPlan(p, r, false)) toast(`Opened an older version of ${r.name}. Save to go back to it`); else showError('Could not open that version', 'It is damaged.');
  },
  save: () => doSave(false),
  saveAs: () => doSave(true),
  async copyPlanText() {
    try { await navigator.clipboard.writeText(JSON.stringify(S)); toast('Plan text copied'); }
    catch (e) { openPlanTextModal(openPasted); }
  },
  pastePlanText() { openPlanTextModal(openPasted); },
  async close() {
    if (opening) { opening = false; update(); }   // the plan isn't all there yet, but the app isn't stuck in it either
    if (await confirmDiscard()) D().closeWindow();
  },
};
export const isFileCommand = name => Object.hasOwn(commands, name);
let later = null, leave = false;   // while the app was still starting: a file was double-clicked, the window was closed
export async function runFileCommand(name, arg) {
  if (busy) { if (name === 'openPath') later = arg; if (name === 'close') leave = true; return; }
  busy = true;
  try { await commands[name](arg); } finally { busy = false; }
}

// Asks what to do when the last plan can't simply be opened again: the app stopped while it was opening it (stuck), or it can't be opened now.
// Nothing is thrown away until that is answered. mine: the changes that weren't saved, when there are any. Returns 'again' or 'back' (to the
// file as it was saved, or without one, or when it is the file itself, to an empty plan).
function askStuck({ path, name }, mine, stuck) {
  const n = `<b>${esc(name)}</b>`, file = mine && path, back = file ? 'Open it as it was saved' : 'Start with an empty plan';
  return new Promise(done => {
    openModal(`<h2>${stuck ? 'Your last plan did not finish opening' : 'Your last plan could not be opened'}</h2>
      <p>${stuck ? `The app was closed, or stopped working, while it was still opening ${n}. So it has not opened it again by itself.` : `${n} ${DAMAGED}`}
      ${mine ? `The changes you hadn't saved are still here. ${file ? 'Opening it as it was saved' : 'Starting with an empty plan'} drops them, unless you save them as a file first.` : 'The file is as you saved it.'}</p>
      <div class="btnrow">${stuck ? '<button class="primary" id="skAgain">Try again</button>' : ''}${mine ? '<button class="plain" id="skKeep">Save the changes as a file…</button>' : ''}<button class="plain" id="skBack">${back}</button></div>`);
    const box = $('#modal'), end = v => { box.classList.remove('busy'); closeModal(); done(v); }; box.classList.add('busy');   // only its buttons close it
    if (stuck) $('#skAgain').onclick = () => end('again');
    $('#skBack').onclick = () => end('back');
    if (mine) $('#skKeep').onclick = async () => {
      let text = mine; try { const o = JSON.parse(mine), sd = await keptShapes(o.underlay); text = JSON.stringify({ format: 'floorplan-sketcher', ...o, ...(sd ? { stepData: sd } : {}) }, null, 2); } catch (e) { /* as it is */ }
      const r = await D().saveFile(text, { as: true, apart: true, suggest: `${name.replace(/\.[^.]+$/, '')} (unsaved changes)` }); if (r) toast(r.error || `Saved ${r.name}`);
    };
  });
}
// Startup: bring back unsaved work from last time, or open the last plan (or the one that was double-clicked), or start with an empty one.
// boot() starts the app with an empty plan, and the rest is opened like any other.
export async function startDesktop(boot) {
  let st = { mode: 'blank' }, mine = null, sorry = '';
  try { st = await D().startup(); } catch (e) { /* an empty plan */ }
  try { mine = st.dirty ? localStorage.getItem(KEY) : null; } catch (e) { /* ignore */ }
  boot(); setOnSaved(onSaved);
  busy = true; leave = false; later = st.openAfter || null;   // the menus wait until it is clear what to show
  try {
    let how = st.mode;   // 'recover': with what wasn't saved, 'file': as it was saved, 'open': the same, and it was read already, '': done
    if (how === 'stuck') how = await askStuck(st, mine, true) === 'again' ? (st.dirty ? 'recover' : 'file') : mine && st.path ? 'file' : 'blank';
    if (how === 'recover') {
      const p = mine && readPlan(mine);
      if (p && await openPlan(p, st, false)) { how = ''; toast("Restored the changes you hadn't saved last time"); }
      else { if (p) await askStuck(st, mine, false); else sorry = "The changes you hadn't saved last time could not be read."; how = st.path ? 'file' : 'blank'; }
    }
    if (how === 'file') { const r = await D().readFile(st.path); Object.assign(st, r); how = 'open'; if (r.error) { st.error = `Could not reopen ${st.name}: ${r.error}`; how = 'blank'; } }
    if (how === 'open') { const p = readPlan(st.text); if (!p || !await openPlan(p, st, true)) { st.error = `${st.name} ${p ? DAMAGED : 'is not a floor plan file.'}`; how = 'blank'; } }
    if (how === 'blank') { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } setDoc(null, 'Untitled', true); }
  } finally { busy = false; }
  if (sorry || st.error) showError(sorry ? 'Your last changes are gone' : 'Could not reopen the plan', [sorry, st.error || (sorry && docPath ? `This is ${docName} as it was saved.` : '')].filter(Boolean).join(' '));
  restoreGeometry();   // clears out stored models that no plan uses
  if (leave) runFileCommand('close'); else if (later) runFileCommand('openPath', later);
}
