// Reads a plan: a file, pasted text, or what was autosaved. Anything can be wrong in there, so it is all checked here, before it is used:
// what is missing or can't be right gets its usual value, and what can't be used at all is left out, so that the rest of the plan still
// opens. Both are counted, to say so. A plan that is fine comes out as it went in. (Weights, watts, names, colors and the like are checked
// where they are used.)
import { defaults, uid } from './state.js';
import { FAR, LONGEST } from './units.js';
import { same } from './geom.js';
import { LEVELS, SIDES, sidesFrom } from './sides.js';
import { DEF_OPEN } from './input/tools.js';
import { measuresFrom } from './input/measure3d.js';
import { elecFrom } from './elec/model.js';
import { boxesFrom, loadFrom } from './load/model.js';

const obj = o => !!o && typeof o === 'object' && !Array.isArray(o), text = v => typeof v === 'string', bool = v => typeof v === 'boolean', oneOf = (...L) => v => L.includes(v);
const num = v => Number.isFinite(v) && Math.abs(v) <= FAR, size = v => num(v) && v > 0, most = n => v => size(v) && v <= n, count = v => Number.isInteger(v) && v >= 0, hex = v => text(v) && /^#[0-9a-f]{6}$/i.test(v);
const spot = p => obj(p) && num(p.x) && num(p.y), maybe = ok => v => v === undefined || v === null || ok(v), upTo = n => v => text(v) && v.length <= n, cut = n => v => (text(v) ? v.slice(0, n) : undefined);
const flat = maybe(v => SIDES.includes(v) || LEVELS.includes(v));   // the view that a measurement or a text belongs to, 3D aside

// The same thing, with what is wrong in it put right. rules: [key, is it fine?, what it is instead (undefined: it goes), or a function that makes that]
function mend(o, ...rules) {
  let r = o; for (const [k, ok, usual] of rules) if (!ok(o[k])) { if (r === o) r = { ...o }; const v = typeof usual === 'function' ? usual(o[k]) : usual; if (v === undefined) delete r[k]; else r[k] = v; }
  return r;
}
// The entries of a list that can be used, each with an id of its own. make: gives an entry back, mended when it has to be, or null.
// told: counts what was left out (gone) and what was mended (odd).
function list(a, make, told) {
  const out = [], ids = new Set();
  for (const o of Array.isArray(a) ? a : []) {
    const v = obj(o) ? make(o) : null; if (!v) { told.gone++; continue; } if (v !== o) told.odd++;
    const own = text(v.id) || Number.isFinite(v.id) ? String(v.id) : '', id = own && !ids.has(own) ? own : uid(); ids.add(id); out.push(id === v.id ? v : { ...v, id });
  }
  return out;
}

const SETTINGS = { grid: most(LONGEST), gridUnit: oneOf('in', 'ft'), snap: bool, showGrid: bool, angle: oneOf('90', '45', 'free'), thick: most(LONGEST), fmt: oneOf('ftin', 'in'), prec: v => num(v) && v >= 1 / 64 && v <= 12, showDims: bool,
  wallAlign: oneOf('inside', 'center'), fillColor: hex, fillMode: oneOf('area', 'cell'), textSize: most(500), textColor: v => v === 'auto' || v === 'fill' || hex(v), wallHeight: most(LONGEST), seeThrough: bool };
