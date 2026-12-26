// Export PDF, Print and Save image. The key check: at ¼" = 1'-0", a 10'-0" wall is exactly 2½"
// (180 points) long on the PDF, in plan and in a side view, and the page is the paper size chosen.
import fs from 'node:fs';
import path from 'node:path';
import { check, launch, tempDir } from './lib.mjs';
import { stubDialogs } from './files.mjs';
import { RICH } from './parity.mjs';
import { readPdf } from './pdfread.mjs';
import { menuClick } from './shell.mjs';

const W = (id, ax, ay, bx, by) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 6, flip: false, hide: false });
// Two lone 10'-0" walls, one across and one down, 6" thick, 8'-0" high (the default).
const TEN = { v: 1, settings: {}, walls: [W('h', 0, 0, 120, 0), W('v', 240, 0, 240, 120)], openings: [], boxes: [], dims: [], labels: [], fills: [] };

const click = (page, sel) => page.evaluate(s => document.querySelector(s).click(), sel);
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;
const len = s => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
const modalGone = page => page.waitForFunction(() => getComputedStyle(document.querySelector('#modal')).display === 'none', null, { timeout: 15000 });

async function openPlan(app, page, plan, file) {
  fs.writeFileSync(file, JSON.stringify(plan));
  await stubDialogs(app, { open: file, ask: 'discard' });
  await menuClick(app, 'File', 'Open…');
  await page.waitForFunction(n => document.title.startsWith(n), path.basename(file), { timeout: 5000 });
}
async function openDialog(app, page, item = 'Export PDF…') {
  await menuClick(app, 'File', item);
  await page.waitForSelector('#pPrev svg', { timeout: 10000 });
}
const setOpts = (page, o) => page.evaluate(o => {
  for (const [id, v] of Object.entries(o)) {
    const el = document.querySelector(id);
    if (el.type === 'checkbox') el.checked = v; else el.value = v;
    el.dispatchEvent(new Event('change'));
  }
}, o);
const status = page => page.evaluate(() => document.querySelector('#pStatus').textContent);
async function savePdf(app, page, file) {
  await stubDialogs(app, { save: file });
  await click(page, '#pSave');
  await modalGone(page);
  return readPdf(fs.readFileSync(file));
}
const wallStrokes = (pdf, w) => pdf.strokes.filter(s => near(s.w, w, 0.01));

export async function pdf() {
  console.log('\nPDF, print and image');
  const dir = tempDir('fps-pdf-');
  const { app, page, errors } = await launch();
  try { await run(app, page, dir); } finally { await app.close().catch(() => {}); }
  check(!errors.length, 'no page errors', errors.join(' | '));
}

