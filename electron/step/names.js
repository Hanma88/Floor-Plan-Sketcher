// Names of parts, the way the reader (parse.js) and the page (src/step/importer.js) both understand them. Every rule goes through a name only
// once: a file can have names of any length, also ones made to keep a search pattern busy forever.

// "(View)" or "(Assembly)" at the end doesn't belong to the name.
const bare = s => { const t = s.trimEnd(), m = /\((view|assembly)\)$/i.exec(t); return m ? t.slice(0, m.index).trimEnd() : s; };

// Part names often end in an instance number (BOLT_ASM_761); without it, copies of a part match. This goes back from the end: maybe a closing
// bracket, digits, what stands before them, and the same again (BOLT:2-14).
export function normName(s) {
  const t = bare(String(s || '').toLowerCase()); let cut = t.length, last = 'end';
  for (let i = t.length - 1; i >= 0; i--) {
    const c = t[i];
    if (c >= '0' && c <= '9') { last = 'digit'; cut = i; }
    else if ((c === '>' || c === ')') && last !== 'bracket') last = 'bracket';
    else if (/[_:\-.\s<(]/.test(c) && (last === 'digit' || last === 'between')) { last = 'between'; cut = i; }
    else break;
  }
  return t.slice(0, cut).trim();
}

// A shorter label for assembly names like "ABC12345/001-SIDE PANEL (View)".
export const cleanName = s => { const t = String(s || ''); return bare(t).replace(/^[A-Z0-9]{5,}\/[0-9.]+-/, '').trim() || t; };
