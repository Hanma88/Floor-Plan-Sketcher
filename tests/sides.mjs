// "Which side is which?": the names of the four side views. The rules and the pictures are checked directly;
// then the real app: the window after an import, the buttons, menu, hint, PDF title and where the views slice
// the model (in the panel and on the drawings), undo, saving, crash recovery, and that nothing but the names changes.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, shapesRead, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, VAN } from './stepfixture.mjs';
import { arrange, pairName, renameSide, SIDES, theSide, toward, validSides } from '../src/sides.js';
import { S, set } from '../src/state.js';
import { sidePictures } from '../src/render/sidePics.js';

const USUAL = { front: 'front', back: 'back', left: 'left', right: 'right' };
const TURNED = { front: 'left', back: 'right', left: 'front', right: 'back' };   // front at the left of the plan, driver's side = left
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const T = n => `${n} — Floor Plan Sketcher`;
const waitTitle = (page, t) => page.waitForFunction(t => document.title === t, t, { timeout: 8000 }).then(() => true, () => false);

function rules() {
  const a = renameSide(USUAL, 'left', 'front');
  check(same(a, { front: 'right', back: 'left', left: 'front', right: 'back' }), 'Front on another side: the other three follow, as if the model was turned', JSON.stringify(a));
  check(same(renameSide(a, 'front', 'left'), TURNED), 'changing Left swaps Left and Right only', JSON.stringify(renameSide(a, 'front', 'left')));
  check(same(renameSide(USUAL, 'back', 'front'), { front: 'back', back: 'front', left: 'right', right: 'left' }), 'Front on the opposite side turns the model around: all four change');
  const seen = new Set([JSON.stringify(USUAL)]), todo = [USUAL]; let bad = 0;
  while (todo.length) { const m = todo.pop(); for (const v of SIDES) for (const n of SIDES) { const r = renameSide(m, v, n), k = JSON.stringify(r); if (!validSides(r) || r[v] !== n) bad++; if (!seen.has(k)) { seen.add(k); todo.push(r); } } }
  check(!bad && seen.size === 8, 'every choice gives a complete set of names, and all 8 arrangements can be reached', `${seen.size} arrangements, ${bad} bad`);
  // The window, with all four sides set by hand: every order, from and to every arrangement, choosing from the
  // list (pressing it counts as choosing the name it has) or with the arrow keys, which pass the names in between.
  const all = [...seen].map(k => JSON.parse(k)), perms = a => a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
  let runs = 0, wrong = 0, moved = 0;
  for (const base of all) for (const want of all) for (const order of perms(SIDES)) for (const keys of [false, true]) {
    let picks = [], m = base; const done = [], set = (v, n) => { picks = [[v, n], ...picks.filter(p => p[0] !== v)]; m = arrange(base, picks); };
    for (const v of order) {
      if (!keys) set(v, m[v]);
      while (m[v] !== want[v]) { const at = SIDES.indexOf(m[v]), to = SIDES.indexOf(want[v]); set(v, keys ? SIDES[at + Math.sign(to - at)] : want[v]); }
      if (keys) set(v, want[v]);
      done.push(v); if (done.some(x => m[x] !== want[x])) moved++;
    }
    runs++; if (!validSides(m) || SIDES.some(v => m[v] !== want[v])) wrong++;
  }
  check(!wrong && !moved, 'setting all four sides gives exactly those names in any order, and a side already set never changes', `${runs} runs, ${wrong} wrong, ${moved} moved`);
  check(all.every(b => SIDES.every(v => SIDES.every(n => validSides(arrange(b, [[v, n]])) && arrange(b, [[v, n]])[v] === n))) && same(arrange(USUAL, []), USUAL), 'setting one side gives a complete set of names');
  // Where the views slice a model is measured from the edges of the plan with the smallest y and x, and said with the names of those sides.
  const was = S, told = []; for (const m of all) { set.S({ sides: m }); for (const [v, axis] of [['back', 'y'], ['left', 'x']]) { const n = m[v], way = toward(n); told.push(way.a === axis && way.s === -1 && theSide(v) === (/left|right/.test(n) ? `the ${n} side` : `the ${n}`) && pairName(v).toLowerCase().split(' and ').includes(n)); } } set.S(was);
  check(told.length === 16 && told.every(Boolean), 'the side that a distance is said to start from is the one it is measured from, with every arrangement', `${told.filter(Boolean).length} of ${told.length}`);
  check([null, 'x', {}, { ...USUAL, front: 'back' }, { front: 'front', back: 'left', left: 'back', right: 'right' }, { ...USUAL, left: '<img src=x>' }].every(x => validSides(x) === null), 'damaged name tables are refused');
}
// A low 100 × 60 slab with a tower at its top-left corner in plan (small x, small y).
function pictures() {
  const block = (x0, y0, z0, x1, y1, z1) => ({ pos: [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1], idx: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7] });
  const w = 200, h = 100, items = [block(0, 0, 0, 100, 60, 10), block(0, 0, 10, 10, 10, 50)], bb = [0, 0, 0, 100, 60, 50];
  const all = { ...sidePictures(items, bb, 'x', w, h), ...sidePictures(items, bb, 'y', w, h) }, out = {};
  for (const v of SIDES) {
    let n = 0, sx = 0, sum = 0, filled = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (!all[v][i + 3]) continue; filled++; if (y > h * 0.25 && y < h * 0.6) { n++; sx += x; sum += all[v][i]; } }
    out[v] = { tower: n ? sx / n / w : -1, light: n ? sum / n : 0, filled };
  }
  const t = SIDES.map(v => `${v} ${out[v].tower.toFixed(2)}`).join(', ');
  check(out.front.tower > 0 && out.front.tower < 0.4 && out.left.tower > 0 && out.left.tower < 0.45 && out.back.tower > 0.6 && out.right.tower > 0.55, 'pictures: each side is the right way round (a corner tower is on the left, then mirrored)', t);
  check(out.back.light > out.front.light + 20 && out.left.light > out.right.light + 20, 'pictures: the tower is brighter from the side it stands on', SIDES.map(v => `${v} ${out[v].light.toFixed(0)}`).join(', '));
}

