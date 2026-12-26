// A small menu: what can be done with something. It opens at a right click on the drawing (itemMenu.js) or under a ⋯ button, and goes
// away with a click elsewhere, Esc, the wheel, or a key that it has no use for itself (that key then does what it always does).
import { canvas } from '../dom.js';
import { esc } from './feedback.js';

let box = null, back = null, from = null, shut = null;   // back: what had the keyboard before, from: the ⋯ it hangs under, shut: the ⋯ whose menu this press has closed
export const popupOpen = () => !!box;
// Is this the drawing: the canvas of the flat views, or the one of the 3D view?
export const onDrawing = t => t === canvas || t.id === 'cv3';
// A click on the drawing that only closes something doesn't draw or select as well: the drawing never hears of it.
export function eat(e) {
  const ends = ['pointerup', 'pointercancel'], up = q => { if (q.pointerId !== e.pointerId) return; q.stopImmediatePropagation(); for (const k of ends) window.removeEventListener(k, up, true); };
  e.stopImmediatePropagation(); e.preventDefault(); for (const k of ends) window.addEventListener(k, up, true);
}

// items: { id, text, key (shown at the right), run, on (true or false: it has a check mark), off (why it can't be used now, in a few words), danger },
// or null for a line. x, y: a spot in the window. Without room below or to the right of it, the menu opens on the other side.
export function openPopup(items, x, y) {
  closePopup(); const L = items.filter((q, i) => q || (items[i - 1] && items.slice(i + 1).some(Boolean))); if (!L.length) return;
  const had = document.activeElement; back = had && had !== document.body && had.matches(':focus-visible') ? had : null;
  box = document.createElement('div'); box.id = 'popup'; box.tabIndex = -1; box.setAttribute('role', 'menu');
  box.innerHTML = L.map((q, i) => (!q ? '<hr>' : `<button data-i="${i}" data-do="${q.id}" role="${'on' in q ? 'menuitemcheckbox' : 'menuitem'}"${'on' in q ? ` aria-checked="${!!q.on}"` : ''}${q.off ? ' disabled' : ''}${q.danger ? ' class="danger"' : ''}><i>${q.on ? '✓' : ''}</i><span>${esc(q.text)}</span><small>${esc(q.off || q.key || '')}</small></button>`)).join('');
  box.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { closePopup(); L[b.dataset.i].run(); } };
  box.oncontextmenu = e => e.preventDefault();
  document.body.append(box);
  const w = box.offsetWidth, h = box.offsetHeight, W = innerWidth - 6, H = innerHeight - 6;
  box.style.left = `${Math.max(6, x + w > W ? Math.min(x, W) - w : x)}px`; box.style.top = `${Math.max(6, y + h <= H ? y : y - h >= 6 ? y - h : H - h)}px`;
  box.focus({ preventScroll: true });
}
// The same under a ⋯ button. Another click on that button only closes it.
export function popupUnder(button, items) {
  if (shut === button) { shut = null; return; }
  const r = button.getBoundingClientRect(); openPopup(items, r.right, r.bottom + 2); if (box) { box.style.left = `${Math.max(6, r.right - box.offsetWidth)}px`; from = button; }
}
export function closePopup() {
  if (!box) return; const had = box.contains(document.activeElement); box.remove();
  if (had && back && back.isConnected) back.focus({ preventScroll: true }); box = back = from = null;
}

export function initPopup() {
  window.addEventListener('pointerdown', e => {
    shut = null; if (!box || box.contains(e.target)) return;
    if (from && from.contains(e.target)) shut = from;
    closePopup(); if (onDrawing(e.target) && e.button === 0) eat(e);
  }, true);
  window.addEventListener('keydown', e => {
    shut = null; if (!box) return;
    const L = [...box.querySelectorAll('button:not(:disabled)')], i = L.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i < 0 ? L.length - 1 : i - 1, Home: 0, End: L.length - 1 }[e.key];
    if (to !== undefined) L[(to + L.length) % L.length]?.focus();
    else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) L[i].click();
    else { closePopup(); if (e.key !== 'Escape' && e.key !== 'Tab') return; }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  for (const k of ['blur', 'resize']) window.addEventListener(k, closePopup);
  window.addEventListener('wheel', e => { if (box && !box.contains(e.target)) closePopup(); }, { capture: true, passive: true });
}