async function run(app, page, dir) {
  const labels = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label.replace(/&/g, '') === 'File')
    .submenu.items.map(i => i.label.replace(/&/g, '') + (i.accelerator ? ` (${i.accelerator})` : '')));
  check(['Export image…', 'Export PDF…', 'Print… (Ctrl+P)'].every(l => labels.includes(l)), 'File menu has Export image…, Export PDF… and Print… (Ctrl+P)');
  check(await page.evaluate(() => !!document.querySelector('#imgBtn + #pdfBtn')), 'toolbar has a PDF button after Image');

  await openPlan(app, page, TEN, path.join(dir, 'Ten.fplan'));
  const title0 = await page.evaluate(() => document.title);
  const screen0 = await page.evaluate(() => document.querySelector('#cv').toDataURL());

  // Defaults: the largest standard scale that fits, landscape for a wide drawing.
  await openDialog(app, page);
  const def = await page.evaluate(() => ({ paper: pPaper.value, orient: pOrient.value, scale: pScale.value, save: !pSave.disabled }));
  await setOpts(page, { '#pScale': '1/2' });
  const bigger = await status(page), biggerOff = await page.evaluate(() => pSave.disabled && pPrint.disabled);
  check(def.paper === 'letter' && def.orient === 'land' && def.scale === '3/8' && def.save && bigger.startsWith('Too big') && biggerOff,
    'default is the largest scale that fits (⅜"); ½" is too big and turns Save and Print off', JSON.stringify(def));

  // ¼" = 1'-0" on Letter landscape.
  await setOpts(page, { '#pScale': '1/4' });
  const p1 = await savePdf(app, page, path.join(dir, 'quarter.pdf'));
  check(p1.pages === 1 && near(p1.width, 792, 0.5) && near(p1.height, 612, 0.5), 'Letter landscape PDF: one page, 11 × 8½ in', `${p1.width} × ${p1.height} pt`);
  const w1 = wallStrokes(p1, 9);   // 6" thick at ¼" scale = 1/8 in = 9 pt
  const across = w1.find(s => near(s.a[1], s.b[1])), down = w1.find(s => near(s.a[0], s.b[0]));
  check(w1.length === 2 && across && down && near(len(across), 180) && near(len(down), 180),
    'at ¼" = 1\'-0", both 10\'-0" walls measure exactly 2½ in (180 pt), and are 1/8 in thick', w1.map(s => len(s).toFixed(3)).join(', '));
  const t1 = (await page.evaluate(() => document.title)) === title0, s1 = (await page.evaluate(() => document.querySelector('#cv').toDataURL())) === screen0;
  check(t1 && s1, 'exporting leaves the plan unchanged (not marked as edited) and the screen as it was');

  // ½" scale on Tabloid landscape: twice as long.
  await openDialog(app, page);
  await setOpts(page, { '#pPaper': 'tabloid', '#pOrient': 'land', '#pScale': '1/2' });
  const p2 = await savePdf(app, page, path.join(dir, 'half.pdf'));
  const w2 = wallStrokes(p2, 18);
  check(near(p2.width, 1224, 0.5) && near(p2.height, 792, 0.5) && w2.length === 2 && w2.every(s => near(len(s), 360)),
    'Tabloid landscape at ½" = 1\'-0": 17 × 11 in page, walls exactly 5 in', `${p2.width} × ${p2.height}; ${w2.map(s => len(s).toFixed(3))}`);

  // Other paper sizes.
  const sizes = [['archD', 'land', 2592, 1728], ['a4', 'port', 595.28, 841.89], ['a3', 'land', 1190.55, 841.89]];
  const got = [];
  for (const [paper, orient, w, h] of sizes) {
    await openDialog(app, page);
    if (paper === 'archD') check(await page.evaluate(() => pPaper.value) === 'tabloid', 'the dialog remembers the last paper used');
    await setOpts(page, { '#pPaper': paper, '#pOrient': orient, '#pScale': '1/4' });
    const p = await savePdf(app, page, path.join(dir, `${paper}.pdf`));
    const ws = wallStrokes(p, 9);
    got.push({ paper, ok: near(p.width, w, 1) && near(p.height, h, 1) && ws.length === 2 && ws.every(s => near(len(s), 180)),
      info: `${paper} ${p.width.toFixed(2)} × ${p.height.toFixed(2)} pt, walls ${ws.map(s => len(s).toFixed(3))}` });
  }
  check(got.every(g => g.ok), 'ARCH D, A4 and A3 pages are the right size, still exactly to scale', got.filter(g => !g.ok).map(g => g.info).join('; '));

  // A side view to scale: the front of the 10'-0" × 8'-0" wall is 2½ × 2 in at ¼".
  await click(page, '#views button[data-mode="front"]');
  await openDialog(app, page);
  await setOpts(page, { '#pPaper': 'letter', '#pOrient': 'land', '#pScale': '1/4' });
  const p3 = await savePdf(app, page, path.join(dir, 'front.pdf'));
  check(p3.fills.some(f => near(f.x1 - f.x0, 180, 0.05) && near(f.y1 - f.y0, 144, 0.05)), 'Front view at ¼": the 10\'-0" × 8\'-0" wall is exactly 2½ × 2 in');
  // From above and from below both walls show, 6" thick: 2½ × ⅛ in and ⅛ × 2½ in.
  for (const m of ['top', 'bottom']) {
    await click(page, `#views button[data-mode="${m}"]`); await openDialog(app, page); await setOpts(page, { '#pPaper': 'letter', '#pOrient': 'land', '#pScale': '1/4' });
    const q = await savePdf(app, page, path.join(dir, m + '.pdf')), has = (w, h) => q.fills.some(f => near(f.x1 - f.x0, w, 0.05) && near(f.y1 - f.y0, h, 0.05)); check(has(180, 9) && has(9, 180), `${m} view at ¼": both 10'-0" walls are exactly 2½ in long`);
  }
  await click(page, '#views button[data-mode="plan"]');

  // Print: the same page goes to the printer at the paper size with no margins.
  await app.evaluate(({ BrowserWindow }) => {
    globalThis.__prints = [];
    Object.getPrototypeOf(BrowserWindow.getAllWindows()[0].webContents).print = function (o, cb) { globalThis.__prints.push({ o, url: this.getURL() }); cb(true, ''); };
  });
  await openDialog(app, page, 'Print…');
  const primary = await page.evaluate(() => document.querySelector('#modalBox .btnrow .primary').id);
  await setOpts(page, { '#pPaper': 'letter', '#pOrient': 'land', '#pScale': '1/4' });
  await click(page, '#pPrint');
  await modalGone(page);
  const pr = await app.evaluate(() => globalThis.__prints);
  check(primary === 'pPrint' && pr.length === 1 && pr[0].o.pageSize.width === 279400 && pr[0].o.pageSize.height === 215900 && pr[0].o.margins.marginType === 'none' && /page\.html$/.test(pr[0].url),
    'Print… sends an 11 × 8½ in page with no margins to the print dialog', JSON.stringify(pr[0]?.o.pageSize));

  // Image: Save image… writes a PNG.
  const png = path.join(dir, 'plan.png');
  await stubDialogs(app, { save: png });
  await click(page, '#imgBtn');
  await page.waitForSelector('#saveImg', { timeout: 5000 });
  await click(page, '#saveImg');
  await modalGone(page);
  const b = fs.existsSync(png) ? fs.readFileSync(png) : Buffer.alloc(0);
  check(b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && b.readUInt32BE(16) > 100 && b.readUInt32BE(20) > 100,
    'Image → Save image… writes a PNG file', b.length ? `${b.readUInt32BE(16)} × ${b.readUInt32BE(20)}` : 'no file');

  // A rich plan in every flat view: the page SVG is well-formed and has no bad numbers.
  await openPlan(app, page, RICH, path.join(dir, 'Rich.fplan'));
  const bad = [];
  for (const m of ['plan', 'front', 'back', 'left', 'right', 'top', 'bottom']) {
    await click(page, `#views button[data-mode="${m}"]`);
    await click(page, '#pdfBtn');
    await page.waitForSelector('#pPrev svg', { timeout: 10000 });
    const r = await page.evaluate(() => {
      const svg = document.querySelector('#pPrev').innerHTML;
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      return { ok: !doc.querySelector('parsererror'), nan: /NaN|undefined|Infinity/.test(svg), paths: doc.querySelectorAll('path').length, texts: doc.querySelectorAll('text').length };
    });
    if (!r.ok || r.nan || r.paths < 5 || r.texts < 5) bad.push(`${m} ${JSON.stringify(r)}`);
    if (m === 'plan') {
      await setOpts(page, { '#pScale': 'fit' });
      const st = await status(page), nts = await page.evaluate(() => document.querySelector('#pPrev').innerHTML.includes('Not to scale') && !pSave.disabled);
      check(st.startsWith('Shrunk to fit') && nts, 'Fit to page shrinks the drawing and labels the page "Not to scale"');
      await setOpts(page, { '#pScale': '3/2' });
      check((await status(page)).startsWith('Too big'), 'a drawing too big for the paper says so');
    }
    await click(page, '#mClose');
  }
  check(!bad.length, 'the pages of a rich plan are valid SVG with no bad numbers in every flat view', bad.join('; '));

  await click(page, '#views button[data-mode="3d"]');
  await click(page, '#pdfBtn');
  const msg = await page.evaluate(() => document.querySelector('#modal h2')?.textContent || document.querySelector('h2')?.textContent);
  check(/flat view/.test(msg || ''), 'PDF in the 3D view asks for a flat view instead', msg);
  await click(page, '#mClose');
}
