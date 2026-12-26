// A minimal PDF reader for the tests: finds the first page, runs its drawing commands (including form
// XObjects and graphics states), and returns stroked line segments and filled shapes in page points
// (1/72 in, y up). It understands what Chromium writes for our pages; it is not a general PDF parser.
import zlib from 'node:zlib';

function objects(buf) {
  const s = buf.toString('latin1'), objs = new Map(), re = /(\d+) 0 obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length, o = { dict: '', stream: null };
    const si = s.indexOf('stream', start), ei = s.indexOf('endobj', start);
    if (si >= 0 && si < ei) {
      o.dict = s.slice(start, si);
      let a = si + 6; if (s[a] === '\r') a++; if (s[a] === '\n') a++;
      const len = o.dict.match(/\/Length\s+(\d+)(?!\s+0\s+R)/);
      const b = len ? a + Number(len[1]) : s.indexOf('endstream', a);
      let raw = buf.subarray(a, b);
      if (/\/FlateDecode/.test(o.dict)) raw = zlib.inflateSync(raw);
      o.stream = raw.toString('latin1');
      re.lastIndex = s.indexOf('endobj', b) + 6;
    } else { o.dict = s.slice(start, ei); re.lastIndex = ei + 6; }
    objs.set(Number(m[1]), o);
  }
  return objs;
}

function tokens(src) {
  const out = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '%') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '(') { let d = 1; i++; while (i < src.length && d) { if (src[i] === '\\') i++; else if (src[i] === '(') d++; else if (src[i] === ')') d--; i++; } out.push({ str: true }); continue; }
    if (c === '<' && src[i + 1] === '<') { out.push('<<'); i += 2; continue; }
    if (c === '>' && src[i + 1] === '>') { out.push('>>'); i += 2; continue; }
    if (c === '<') { i = src.indexOf('>', i) + 1; out.push({ str: true }); continue; }
    if (c === '[' || c === ']') { out.push(c); i++; continue; }
    if (c === '/') { let j = i + 1; while (j < src.length && !/[\s()<>\[\]\/%]/.test(src[j])) j++; out.push({ name: src.slice(i + 1, j) }); i = j; continue; }
    let j = i; while (j < src.length && !/[\s()<>\[\]\/%]/.test(src[j])) j++;
    const t = src.slice(i, j); out.push(/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : t); i = j;
  }
  return out;
}

const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const ap = (m, x, y) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
const nums = s => s.trim().split(/\s+/).map(Number);

export function readPdf(buf) {
  const objs = objects(buf);
  const deref = (dict, key) => {   // the value of /key: a referenced object's dict, or the inline << ... >> text
    const r = dict.match(new RegExp(`/${key}\\s+(\\d+) 0 R`));
    if (r) return objs.get(Number(r[1]))?.dict || '';
    const i = dict.search(new RegExp(`/${key}\\s*<<`));
    if (i < 0) return '';
    let j = dict.indexOf('<<', i), d = 0, k = j;
    for (; k < dict.length; k++) { if (dict.startsWith('<<', k)) { d++; k++; } else if (dict.startsWith('>>', k)) { d--; k++; if (!d) break; } }
    return dict.slice(j + 2, k - 1);
  };
  const resMap = (dict, kind) => {
    const res = deref(dict, 'Resources'), sub = deref(res, kind), map = new Map();
    for (const x of sub.matchAll(/\/([^\s/<>\[\]()]+)\s+(\d+) 0 R/g)) map.set(x[1], objs.get(Number(x[2])));
    return map;
  };
  const pages = [...objs.values()].filter(o => /\/Type\s*\/Page(?!s)\b/.test(o.dict));
  const page = pages[0];
  const mb = nums(page.dict.match(/\/MediaBox\s*\[([^\]]*)\]/)[1]);
  const strokes = [], fills = [];

  const run = (content, ctm0, dict) => {
    const xo = resMap(dict, 'XObject'), gsMap = resMap(dict, 'ExtGState');
    let ctm = ctm0, lw = 1, stack = [], path = [], cur = null, ops = [];
    const k = () => Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]));
    const flushStroke = () => { for (const sp of path) for (let i = 1; i < sp.length; i++) strokes.push({ a: sp[i - 1], b: sp[i], w: lw * k() }); };
    const flushFill = () => {
      const pts = path.flat(); if (!pts.length) return;
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      fills.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
    };
    const end = () => { path = []; cur = null; };
    for (const t of tokens(content)) {
      if (typeof t !== 'string' || t === '[' || t === ']' || t === '<<' || t === '>>') { ops.push(t); continue; }
      const n = ops.filter(x => typeof x === 'number'), last = ops[ops.length - 1], L = i => n[n.length - i];
      switch (t) {
        case 'q': stack.push([ctm, lw]); break;
        case 'Q': if (stack.length) [ctm, lw] = stack.pop(); break;
        case 'cm': ctm = mul(n.slice(-6), ctm); break;
        case 'w': lw = L(1); break;
        case 'gs': { const g = last && last.name && gsMap.get(last.name); const m = g && g.dict.match(/\/LW\s+([-\d.]+)/); if (m) lw = Number(m[1]); break; }
        case 'm': cur = [ap(ctm, L(2), L(1))]; path.push(cur); break;
        case 'l': case 'c': case 'v': case 'y': if (cur) cur.push(ap(ctm, L(2), L(1))); break;
        case 'h': if (cur && cur.length) cur.push(cur[0]); break;
        case 're': { const [x, y, w, h] = n.slice(-4); cur = [ap(ctm, x, y), ap(ctm, x + w, y), ap(ctm, x + w, y + h), ap(ctm, x, y + h), ap(ctm, x, y)]; path.push(cur); break; }
        case 'S': flushStroke(); end(); break;
        case 's': if (cur && cur.length) cur.push(cur[0]); flushStroke(); end(); break;
        case 'f': case 'F': case 'f*': flushFill(); end(); break;
        case 'B': case 'B*': case 'b': case 'b*': flushFill(); flushStroke(); end(); break;
        case 'n': end(); break;
        case 'Do': {
          const x = last && last.name && xo.get(last.name);
          if (x && x.stream && /\/Subtype\s*\/Form/.test(x.dict)) {
            const mm = x.dict.match(/\/Matrix\s*\[([^\]]*)\]/);
            run(x.stream, mul(mm ? nums(mm[1]) : [1, 0, 0, 1, 0, 0], ctm), x.dict);
          }
          break;
        }
      }
      ops = [];
    }
  };
  const ref = page.dict.match(/\/Contents\s+(\d+) 0 R/);
  run(objs.get(Number(ref[1])).stream, [1, 0, 0, 1, 0, 0], page.dict);
  return { pages: pages.length, width: mb[2] - mb[0], height: mb[3] - mb[1], strokes, fills };
}
