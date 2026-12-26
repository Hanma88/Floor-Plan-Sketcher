// The help in a window of its own (help.html, opened by electron/help.js): the chapters at the left, their topics at the right, and a search
// through all of them. The page has no access to the app or the plan.
import { CHAPTERS } from './topics.js';
import { find, norm, topics } from './search.js';

const $ = s => document.querySelector(s), field = $('#find'), list = $('#topics'), all = topics(CHAPTERS);
let open = 0, only = -1;   // the chapter that is open, and during a search the one that the hits are narrowed to (-1: all of them)
const el = (tag, name, ...inside) => { const n = document.createElement(tag); if (name) n.className = name; n.append(...inside); return n; };

const buttons = CHAPTERS.map(([name], c) => {
  const b = el('button', '', el('span', '', name), el('i', ''));
  b.onclick = () => { const narrow = b.classList.contains('has'); only = narrow && only !== c ? c : -1; open = c; if (!narrow) field.value = ''; show(); };
  $('#chapters').append(b); return b;
});
// Puts a mark around what was searched for.
function light(node, what) {
  const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), parts = []; while (walk.nextNode()) parts.push(walk.currentNode);
  for (const p of parts) { const s = p.data, out = []; let i = 0; for (const m of norm(s).matchAll(what)) { out.push(s.slice(i, m.index), el('mark', '', s.slice(m.index, i = m.index + m[0].length))); } if (i) p.replaceWith(...out, s.slice(i)); }
}
function card(t, mark) {
  const title = el('h2', '', t.title), text = el('p'), where = t.at ? `in ${t.at}` : mark ? t.name : ''; text.innerHTML = t.html;   // our own texts, from topics.js
  if (mark) { light(title, mark); light(text, mark); } return el('article', 'topic', el('div', 'head', title, el('span', '', where)), text);
}
function show() {
  const q = field.value.trim(), r = q ? find(all, q) : null, L = r ? r.hits.filter(t => only < 0 || t.chapter === only) : all.filter(t => t.chapter === open);
  buttons.forEach((b, c) => {
    const n = r ? r.hits.filter(t => t.chapter === c).length : 0, on = r ? only === c : open === c;
    b.lastChild.textContent = n || ''; b.classList.toggle('has', n > 0); b.classList.toggle('on', on); b.setAttribute('aria-current', on);
  });
  $('#count').textContent = !r ? '' : !L.length ? 'Nothing found' : L.length === 1 ? '1 topic' : `${L.length} topics`;
  list.replaceChildren(...(!r ? [] : !L.length ? [el('p', 'muted', 'Try another word, or pick a chapter at the left.')] : r.part ? [el('p', 'muted', 'No topic has all of these words. These come closest:')] : []), ...L.map(t => card(t, r && r.mark)));
  list.scrollTop = 0;
}
field.addEventListener('input', () => { only = -1; show(); });
window.addEventListener('keydown', e => {
  const k = e.key, plain = !e.ctrlKey && !e.altKey && !e.metaKey, by = { ArrowDown: 48, ArrowUp: -48, PageDown: list.clientHeight * 0.9, PageUp: list.clientHeight * -0.9 }[k];
  if (!plain && !e.altKey && k.toLowerCase() === 'f') { e.preventDefault(); field.focus(); field.select(); }
  else if (k === 'Escape') { e.preventDefault(); if (!field.value) window.close(); field.value = ''; only = -1; show(); field.focus(); }
  else if (e.target === field && by && plain) { e.preventDefault(); list.scrollTop += by; }
  else if (e.target !== field && plain && k.length === 1 && k !== ' ') field.focus();   // what is typed goes to the search
});
show(); field.focus();
