// Short names for the imported files. Vehicle makers put the same words around the name of every part of a vehicle ("30 TRUCK 400 LAMPS
// AB123 C45678.stp", "30 TRUCK 400 MIRRORS AB123 C45678.stp"): only what tells them apart is left, "Lamps" and "Mirrors". Plain text, without app imports.
const bare = name => String(name).replace(/\.(stp|step)$/i, '').trim() || String(name), low = t => t.toLowerCase();
// In capitals only: small letters read better, but not for short words like LH, and not for those that can't be said.
const calm = t => t.split(' ').map((w, i) => (/^(of|in|on|to|by|at|or)$/i.test(w) || (w.length > 2 && /[aeiouy]/i.test(w)) ? (i ? low(w) : w[0] + low(w.slice(1))) : w)).join(' ');

export function shortNames(names) {
  const full = names.map(bare); if (full.length < 2) return full;
  const W = full.map(t => t.split(/[\s_]+/).filter(w => /[\p{L}\p{N}]/u.test(w)));
  // What three out of four files start with (or end with) goes, word by word, but never the last word of a name. With fewer than that
  // it says something: "seats front" and "seats rear" beside "brakes".
  const trim = (word, drop) => {
    for (;;) {
      const n = new Map(); for (const w of W) if (w.length > 1) n.set(low(word(w)), (n.get(low(word(w))) || 0) + 1);
      const [most, count] = [...n].sort((a, b) => b[1] - a[1])[0] || ['', 0]; if (count < W.length * 0.75) return;
      for (const w of W) if (w.length > 1 && low(word(w)) === most) drop(w);
    }
  };
  trim(w => w[0], w => w.shift()); trim(w => w[w.length - 1], w => w.pop());
  const short = W.map((w, i) => { const t = w.join(' '); return !/\p{L}{3}/u.test(t) ? full[i] : /\p{Ll}/u.test(t) ? t : calm(t); });   // what is left has to be a word
  return short.map((t, i) => (short.some((u, j) => j !== i && low(u) === low(t)) ? full[i] : t));   // two of a kind: the whole names
}
