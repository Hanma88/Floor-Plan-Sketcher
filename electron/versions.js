// Older versions of plans. Before a save replaces a file, the file as it was is kept in versions/ in the user data folder,
// in a folder per plan: "2026-12-23 14.05.12.fplan" (when it was saved), and plan.json (where the plan belongs, and
// what is in each version). The page can list them and read one; it never gets a path to choose itself.
import { app } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const LAST = 5, DAYS = 7, MAX_TOTAL = 500 * 1024 * 1024, ALWAYS = 3;   // see keepers()
const MAX_BYTES = 512 * 1024 * 1024;
const root = () => path.join(app.getPath('userData'), 'versions');
const readIndex = dir => { try { const o = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')); return typeof o.path === 'string' ? { path: o.path, has: o.has || {} } : null; } catch { return null; } };
const folderOf = p => path.join(root(), `${path.basename(p, path.extname(p)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 60).replace(/[. ]+$/, '')}-${createHash('sha1').update(path.resolve(p).toLowerCase()).digest('hex').slice(0, 10)}`);
const two = n => String(n).padStart(2, '0');
const day = t => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const stamp = t => { const d = new Date(t); return `${day(t)} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`; };
const versionsIn = dir => fs.readdirSync(dir).filter(n => /^\d{4}-\d\d-\d\d .*\.fplan$/.test(n)).map(id => { const st = fs.statSync(path.join(dir, id)); return { id, time: st.mtimeMs, size: st.size }; }).sort((a, b) => b.time - a.time);

// Which versions stay (list: newest first): the last few, and the last one of each day before those, for a week's worth
// of days. When they take up too much room the oldest go first, down to a few.
export function keepers(list) {
  const keep = list.slice(0, LAST), days = new Set(keep.map(v => day(v.time))); let more = 0;
  for (const v of list.slice(LAST)) if (more < DAYS && !days.has(day(v.time))) { days.add(day(v.time)); keep.push(v); more++; }
  let total = 0; return keep.filter((v, i) => { total += v.size; return i < ALWAYS || total <= MAX_TOTAL; });
}
// How much is in a plan, to tell versions apart. The model's triangles come last in the file and are skipped.
function countOf(text) {
  try {
    const i = text.lastIndexOf('\n  "stepData"'), o = JSON.parse(i < 0 ? text : text.slice(0, i).trimEnd().replace(/,$/, '') + '}');
    return { boxes: (o.boxes || []).length, walls: (o.walls || []).length };
  } catch { return null; }
}
// The plan at p is about to be replaced by this text: keep it as it is now. False when that didn't work; the save goes
// ahead anyway.
export function keepOld(p, text) {
  try {
    if (!fs.existsSync(p)) return true;
    const st = fs.statSync(p); if (!st.isFile() || st.size > MAX_BYTES) return true;
    const old = fs.readFileSync(p); if (!old.includes('"walls"') || old.equals(Buffer.from(text, 'utf8'))) return true;
    const dir = folderOf(p); fs.mkdirSync(dir, { recursive: true });
    const base = stamp(st.mtimeMs); let id = `${base}.fplan`; for (let i = 2; fs.existsSync(path.join(dir, id)); i++) id = `${base} (${i}).fplan`;
    const f = path.join(dir, id), tmp = `${f}.part`;
    try { fs.writeFileSync(tmp, old); fs.utimesSync(tmp, st.atime, st.mtime); fs.renameSync(tmp, f); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    const all = versionsIn(dir), keep = new Set(keepers(all).map(v => v.id)), has = { ...(readIndex(dir) || {}).has, [id]: countOf(old.toString('utf8')) };
    for (const v of all) if (!keep.has(v.id)) fs.rmSync(path.join(dir, v.id), { force: true });
    fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ path: path.resolve(p), has: Object.fromEntries(Object.entries(has).filter(([k]) => keep.has(k))) }, null, 1));
    return true;
  } catch { return false; }
}
// Every plan that has older versions: [{ key, path, name, folder, current, versions: [{ id, time, boxes, walls }] }],
// the open plan first, then the ones saved last.
export function listVersions(open) {
  let dirs = []; try { dirs = fs.readdirSync(root(), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch { return []; }
  const same = p => !!open && path.resolve(open).toLowerCase() === p.toLowerCase();
  return dirs.flatMap(key => {
    try {
      const dir = path.join(root(), key), ix = readIndex(dir), versions = ix ? versionsIn(dir) : [];
      return versions.length ? [{ key, path: ix.path, name: path.basename(ix.path), folder: path.dirname(ix.path), current: same(ix.path), versions: versions.map(({ id, time }) => ({ id, time, ...(ix.has[id] || {}) })) }] : [];
    } catch { return []; }
  }).sort((a, b) => b.current - a.current || b.versions[0].time - a.versions[0].time);
}
// One version, by the names listVersions() gave: { path (of the plan it belongs to), name, text, time }.
export function readVersion(key, id) {
  const plan = listVersions().find(p => p.key === key), v = plan && plan.versions.find(x => x.id === id);
  if (!v) return { error: 'That version is no longer there.' };
  try { return { path: plan.path, name: plan.name, time: v.time, text: fs.readFileSync(path.join(root(), key, id), 'utf8').replace(/^\uFEFF/, '') }; }
  catch (e) { return { error: e.message }; }
}