const plan = page => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher') || '{}'));
const bare = o => { const { sides, ...rest } = o; return rest; };
const ui = page => page.evaluate(() => ({ active: document.querySelector('#views .active').textContent, tag: document.querySelector('#scaleTag').textContent, hint: document.querySelector('#hint').textContent,
  order: [...document.querySelectorAll('#views button')].map(b => b.textContent).join(' '), modes: [...document.querySelectorAll('#views button')].map(b => b.dataset.mode).join(' '),
  labels: ['#uFy', '#uLx'].map(s => { const e = document.querySelector(s); const l = e && e.closest('.row').querySelector('label'); return l ? `${l.firstChild.textContent} ${l.querySelector('small').textContent}` : ''; }).join(' | ') }));
// What is written on the drawing now (a wheel turn of nothing draws it again).
const written = page => page.evaluate(() => { const C = CanvasRenderingContext2D.prototype, write = C.fillText, L = []; C.fillText = function (t, ...a) { if (this.canvas.id === 'cv') L.push(t); return write.call(this, t, ...a); }; document.querySelector('#cv').dispatchEvent(new WheelEvent('wheel', { deltaY: 0, bubbles: true, cancelable: true })); C.fillText = write; return L; });
const press = (page, name) => page.evaluate(n => [...document.querySelectorAll('#views button')].find(b => b.textContent === n).click(), name);
const pixels = page => page.evaluate(() => document.querySelector('#cv').toDataURL());
// Does the view look like it did in an earlier pixels()? Chromium smooths the edges of the same line up to
// about 20 shades differently from one redraw to the next, so only bigger differences count. top: without so many px at the top, where the
// caption is.
const alike = (page, url, top = 0) => page.evaluate(async ([url, top]) => {
  const im = new Image(); im.src = url; await im.decode(); const c = document.querySelector('#cv'); if (im.width !== c.width || im.height !== c.height) return false;
  const read = src => { const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.drawImage(src, 0, 0); return g.getImageData(0, 0, o.width, o.height).data; };
  const a = read(im), b = read(c), from = Math.round(top * devicePixelRatio) * c.width * 4; return a.every((x, i) => i < from || Math.abs(x - b[i]) <= 24);
}, [url, top]);
const pick = (page, view, name) => page.evaluate(([v, n]) => { const s = document.querySelector(`.sideGrid [data-view="${v}"]`); s.value = n; s.dispatchEvent(new Event('change')); }, [view, name]);
const names = page => page.evaluate(() => Object.fromEntries(['front', 'back', 'left', 'right'].map(v => [v, document.querySelector(`.sideGrid [data-view="${v}"]`).value])));
const isOpen = page => page.evaluate(() => getComputedStyle(document.querySelector('#modal')).display === 'flex');
const clickId = (page, id) => page.evaluate(id => document.querySelector(id).click(), id);
const ready = page => page.waitForFunction(() => { const g = document.querySelector('.sideGrid'); return g && g.dataset.ready; }, null, { timeout: 15000, polling: 50 });

