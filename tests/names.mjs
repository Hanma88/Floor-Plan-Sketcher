// Names and colors of boxes, in the panel and in every view, and the item list on screen and as a PDF.
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, shapesRead, sleep, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { menuClick } from './shell.mjs';
import { makeStep, RAISED } from './stepfixture.mjs';

const BLUE = '#3b82f6', GREEN = '#22c55e';
const B = (id, x, y, w, d, z0, z1, o = {}) => ({ id, x, y, w, d, z0, z1, ...o });
const PLAN = (boxes, more = {}) => ({ format: 'floorplan-sketcher', v: 1, settings: { showDims: false }, walls: [], openings: [], dims: [], labels: [], fills: [], ...more, boxes });
const pages = buf => (buf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;

export async function names() {
  console.log('\nNames, colors and the item list');
  const dir = tempDir('fps-names-'), stp = path.join(dir, 'raised.stp'), base = path.join(dir, 'Base.fplan');
  fs.writeFileSync(stp, makeStep(RAISED));
  const { app, page, errors } = await launch();
  try {
    const plan = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplan-sketcher'))), box = async id => (await plan()).boxes.find(b => b.id === id), click1 = s => page.evaluate(s => document.querySelector(s).click(), s), key = k => page.keyboard.press(k);
    let count = 0; const open = async o => { const n = `N${++count}`, f = path.join(dir, n + '.fplan'); fs.writeFileSync(f, JSON.stringify(o)); await stubDialogs(app, { open: f, save: f, ask: 'discard' }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(t => document.title.startsWith(t), n + '.fplan'); await shapesRead(page); await sleep(80); await click1('#tools button[data-tool=select]'); return f; };
    // What is written and filled on a canvas while it is drawn again: { text: [[text, x, y, color]], fill: [[color, x, y, w, h, alpha]] }, x and y on screen.
    await page.evaluate(() => {
      const C = CanvasRenderingContext2D.prototype; window.__spy = null;
      for (const f of ['fillText', 'fillRect']) { const old = C[f]; C[f] = function (...a) { if (window.__spy) { const m = this.getTransform(), on = this.canvas.id || 'image', t = f === 'fillText', [x, y] = t ? [a[1], a[2]] : a, r = devicePixelRatio || 1; window.__spy.push([t ? 'text' : 'fill', on, t ? a[0] : '', (m.a * x + m.c * y + m.e) / r, (m.b * x + m.d * y + m.f) / r, this.fillStyle, this.globalAlpha, t ? 0 : a[2], t ? 0 : a[3], m.b]); } return old.apply(this, a); }; }
    });
    const drawn = async (on = 'cv') => (await page.evaluate(on => { window.__spy = []; document.querySelector(on === 'cv' ? '#cv' : '#cv3').dispatchEvent(new WheelEvent('wheel', { deltaY: 0, bubbles: true, cancelable: true })); const l = window.__spy; window.__spy = null; return l; }, on)).filter(l => l[1] === on);   // a wheel turn of nothing draws the view again
    const texts = async on => (await drawn(on)).filter(l => l[0] === 'text').map(l => l[2]), view = async v => { await click1(`#views button[data-side="${v}"]`); if (v === '3d') { await page.waitForFunction(() => { const c = document.querySelector('#cv3'); return c && c.style.display === 'block'; }, null, { timeout: 15000, polling: 50 }); await sleep(80); } };
    // Where the plan point (or the point of a side view) is on screen, from what the view fits: click on the middle of a box by its fill.
    const spot = async (w, h) => { const f = (await drawn()).filter(l => l[0] === 'fill' && l[7] > 0).map(l => l.slice(3, 5).concat(l[7], l[8], l[5])).find(([, , a, b]) => Math.abs(a / b - w / h) < 0.01 && a > 20); return f; };
    const select = async (w, h, o = {}) => { const [x, y, a, b] = await spot(w, h), r = await page.evaluate(() => { const q = document.querySelector('#cv').getBoundingClientRect(); return [q.x, q.y]; }); if (o.shift) await page.keyboard.down('Shift'); await page.mouse.click(r[0] + x + a * 0.5, r[1] + y + b * 0.85); if (o.shift) await page.keyboard.up('Shift'); await sleep(40); };

    // ---- naming and coloring ----
    await open(PLAN([B('a', 0, 0, 40, 25, 0, 36), B('b', 60, 0, 30, 25, 0, 60), B('c', 0, 60, 40, 30, 0, 30)]));
    check(!(await texts()).some(t => /[a-z]/i.test(t)), 'boxes have no name at first');
    await select(40, 25); check(await page.evaluate(() => document.querySelector('#bName')?.value === '' && document.querySelectorAll('.boxCols .sw').length === 10 && document.querySelector('.boxCols .none').classList.contains('on')), 'the panel of a box has a name and a row of colors');
    await page.focus('#bName'); await page.keyboard.type('Fridge'); check((await box('a')).label === 'Fridge' && (await texts()).includes('Fridge') && await page.evaluate(() => document.activeElement.id === 'bName'), 'the name shows in the plan while it is typed');
    const sw = await page.evaluate(c => { const r = document.querySelector(`.boxCols [data-c="${c}"]`).getBoundingClientRect(); document.querySelector(`.boxCols [data-c="${c}"]`).scrollIntoView({ block: 'center' }); const q = document.querySelector(`.boxCols [data-c="${c}"]`).getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2, r.width]; }, BLUE);
    await page.mouse.click(sw[0], sw[1]); let a = await box('a'); check(a.label === 'Fridge' && a.color === BLUE, 'a click on a color right after typing sets both', JSON.stringify(a));
    const sub = (await drawn()).filter(l => l[0] === 'text'); check(sub.some(l => l[2] === 'Fridge') && sub.some(l => l[2] === '0" – 3\'-0"'), 'the heights are under the name'); const fill = await spot(40, 25); check(fill[4] !== '#353b47' && parseInt(fill[4].slice(5), 16) > parseInt(fill[4].slice(1, 3), 16) + 40, 'and the box is blue', fill[4]);
    await key('Control+z'); a = await box('a'); await key('Control+z'); const a2 = await box('a'); check(a.label === 'Fridge' && !a.color && !('label' in a2), 'undo takes back the color, then the whole name'); await key('Control+y'); await key('Control+y'); check((await box('a')).color === BLUE, 'redo puts them back');
    await select(40, 25); await page.fill('#bName', '   '); a = await box('a'); check(!('label' in a), 'an empty name is no name'); await page.fill('#bName', '  Fridge '); check((await box('a')).label === 'Fridge', 'spaces around it are left out'); await key('Enter'); await click1('.boxCols .none'); check(!('color' in await box('a')), 'the crossed-out color takes the color away');
    await page.evaluate(() => { const e = document.querySelector('#bColor'); e.value = '#123456'; e.dispatchEvent(new Event('change')); }); check((await box('a')).color === '#123456' && await page.evaluate(() => document.querySelector('#bColor').classList.contains('on')), 'any other color can be picked');
    await select(30, 25, { shift: true }); check(await page.evaluate(() => document.querySelector('#bName').placeholder === 'mixed' && document.querySelector('#bName').value === ''), 'two boxes with different names: "mixed"'); await page.fill('#bName', 'Cabinet'); await click1(`.boxCols [data-c="${GREEN}"]`);
    const two = (await plan()).boxes; check(two[0].label === 'Cabinet' && two[1].label === 'Cabinet' && two[1].color === GREEN && !two[2].label, 'several boxes are named and colored together');
    await key('Control+c'); await key('Control+d'); const cp = (await plan()).boxes.slice(3); check(cp.length === 2 && cp.every(b => b.label === 'Cabinet' && b.color === GREEN), 'a copy keeps the name and color');

    // ---- every view ----
    const KITCHEN = [B('u', 0, 0, 60, 12, 54, 84, { label: 'Upper', color: GREEN }), B('l', 0, 0, 60, 24, 0, 36, { label: 'Lower', color: BLUE }), B('t', 80, 0, 5, 60, 0, 80, { label: 'Tall one' }), B('h', 20, 40, 20, 20, 0, 90, { label: 'Hider' }), B('k', 100, 42, 20, 16, 0, 80, { label: 'Behind' })];
    await open(PLAN(KITCHEN)); const p = (await drawn()).filter(l => l[0] === 'text' && /[a-z]/i.test(l[2])), y = n => p.find(l => l[2] === n)[4];
    check(p.map(l => l[2]).sort().join() === 'Behind,Hider,Lower,Tall one,Upper' && y('Lower') - y('Upper') > 14 && Math.abs(p.find(l => l[2] === 'Tall one')[9]) > 0.5, 'the plan shows all names, apart from each other, and sideways in a narrow box', p.map(l => l[2]).join());
    await open(PLAN(KITCHEN, { settings: { showDims: true } })); const q = (await drawn()).filter(l => l[0] === 'text'), low = q.find(l => l[2] === 'Lower'); check(q.filter(l => /^\d/.test(l[2]) && !l[2].includes('–')).every(l => Math.abs(l[4] - low[4]) > 13 || Math.abs(l[3] - low[3]) > 45), 'and keeps them clear of the measurements'); await open(PLAN(KITCHEN));
    await view('front'); let t = (await texts()).filter(s => /[a-z]/i.test(s)); check(t.includes('Hider') && t.includes('Lower') && t.includes('Upper'), 'the Front view shows them', t.join()); await view('left'); t = (await texts()).filter(s => /[a-z]/i.test(s)); await view('right'); const rt = await texts(); check(t.includes('Lower') && !t.includes('Behind') && rt.includes('Behind'), 'a box behind another one is not named through it', t.join());
    await view('back'); check((await drawn()).some(l => l[0] === 'fill' && l[5] !== '#8e9aae' && parseInt(l[5].slice(5), 16) > parseInt(l[5].slice(1, 3), 16) + 60), 'side views have the colors');
    await view('3d'); t = (await texts('cv3over')).filter(s => /[a-z]/i.test(s)); check(t.includes('Upper') || t.includes('Hider'), '3D shows names', t.join());
    await page.evaluate(() => { window.__spy = []; document.querySelector('#imgBtn').click(); }); await sleep(100); const im = await page.evaluate(() => { const l = window.__spy; window.__spy = null; return l.filter(x => x[1] === 'image' && x[0] === 'text').map(x => x[2]); }); check(t.length > 0 && t.every(n => im.includes(n)), 'the saved 3D picture has them too', im.join()); await click1('#mClose');
    await view('plan'); await menuClick(app, 'File', 'Export PDF…'); await page.waitForSelector('#pPrev svg'); const svg = await page.evaluate(() => document.querySelector('#pPrev').innerHTML); await click1('#mClose'); check(['Upper', 'Lower', 'Tall', 'Hider'].every(n => svg.includes(n)), 'the PDF has the names');
    const f1 = path.join(dir, 'Saved.fplan'); await stubDialogs(app, { save: f1 }); await menuClick(app, 'File', 'Save as…'); await page.waitForFunction(() => document.title.startsWith('Saved.fplan —')); const s1 = JSON.parse(fs.readFileSync(f1, 'utf8')).boxes; check(s1[0].label === 'Upper' && s1[0].color === GREEN && s1[2].label === 'Tall one', 'they are saved in the plan');

    // ---- damaged values ----
    const evil = '"><img src=x onerror="window.__evil=1">'; await open(PLAN([B('a', 0, 0, 40, 25, 0, 36, { label: { x: 1 }, color: evil }), B('b', 60, 0, 30, 25, 0, 60, { label: evil, color: '#zzzzzz' })])); await click1('#mClose'); await select(30, 25); await menuClick(app, 'File', 'Item list…'); await sleep(150);
    check(await page.evaluate(() => !window.__evil && !document.querySelector('#modalBox img, #selPanel img') && document.querySelector('#bName').value.startsWith('"><img') && document.querySelectorAll('.items tbody tr').length === 2), 'odd names and colors in a plan file do no harm'); await click1('#mClose'); await view('3d'); await view('plan');

    // ---- the item list ----
    const rows = () => page.evaluate(() => [...document.querySelectorAll('.items tbody tr')].map(r => [...r.cells].slice(1).map(c => c.textContent).join('|'))), modal = () => page.evaluate(() => getComputedStyle(document.querySelector('#modal')).display !== 'none'), note = () => page.evaluate(() => document.querySelector('#ilNote').textContent);
    await open(PLAN([])); await menuClick(app, 'File', 'Item list…'); await sleep(80); check(!(await modal()) && /Draw a box first/.test(await page.evaluate(() => document.querySelector('#toast').textContent)), 'an empty plan has no list');
    const W = { id: 'w', a: { x: 0, y: 100 }, b: { x: 200, y: 100 }, t: 6 }, C = { label: 'Cabinet', color: GREEN };
    await open(PLAN([B('1', 0, 0, 24, 24, 0, 36, C), B('2', 24, 0, 24, 24, 0, 36, C), B('3', 48, 0, 24, 24, 0, 36, C), B('4', 72, 0, 24, 24, 54, 84, C), B('5', 0, 50, 30, 20, 0, 20), B('6', 40, 50, 30.02, 28, 0, 66, { label: 'Fridge' }), B('7', 80, 50, 10, 10, 0, 10, { name: 'ABC10009_001_RACK_90101' })],
      { walls: [W, { ...W, id: 'x', a: { x: 0, y: 140 }, b: { x: 200, y: 140 }, invis: true }], openings: [{ id: 'o', wallId: 'w', kind: 'door', pos: 10, width: 32, sill: 0, head: 80 }, { id: 'q', wallId: 'x', kind: 'window', pos: 10, width: 32, sill: 30, head: 80 }] }));
    await click1('#listBtn'); let R = await rows();
    check(R.join(' ') === 'Cabinet|3|2\'-0"|2\'-0"|3\'-0"|0" Cabinet|1|2\'-0"|2\'-0"|2\'-6"|4\'-6" Door|1|2\'-8"|–|6\'-8"|0" Fridge|1|2\'-6"|2\'-4"|5\'-6"|0" Box without a name|1|2\'-6"|1\'-8"|1\'-8"|0"', 'every box, door and window is listed once, the same ones together, those without a name last', R.join(' '));
    check(/^7 items\. .*rounded to ½".*1 without a name/.test(await note()), 'the note says how many there are, how sizes are rounded and what has no name', await note());
    await click1('#ilParts'); R = await rows(); check(R.length === 6 && R.some(r => r.startsWith('RACK|1|')), 'boxes made from parts of a model can be put in', R.join(' ')); await click1('#ilParts');
    await click1('.items tbody tr'); check(!(await modal()) && /^3 items selected/.test(await page.evaluate(() => document.querySelector('#selPanel').textContent.trim())), 'a click on a line selects those items in the drawing');
    const pdf = async (n, paper = 'letter') => { const f = path.join(dir, n + '.pdf'); await stubDialogs(app, { save: f, ask: 'discard' }); await menuClick(app, 'File', 'Item list…'); await page.waitForSelector('#ilSave'); await page.evaluate(p => { document.querySelector('#ilPaper').value = p; }, paper); await click1('#ilSave'); await page.waitForFunction(() => getComputedStyle(document.querySelector('#modal')).display === 'none', null, { timeout: 15000 }); return fs.readFileSync(f); };
    const one = await pdf('one'); check(pages(one) === 1 && /\/MediaBox\s*\[\s*0 0 612 792\s*\]/.test(one.toString('latin1')), 'the PDF of a short list is one Letter page, upright');
    await open(PLAN(Array.from({ length: 80 }, (_, i) => B(String(i), i * 12, 0, 10 + i / 2, 20, 0, 30, { label: i % 9 ? `Item ${i}` : `A cabinet with a rather long name to see it go on to a second line ${i}` }))));
    const many = await pdf('many'), a4 = await pdf('a4', 'a4'); check(pages(many) === 3 && pages(a4) === 3, 'a long list goes on over several pages, with no blank ones', `${pages(many)} and ${pages(a4)}`);

    // ---- with an imported model ----
    await stubDialogs(app, { open: stp, save: base, ask: 'discard' }); await menuClick(app, 'File', 'New'); await page.waitForFunction(() => document.title.startsWith('Untitled')); await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 }); await click1('#stGo'); await page.waitForSelector('.sideGrid', { timeout: 60000 }); await click1('#mClose');
    await page.evaluate(() => { const e = document.querySelector('#uFloor'); e.value = '15"'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await menuClick(app, 'File', 'Save'); await page.waitForFunction(() => document.title.startsWith('Base.fplan —'));
    const M = JSON.parse(fs.readFileSync(base, 'utf8')); await open({ ...M, settings: { ...M.settings, showDims: false }, boxes: [B('bad', 5, 10, 40, 25, 0, 70, { label: 'Too tall', color: BLUE }), B('ok', 60, 10, 30, 25, 0, 30, { label: 'Stove', color: BLUE }), B('p', 60, 40, 15, 12, 0, 30, { name: 'ABC10_001_RACK_9' })] });
    const F = (await drawn()).filter(l => l[0] === 'fill' && l[7] > 20), of = (w, h) => F.filter(l => Math.abs(l[7] / l[8] - w / h) < 0.01).map(l => l[5]); check(of(40, 25)[0] === '#4a5263' && of(40, 25).includes('#f87171') && of(30, 25)[0] !== '#353b47' && !of(30, 25).includes('#f87171'), 'a box that goes into the model is red, whatever its color', `${of(40, 25)} / ${of(30, 25)}`);
    await select(15, 12); await page.fill('#bName', 'My rack'); await key('Enter'); let rk = await box('p'); check(rk.name === 'ABC10_001_RACK_9' && rk.label === 'My rack' && (await texts()).includes('My rack'), 'a box made from a part can get a name of its own and stays part of the model', JSON.stringify(rk));
    await select(30, 25); const room = await page.evaluate(() => document.querySelector('#fitBox').textContent); check(/to Too tall/.test(room), 'the room around a box names the box next to it', room.replace(/\s+/g, ' ').slice(0, 200));
  } finally { await app.close().catch(() => {}); }
  check(!errors.length, 'no page errors', errors.join(' | '));
}
