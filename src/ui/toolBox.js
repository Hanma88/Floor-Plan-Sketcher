// The small box over the drawing while the Fill or the Text tool is on: the color, and what gets filled or how big the letters are.
// The choices are settings of the plan (fillColor, fillMode, textSize, textColor), and count for what is filled or written next.
import { S, tool } from '../state.js';
import { $, wrap } from '../dom.js';
import { save } from '../history.js';
import { refreshHover, setTool } from '../input/tools.js';
import { draw } from '../render/draw.js';
import { esc } from './feedback.js';

const SWATCHES = ['#3b82f6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7', '#14b8a6', '#ec4899', '#94a3b8', '#a16207'];
const SIZES = [[11, 'Small'], [14, 'Medium'], [18, 'Large'], [26, 'XL']], FILLS = [['area', 'Whole room', 'A closed room at a time'], ['cell', 'One square', 'One square of the grid at a time']];
// The color that new text gets: 'auto' (light on the dark screen, dark on paper), or its own. ('fill', from older plans: the color of the Fill tool.)
export const textColor = () => { const { textColor: t, fillColor: f } = S.settings, c = t === 'fill' ? f : t; return /^#[0-9a-f]{6}$/i.test(c) ? c : 'auto'; };

export function syncToolBox() {
  let box = $('#toolBox'); const fill = tool === 'fill', st = S.settings; if (!fill && tool !== 'label') { if (box) box.style.display = 'none'; return; }
  if (!box) { box = document.createElement('div'); box.id = 'toolBox'; wrap.insertBefore(box, $('#hint')); }
  const now = fill ? st.fillColor : textColor(), own = /^#/.test(now) && !SWATCHES.includes(now), chip = (what, k, text, on, title = '') => `<button class="plain${on ? ' on' : ''}" data-${what}="${k}"${title ? ` title="${title}"` : ''}>${text}</button>`;
  box.style.display = 'block';
  box.innerHTML = `<div class="partHead"><b>${fill ? 'Fill' : 'Text'}</b><button class="plain" id="tbDone">Done</button></div>
    ${fill ? '' : `<p>Size</p><div class="chips four">${SIZES.map(([v, n]) => chip('size', v, n, v === st.textSize)).join('')}</div>`}
    <p>Color</p>${fill ? '' : `<div class="chips">${chip('c', 'auto', 'Automatic', now === 'auto', 'Light on the screen, dark on paper')}</div>`}
    <div class="swatches">${SWATCHES.map(c => `<button class="sw${c === now ? ' on' : ''}" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}<input type="color" class="sw${own ? ' on' : ''}" id="tbOwn" value="${own ? esc(now) : '#ffffff'}" title="Another color">${fill ? `<button class="sw none${now === 'none' ? ' on' : ''}" data-c="none" title="Eraser: takes a color away"></button>` : ''}</div>
    ${fill ? `<p>Fills</p><div class="chips two">${FILLS.map(([k, n, t]) => chip('fills', k, n, k === st.fillMode, t)).join('')}</div>` : ''}`;
  const color = c => { S.settings[fill ? 'fillColor' : 'textColor'] = c; save(); }, change = f => { f(); syncToolBox(); refreshHover(); draw(); };
  $('#tbDone').onclick = () => setTool('select');
  box.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => change(() => color(b.dataset.c)); });
  box.querySelectorAll('[data-size]').forEach(b => { b.onclick = () => change(() => { S.settings.textSize = +b.dataset.size; save(); }); });
  box.querySelectorAll('[data-fills]').forEach(b => { b.onclick = () => change(() => { S.settings.fillMode = b.dataset.fills; save(); }); });
  // The color window stays open while colors are tried out, so the box isn't filled again meanwhile. The color it shows counts from the click on.
  const own1 = e => { color(e.target.value); box.querySelectorAll('[data-c]').forEach(b => b.classList.remove('on')); e.target.classList.add('on'); };
  $('#tbOwn').addEventListener('click', own1); $('#tbOwn').addEventListener('input', own1);
}