// The faint picture of the model behind the outline in a side view: which pixels it changes (with it on, then off).
// at(h, z): is it there, h inches across the view and z inches up? The van fills 60" × 51" in Left and Right views.
const picReady = (page, view) => page.waitForFunction(v => document.querySelector('#cv').dataset.pic === v, view, { timeout: 15000, polling: 30 });
async function picture(page, points) {
  const grab = () => page.evaluate(() => { const c = document.querySelector('#cv'); (window.__shots = window.__shots || []).push(c.getContext('2d').getImageData(0, 0, c.width, c.height)); });
  await grab(); await clickId(page, '#uPic'); await grab(); await page.keyboard.press('Control+z');
  return page.evaluate(points => {
    const [a, b] = window.__shots; window.__shots = null;
    const w = a.width, h = a.height, dpr = devicePixelRatio, W = w / dpr, H = h / dpr, k = Math.min((W - 180) / 60, (H - 180) / 51), top = 30 * dpr;   // the caption at the top changes too
    const diff = (x, y) => { const i = (Math.round(y) * w + Math.round(x)) * 4; return Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) > 45; };   // see alike()
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let y = top; y < h; y++) for (let x = 0; x < w; x++) if (diff(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const edge = [(x0 / dpr - W / 2) / k + 30, ((x1 + 1) / dpr - W / 2) / k + 30, 25.5 - ((y1 + 1) / dpr - H / 2) / k, 25.5 - (y0 / dpr - H / 2) / k];
    return { edge, hits: points.map(([u, z]) => diff((W / 2 + (u - 30) * k) * dpr, (H / 2 + (25.5 - z) * k) * dpr)) };
  }, points);
}

