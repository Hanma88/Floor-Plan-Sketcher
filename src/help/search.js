// The search through the help, plain text work without the page (the tests run it in Node). A word counts at the start of a word in a
// topic, also in another form ("measuring" finds "measure"), and every word has to be there. If no topic has them all, those that have
// the most of them come instead. A topic that is called exactly what was typed comes first: every setting is found by its name.
const PLAIN = [[/<[^>]+>/g, ''], [/&gt;/g, '>'], [/&lt;/g, '<'], [/&amp;/g, '&']];
export const norm = s => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/−/g, '-');   // every letter keeps its place
const plain = html => PLAIN.reduce((s, [a, b]) => s.replace(a, b), html);

// All topics as { chapter (its number), name (of the chapter), title, html, at, words: { title, text, also } }.
export const topics = chapters => chapters.flatMap(([name, list], chapter) => list.map(([title, html, o = {}]) => ({ chapter, name, title, html, at: o.at || '', words: { title: norm(title), text: norm(plain(html)), also: norm(`${o.also || ''} ${o.at || ''} ${name}`) } })));

// Words that a question has but no topic is about.
const SMALL = new Set('a an and are at be but by can could do does for from get have how i if in into is it its me my of on or should so that the their them then there these they this those to want was were what when where which who why will with would you your'.split(' '));
const bare = s => norm(s).trim().replace(/[?!.…]+$/, '');
const words = q => { const all = norm(q).split(/\s+/).map(w => w.replace(/^["'([]+|[?!.,:;)\]"]+$/g, '') || w).filter(Boolean), some = all.filter(w => !SMALL.has(w)); return [...new Set(some.length ? some : all)]; };
// The part of a word that its other forms have too: measure, measuring and measurements; battery and batteries; size and sizes.
const stem = w => { const s = !/^[a-z]+$/.test(w) ? w : w.replace(/ments?$/, '').replace(/(?:ies|ings?|[^e]ed|es|s|e|y)$/, m => (/ed$/.test(m) ? m[0] : '')); return s.length > 2 ? s : w; };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), from = w => (/^[a-z0-9]/.test(w) ? '(?<![a-z0-9])' : '') + esc(w);

// { hits: the topics, the best first, part: no topic has all of the words, mark: what to light up in a text that went through norm }.
export function find(all, q) {
  const W = words(q).map(w => ({ is: new RegExp(from(w), 'g'), like: new RegExp(from(stem(w)), 'g') })), times = (s, r) => (s.match(r) || []).length, called = bare(q);
  const points = (t, w) => { const p = r => (times(t.words.title, r) ? 10 : 0) + (times(t.words.also, r) ? 3 : 0) + Math.min(times(t.words.text, r), 4); return p(w.is) || p(w.like) / 2; };
  const L = all.map((t, i) => { const p = W.map(w => points(t, w)); return { t, i, n: p.filter(Boolean).length, sum: p.reduce((a, b) => a + b, bare(t.title) === called ? 1000 : 0) }; }).filter(h => h.n), most = Math.max(0, ...L.map(h => h.n));
  const marks = words(q).flatMap(w => [from(w), `${from(stem(w))}[a-z]*`]);
  return { hits: L.filter(h => h.n === most).sort((a, b) => b.sum - a.sum || a.i - b.i).map(h => h.t), part: L.length > 0 && most < W.length, mark: marks.length ? new RegExp(marks.join('|'), 'g') : null };
}
