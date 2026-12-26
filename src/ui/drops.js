// "Layout" and "Imported": panels that hang from the menu bar of the window. A real menu can't hold numbers to type and closes after every
// click. These stay open while things are ticked and typed in them, until ✕, Esc or a click somewhere else. What is in them:
// ui/settings.js and step/panel.js.
import { $ } from '../dom.js';
import { renderStepPanel } from '../step/panel.js';
import { eat, onDrawing } from './popup.js';
import { syncSettingsUI } from './settings.js';

const NAMES = { layout: [141, 48], imported: [189, 64] };   // where each panel starts so that it hangs under its name in the menu bar, and how wide the name is
let now = null;
const panel = name => $(`#${name}Drop`), busy = () => $('#modal').style.display === 'flex';
export const dropOpen = () => now;

// at: where the pointer is in the menu bar (null when it was the keyboard).
export function toggleDrop(name, at) {
  const was = now; closeDrop(); if (was === name || busy()) return;
  const el = panel(name), [x, w] = NAMES[name]; now = name; renderStepPanel(); el.classList.add('open');
  const left = Number.isFinite(at) && (at < x - 4 || at > x + w + 14) ? at - 24 : x;   // the menu bar can have other fonts than usual
  el.style.left = `${Math.max(0, Math.min(left, innerWidth - el.offsetWidth - 6))}px`;
  el.scrollTop = 0; el.focus({ preventScroll: true });
}
// undo: a number that is only half typed doesn't count (Esc). Otherwise it does, as after a click anywhere else.
export function closeDrop(undo = false) {
  if (!now) return false; const el = panel(now), typed = el.contains(document.activeElement);
  if (typed && undo) { syncSettingsUI(); renderStepPanel(); }
  if (typed) document.activeElement.blur();
  now = null; el.classList.remove('open'); return true;
}

export function initDrops() {
  document.querySelectorAll('.drop .shut').forEach(b => { b.onclick = () => closeDrop(); });
  window.addEventListener('pointerdown', e => {
    if (!now || e.target.closest?.('.drop, #popup, #modal')) return;
    const over = onDrawing(e.target); if (over && e.button) return;   // looking around in 3D: it stays open
    closeDrop(); if (over) eat(e);
  }, true);
  window.addEventListener('keydown', e => { if (!now || e.key !== 'Escape' || busy()) return; closeDrop(true); e.preventDefault(); e.stopImmediatePropagation(); }, true);
}