export async function sides() {
  console.log('\nWhich side is which');
  rules(); pictures();
  const dir = tempDir('fps-sides-'), userData = tempDir(), van = path.join(dir, 'van.stp'), saved = path.join(dir, 'Sides.fplan'), evil = path.join(dir, 'Evil.fplan');
  fs.writeFileSync(van, makeStep(VAN));
  let { app, page, errors } = await launch({ userData });
  const kill = () => { try { execSync(`taskkill /T /F /PID ${app.process().pid}`, { stdio: 'ignore' }); } catch { /* gone */ } };
  try {
    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, van);
    await menuClick(app, 'File', 'Import STEP…');
    await page.waitForSelector('#stTree .stRow', { timeout: 30000 });
    await clickId(page, '#stGo');
    await page.waitForSelector('.sideGrid', { timeout: 60000 }); await ready(page);
    const look = await page.evaluate(() => {
      const box = document.querySelector('#modalBox').getBoundingClientRect(), pics = [...document.querySelectorAll('.sideGrid canvas')];
      return { inside: pics.every(c => { const r = c.getBoundingClientRect(); return r.width > 100 && r.left >= box.left && r.right <= box.right && r.width < box.width * 0.6; }),
        drawn: pics.map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n / (c.width * c.height); }) };
    });
    check(look.inside && look.drawn.every(x => x > 0.05), 'the window opens after the first import, with a picture of each side in place', look.drawn.map(x => Math.round(x * 100) + '%').join(', '));
    check(same(await names(page), USUAL), 'it starts with the usual names');
    await pick(page, 'left', 'front'); await clickId(page, '#mClose');
    check(!(await plan(page)).sides && !(await isOpen(page)), 'Skip changes nothing');

    // What Left looks like now is what Front must look like after renaming.
    const before = await plan(page);
    await press(page, 'Left'); await clickId(page, '#fitBtn'); await picReady(page, 'left'); const leftPx = await pixels(page), u0 = await ui(page);
    // The cabinet is 30–50" from the left edge of this view, behind the cut, so only the picture shows it.
    const p1 = await picture(page, [[40, 16], [20, 16]]), fits = p => p.edge.every((x, i) => Math.abs(x - [0, 60, 0, 51][i]) < 0.6), num = p => p.edge.map(x => x.toFixed(1)).join(', ');
    check(fits(p1) && p1.hits[0] && !p1.hits[1], 'a side view shows the model from that side behind the outline, exactly in place', `${num(p1)}; ${p1.hits}`);
    check(await alike(page, leftPx), 'it can be switched off, and Undo switches it back on');
    await press(page, 'Right'); await clickId(page, '#fitBtn'); await picReady(page, 'right');
    const p2 = await picture(page, [[40, 16], [20, 16]]); check(fits(p2) && !p2.hits[0] && p2.hits[1], 'from the other side it is mirrored', `${num(p2)}; ${p2.hits}`);
    await page.evaluate(() => { const e = document.querySelector('#uFloor'); e.value = '5"'; e.dispatchEvent(new Event('change', { bubbles: true })); });
    const p3 = await picture(page, [[20, 16]]); check(fits(p3) && p3.hits[0], 'it stays with the model when the floor moves', num(p3));
    await page.keyboard.press('Control+z'); await press(page, 'Left');
    check(/^Left view/.test(u0.tag) && u0.labels === 'Front and Back views in from the back | Left and Right views in from the left side', 'before: usual names in the hint and where the views slice the model', `${u0.tag}; ${u0.labels}`);
    await clickId(page, '#uSides'); await ready(page);
    await pick(page, 'left', 'front'); await pick(page, 'front', 'left');
    check(same(await names(page), TURNED), 'picking Front, then Left, gives the four names', JSON.stringify(await names(page)));
    // All four by hand in reading order (bottom, top, left, right): choosing Front must not swap the Left and Right already set.
    await clickId(page, '#sdUsual'); check(same(await names(page), USUAL), 'Reset names starts over');
    for (const v of SIDES) await pick(page, v, TURNED[v]);
    check(same(await names(page), TURNED), 'setting all four from the top row down keeps every one of them', JSON.stringify(await names(page)));
    // A side that already has the right name, chosen again with real clicks and keys, stays put too.
    await clickId(page, '#sdUsual'); await pick(page, 'right', 'front');   // now Left is at the bottom
    const sel = v => `.sideGrid [data-view="${v}"]`, was = await names(page);
    await page.click(sel('front')); await sleep(150); await page.keyboard.press('Enter'); await sleep(150);
    await page.selectOption(sel('left'), 'front');
    const re = await names(page); check(was.front === re.front && re.left === 'front', 'choosing the name a side already has counts as setting it', `${JSON.stringify(was)} -> ${JSON.stringify(re)}`);
    await clickId(page, '#sdUsual'); for (const v of SIDES) await pick(page, v, TURNED[v]);
    await clickId(page, '#sdGo');
    const now = await plan(page), u1 = await ui(page);
    check(same(now.sides, TURNED) && same(bare(now), bare(before)), 'the plan stores the names, and nothing else changed', JSON.stringify(now.sides));
    check(u1.active === 'Front' && /^Front view/.test(u1.tag) && /^Front view/.test(u1.hint), 'the open view is now called Front (button, hint and corner label)', `${u1.active}; ${u1.tag}`);
    check(u1.labels === 'Left and Right views in from the right side | Front and Back views in from the front' && u1.order === 'Plan Front Back Left Right Top Bottom 3D', 'where the views slice the model follows; the buttons keep their order', u1.labels);
    const set = (s, v) => page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [s, v]); await set('#uFy', '12"'); await set('#uLx', '10"');
    const cut = (await plan(page)).underlay, front = await written(page); await press(page, 'Left'); const left = await written(page); await press(page, 'Plan'); const flat = await written(page);
    check(Math.abs(cut.fy - 12) < 1e-6 && Math.abs(cut.lx - 10) < 1e-6 && front.some(t => /Lines: a slice through the model, 10" in from the front$/.test(t)) && left.some(t => /Lines: a slice through the model, 1'-0" in from the right side$/.test(t)), 'a typed distance starts at the side it names, and the drawings say the same', `${[...front, ...left].filter(t => /slice/.test(t)).join(' | ')}`);
    check(['Left and Right views: sliced here', 'Front and Back views: sliced here', 'This plan: sliced 4\'-0" above the floor'].every(t => flat.includes(t)) && front.includes('Plan view: sliced here, 4\'-0" above the floor'), 'the dashed lines say which views are sliced there', flat.filter(t => /sliced/.test(t)).join(' | '));
    const words = [...front, ...left, ...flat, await page.evaluate(() => document.querySelector('#stepBox').textContent)].join(' '); check(!/\b(cuts?|sections?)\b/i.test(words), 'it is called a slice everywhere', (words.match(/.{20}\b(cuts?|sections?)\b.{20}/i) || [''])[0]);
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await press(page, 'Front');
    await press(page, 'Plan'); await press(page, 'Front');
    check(await alike(page, leftPx, 20) && !(await alike(page, leftPx)), 'the Front button shows exactly what Left showed before; only the caption names the side differently');
    await press(page, 'Plan'); await menuClick(app, 'View', 'Left');
    check((await ui(page)).modes === 'plan left right front back top bottom 3d' && (await ui(page)).active === 'Left' && await page.evaluate(() => document.querySelector('#views .active').dataset.mode) === 'front', 'View > Left opens the side now called Left');
    await menuClick(app, 'File', 'Export PDF…'); await page.waitForSelector('#pPrev svg', { timeout: 10000 });
    const pdf = await page.evaluate(() => [document.querySelector('#modalBox h2').textContent, document.querySelector('#pPrev').textContent]);
    check(/Left side view/.test(pdf[0]) && /Left side view/.test(pdf[1]), 'the PDF window and its title block use the new name', pdf[0]);
    await page.evaluate(() => { document.querySelector('#modal').style.display = 'none'; });

    await page.keyboard.press('Control+z');
    const u2 = await ui(page); check(!(await plan(page)).sides && u2.active === 'Front' && /^Front view/.test(u2.tag), 'Undo brings the usual names back', u2.tag);
    await page.keyboard.press('Control+y');
    check(same((await plan(page)).sides, TURNED) && (await ui(page)).active === 'Left', 'Redo renames them again');

    await stubDialogs(app, { save: saved, ask: 'discard', open: saved });
    await menuClick(app, 'File', 'Save'); await waitTitle(page, T('Sides.fplan'));
    check(same(JSON.parse(fs.readFileSync(saved, 'utf8')).sides, TURNED), 'the plan file has the names');
    await menuClick(app, 'File', 'New'); await waitTitle(page, T('Untitled'));
    check((await ui(page)).modes === 'plan front back left right top bottom 3d' && !(await plan(page)).sides, 'a new plan has the usual names');
    // Without a model: from the View menu, with nothing to show, then Cancel.
    await menuClick(app, 'View', 'Which side is which?'); await sleep(300);
    check(await isOpen(page) && await page.evaluate(() => document.querySelectorAll('.sideGrid select').length) === 4, 'the View menu opens the window in any plan');
    await clickId(page, '#mClose');
    await menuClick(app, 'File', 'Open…'); await waitTitle(page, T('Sides.fplan')); await shapesRead(page);
    check((await ui(page)).modes === 'plan left right front back top bottom 3d', 'opening the file brings its names back');

    // Unsaved names survive a crash.
    await clickId(page, '#uSides'); await clickId(page, '#sdUsual'); await pick(page, 'back', 'front'); await clickId(page, '#sdGo');
    await waitTitle(page, T('Sides.fplan*')); await sleep(1500); kill(); await sleep(1000);
    ({ app, page, errors } = await launch({ userData })); await waitTitle(page, T('Sides.fplan*'));
    check((await ui(page)).modes === 'plan back front right left top bottom 3d', 'after a crash the unsaved names come back', (await ui(page)).modes);

    // A file with a damaged or malicious name table opens with the usual names.
    fs.writeFileSync(evil, JSON.stringify({ format: 'floorplan-sketcher', v: 1, walls: [], sides: { ...USUAL, front: '<img src=x onerror="window.pwned=1">' } }));
    await stubDialogs(app, { ask: 'discard', open: evil });
    await menuClick(app, 'File', 'Open…'); await waitTitle(page, T('Evil.fplan')); await shapesRead(page); await press(page, 'Front'); await sleep(200);
    check((await ui(page)).modes === 'plan front back left right top bottom 3d' && !(await plan(page)).sides && await page.evaluate(() => !window.pwned && !document.querySelector('img[src="x"]')), 'a file with damaged names opens with the usual ones, and runs nothing');
    check(!errors.length, 'no page errors', errors.join(' | '));
    await stubDialogs(app, { ask: 'discard' });
  } finally {
    await app.close().catch(() => {}); kill();
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