function settingsFrom(o) {
  const usual = defaults().settings, s = { ...usual, ...(obj(o) ? o : {}) }; for (const k in SETTINGS) if (!SETTINGS[k](s[k])) s[k] = usual[k];
  for (const k of ['elec', 'water', 'load']) if (k in s && !obj(s[k])) delete s[k];
  return s;
}
// What makes an entry of each list usable. (c: the settings, and the ids of the walls. Wires, pipes, small items and areas: elecFrom.)
const READ = {
  walls: (w, c) => (spot(w.a) && spot(w.b) && !same(w.a, w.b) ? mend(w, ['t', size, c.settings.thick], ['h', maybe(num)], ['z0', maybe(num)]) : null),
  dims: d => (d.view === '3d' ? ([d.a, d.b].every(p => spot(p) && num(p.z)) ? d : null) : spot(d.a) && spot(d.b) && flat(d.view) ? mend(d, ['off', num, 0]) : null),
  labels: l => (num(l.x) && num(l.y) && flat(l.view) && (text(l.text) || Number.isFinite(l.text)) && String(l.text).trim() ? mend(l, ['text', upTo(1e5), v => String(v).slice(0, 1e5)], ['size', maybe(most(1000))], ['color', maybe(text)]) : null),
  fills: (f, c) => (num(f.x) && num(f.y) && (f.kind === 'region' || (f.kind === 'cell' && size(f.w))) ? mend(f, ['color', text, c.settings.fillColor]) : null),
  openings: (q, c) => { const wall = String(q.wallId), usual = q.kind === 'door' ? DEF_OPEN.door : DEF_OPEN.window; return (q.kind === 'door' || q.kind === 'window') && c.walls.has(wall) && num(q.pos) && size(q.width) ? mend(q, ['wallId', text, wall], ['sill', num, usual.sill], ['head', num, usual.head]) : null; },
  boxes: b => ([b.x, b.y, b.z0, b.z1].every(num) && size(b.w) && size(b.d) ? mend(b.z1 < b.z0 ? { ...b, z0: b.z1, z1: b.z0 } : b, ['label', maybe(upTo(1000)), cut(1000)], ['name', maybe(upTo(5000)), cut(5000)]) : null),
};
// The settings of an imported model, or null. A group keeps its place in the list, because the parts say by its number which one they are in.
function modelFrom(u, told) {
  if (!obj(u) || !Array.isArray(u.sources)) return null;
  const groups = L => (L.every(g => obj(g) && text(g.name) && count(g.n)) ? L : L.map(g => (obj(g) ? mend(g, ['name', text, 'Group'], ['n', count, 0]) : { name: 'Group', n: 0 })));
  const file = s => { if (!text(s.geo)) return null; const m = mend(s, ['name', text, 'Model'], ['parts', count, 0], ['groups', Array.isArray, () => []]), G = groups(m.groups); return G === m.groups ? m : { ...m, groups: G }; };
  const sources = list(u.sources, file, told); if (!sources.length) return null;
  const put = v => Number.isFinite(v) && Math.abs(v) <= 1e9, at = maybe(num), m = mend(u, ['dx', put, 0], ['dy', put, 0], ['dz', put, 0], ['cut', num, 48], ['extra', v => Array.isArray(v) && v.every(num), v => (Array.isArray(v) ? v.filter(num) : [])], ['fy', at, null], ['lx', at, null], ['tz', at], ['bz', at]);
  return m.sources.length === sources.length && m.sources.every((s, i) => s === sources[i]) ? m : { ...m, sources };
}

const NAMES = { walls: ['a wall', 'walls'], openings: ['a door or window', 'doors and windows'], boxes: ['a box', 'boxes'], dims: ['a measurement', 'measurements'], labels: ['a text', 'texts'], fills: ['a fill', 'fills'], wires: ['a wire', 'wires'], pipes: ['a pipe or duct', 'pipes and ducts'],
  devices: ['a small item, like an outlet or a pump', 'small items, like outlets and pumps'], zones: ['a “Don’t drill” area', '“Don’t drill” areas'] };
// A plan from its text, or null when it isn't one: { plan (what goes into S), stepData (the shapes of its model, packed), gone, odd: what was
// left out and what was mended, in words: ['2 boxes', 'a wall', 'the imported model'] }.
export function planFrom(json) {
  let o; try { o = JSON.parse(json); } catch { return null; } if (!obj(o) || !Array.isArray(o.walls)) return null;
  const settings = settingsFrom(o.settings), c = { settings, walls: null }, told = {}, gone = [], odd = [];
  const read = k => { const t = told[k] = { gone: 0, odd: 0 }; return list(o[k], q => READ[k](q, c), t); };
  const walls = read('walls'); c.walls = new Set(walls.map(w => w.id));
  const dims = measuresFrom({ settings, dims: read('dims') }), labels = read('labels'), fills = read('fills'), openings = read('openings'), boxes = boxesFrom(read('boxes')), lines = elecFrom(o), sides = sidesFrom(o);
  const files = { gone: 0, odd: 0 }, underlay = modelFrom(o.underlay, files), some = v => v !== undefined && v !== null, L = obj(o.underlay) ? o.underlay.sources : null;
  for (const [k, [one, more]] of Object.entries(NAMES)) {
    const t = told[k] || { gone: Array.isArray(o[k]) ? o[k].length - (lines[k] || []).length : 0, odd: 0 }, say = n => (n === 1 ? one : `${n.toLocaleString('en-US')} ${more}`);
    if (some(o[k]) && !Array.isArray(o[k])) gone.push(`the ${more}`); else if (t.gone > 0) gone.push(say(t.gone)); if (t.odd) odd.push(say(t.odd));
  }
  if (!underlay && some(o.underlay) && !(Array.isArray(L) && !L.length)) gone.push('the imported model'); else if (files.gone) gone.push(files.gone === 1 ? 'a file of the imported model' : `${files.gone} files of the imported model`); else if (underlay && underlay !== o.underlay) odd.push('the imported model');
  if (some(o.sides) && !sides.sides) gone.push('the names of the sides');
  return { plan: { v: 1, settings, walls, dims, labels, fills, openings, boxes, ...(underlay ? { underlay } : {}), ...sides, ...lines, ...loadFrom(o) }, stepData: obj(o.stepData) ? o.stepData : null, gone, odd };
}
