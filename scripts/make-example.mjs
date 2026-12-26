// npm run example: makes examples/Camper-van.fplan and the pictures of the README (docs/*.png), with the real app in a hidden window. Run
// npm run build first.
// The van in them doesn't exist: every number in it was made up here. Pictures of other models don't belong in the README, and neither do
// plans made with them: most CAD files may not be shared, and a plan has the shapes and the part names in it.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { launch, root, shapesRead, sleep, tempDir } from '../tests/lib.mjs';
import { stubDialogs } from '../tests/files.mjs';
import { menuClick } from '../tests/shell.mjs';
import { makeStep } from '../tests/stepfixture.mjs';
import { kit } from '../tests/views.mjs';

// ---- the van, in inches: x from the front bumper back, y from the middle to the passenger's side, z from the ground ----
const FRONT = 46, REAR = 196, HUB = 14.5, FLOOR = 28;   // the axles, the middle of the wheels, the top of the cargo floor
const arch = (x, r, z) => { const a = Math.asin((z - HUB) / r), n = 12; return Array.from({ length: n + 1 }, (_, i) => { const t = Math.PI - a - (Math.PI - 2 * a) * i / n; return [x + r * Math.cos(t), i % n ? HUB + r * Math.sin(t) : z]; }); };
const both = f => [-1, 1].flatMap(s => f(s, s < 0 ? 'LH' : 'RH'));   // the driver's side, and the passenger's
const wide = (s, near, w) => (s < 0 ? -near - w : near);             // where something of that width starts, that far from the middle
const skin = (name, s, profile, w = 0.75, near = 38) => ({ name, profile, width: w, at: [0, wide(s, near, w), 0] });
const POSTS = [108, 136, 158, 180, 212, 236];
const VAN = {
  units: 'in', root: 'MADE-UP VAN',
  groups: [
    { name: 'BODY', parts: [
      { name: 'CARGO_FLOOR', size: [156, 76, 1], at: [84, -38, 27] }, { name: 'CARGO_STEP', size: [1, 76, 5], at: [84, -38, 22] },
      skin('SIDE_PANEL_LH', -1, [[84, 20], ...arch(REAR, 19, 20), [240, 20], [240, 105], [84, 105]]),
      skin('SIDE_PANEL_RH', 1, [[134, 20], ...arch(REAR, 19, 20), [240, 20], [240, 105], [134, 105]]),
      skin('DOOR_PILLAR_RH', 1, [[84, 20], [92, 20], [92, 105], [84, 105]]), skin('DOOR_SILL_RH', 1, [[92, 20], [134, 20], [134, 28], [92, 28]]), skin('DOOR_HEADER_RH', 1, [[92, 99], [134, 99], [134, 105], [92, 105]]),
      { name: 'SLIDING_DOOR', size: [43, 1, 72], at: [136, 39.25, 27] },
      { name: 'ROOF_PANEL', profile: [[62, 97], [79.4, 104], [240, 104], [240, 105], [79, 105], [62, 98]], width: 76, at: [0, -38, 0] },
      ...POSTS.flatMap(x => both((s, n) => (x === 108 && s > 0 ? [] : [{ name: `POST_${n}_${x}`, size: [1.5, 1.5, 76], at: [x, wide(s, 36.5, 1.5), FLOOR] }]))),
      ...POSTS.map(x => ({ name: `ROOF_BOW_${x}`, size: [1.5, 73, 1.5], at: [x, -36.5, 102.5] })),
      ...both((s, n) => [{ name: `WHEEL_WELL_${n}`, profile: arch(REAR, 20, FLOOR).reverse(), width: 11, at: [0, wide(s, 27, 11), 0] }]),
      ...both((s, n) => [{ name: `REAR_DOOR_${n}`, size: [1.25, 37.5, 77], at: [240, wide(s, 0.25, 37.5), 27] }]),
    ] },
    { name: 'CAB', parts: [
      { name: 'CAB_FLOOR', size: [76, 73, 1], at: [8, -36.5, 21] }, { name: 'FIREWALL', size: [1, 73, 31], at: [39, -36.5, 22] }, { name: 'FRONT_PANEL', size: [1, 73, 24], at: [7, -36.5, 22] },
      { name: 'HOOD', profile: [[7, 45], [40, 53], [40, 54], [7, 46]], width: 73, at: [0, -36.5, 0] },
      ...both((s, n) => [
        skin(`DOOR_PANEL_${n}`, s, [[7, 20], ...arch(FRONT, 19, 20), [84, 20], [84, 56], [42, 56], [40, 53], [7, 45]]), skin(`WINDSHIELD_PILLAR_${n}`, s, [[41, 56], [45, 56], [66, 98], [62, 98]]),
        skin(`DOOR_FRAME_${n}`, s, [[80, 56], [84, 56], [84, 98], [80, 98]]), skin(`ROOF_SIDE_${n}`, s, [[62, 98], [84, 98], [84, 105], [79, 105]]), skin(`SIDE_WINDOW_${n}`, s, [[45, 56], [80, 56], [80, 98], [66, 98]], 0.25, 38.25),
        { name: `HEADLIGHT_${n}`, size: [1.5, 13, 8], at: [5.5, wide(s, 23, 13), 35] },
        { name: `SEAT_BASE_${n}`, size: [16, 16, 10], at: [58, s * 18 - 8, 22] }, { name: `SEAT_CUSHION_${n}`, profile: [[55, 32], [76, 32], [76, 37], [55, 39]], width: 20, at: [0, s * 18 - 10, 0] },
        { name: `SEAT_BACK_${n}`, profile: [[71, 37], [76, 37], [82.5, 64], [78.5, 64]], width: 20, at: [0, s * 18 - 10, 0] }, { name: `HEADREST_${n}`, size: [3.5, 12, 7], at: [79.5, s * 18 - 6, 65.5] },
      ]),
      { name: 'WINDSHIELD', profile: [[40.5, 54], [41, 54], [62.5, 97], [62, 97]], width: 73, at: [0, -36.5, 0] },
      { name: 'DASHBOARD', profile: [[41, 36], [46, 36], [54, 42], [54, 50], [41, 53]], width: 73, at: [0, -36.5, 0] },
      { name: 'STEERING_WHEEL', pipe: [15, 1.25], at: [59, -18, 49] }, { name: 'STEERING_COLUMN', size: [5, 3, 3], at: [54, -19.5, 47.5] },
      ...[25, 29, 33].map(z => ({ name: `GRILLE_${z}`, size: [1, 44, 2], at: [6, -22, z] })), { name: 'FRONT_BUMPER', size: [5, 73, 9], at: [2, -36.5, 13] },
    ] },
    { name: 'FRAME', parts: [
      ...both((s, n) => [{ name: `FRAME_RAIL_${n}`, size: [228, 4, 7], at: [10, wide(s, 16, 4), 14] }]),
      ...[88, 112, 168, 192, 232].map(x => ({ name: `CROSS_MEMBER_${x}`, size: [3, 72, 5], at: [x, -36, 22] })), { name: 'REAR_BUMPER', size: [5, 73, 5], at: [241.5, -36.5, 19] },
      ...[FRONT, REAR].flatMap(x => [{ name: `AXLE_${x}`, pipe: [4, 55], at: [x, -27.5, HUB], turn: 90 }, ...both((s, n) => [{ name: `WHEEL_${n}_${x}`, pipe: [29, 9], at: [x, wide(s, 27, 9), HUB], turn: 90 }, { name: `HUB_${n}_${x}`, pipe: [13, 9.6], at: [x, wide(s, 26.7, 9.6), HUB], turn: 90 }])]),
    ] },
  ],
};

// ---- the camper in it: x and y as above, heights from the cargo floor ----
const DX = -2, DY = 40.25, P = ([x, y, z]) => ({ x: x + DX, y: DY - y, z });   // where the import puts the van in the plan: its front bumper and its widest side at 0
const BLUE = '#3b82f6', TEAL = '#14b8a6', GREEN = '#22c55e', YELLOW = '#eab308', ORANGE = '#f97316', BROWN = '#a16207', PURPLE = '#a855f7', PINK = '#ec4899';
const box = (id, label, [x0, x1], [y0, y1], [z0, z1], color, more = {}) => ({ id, x: x0 + DX, y: DY - y1, w: x1 - x0, d: y1 - y0, z0, z1, label, color, ...more }), bare = { hideDims: true };
const boxes = [
  box('fridge', 'Fridge', [94, 118], [-36.5, -12.5], [0, 34], BLUE, { watts: 60, lbs: 75 }), box('sink', 'Sink', [118, 146], [-36.5, -14.5], [0, 36], ORANGE, { lbs: 85 }), box('drawers', 'Drawers', [146, 172], [-36.5, -14.5], [0, 36], BROWN, { lbs: 110 }),
  box('uppers', 'Upper cabinet', [94, 172], [-36.5, -24.5], [50, 72], BROWN, { lbs: 70, ...bare }), box('shower', 'Shower', [138, 170], [4.5, 36.5], [0, 72], TEAL, { lbs: 120 }), box('bed', 'Bed', [177, 237], [-36, 36], [28, 36], PURPLE, { lbs: 140 }),
  box('fresh', 'Fresh water tank', [180, 214], [8, 24], [0, 15], TEAL, { lbs: 24, ...bare }), box('heater', 'Water heater', [180, 200], [-26, -12], [0, 14], ORANGE, { watts: 40, lbs: 32, ...bare }), box('gray', 'Gray water tank', [118, 154], [-12, 12], [-15, -4], TEAL, { lbs: 26, ...bare }),
  box('battery', 'Battery', [216, 236], [-34, -22], [0, 10], GREEN, { lbs: 104, ...bare }), box('inverter', 'Inverter', [216, 236], [-18, -6], [0, 6], YELLOW, { watts: 1500, lbs: 42, ...bare }), box('charger', 'Solar charger', [216, 230], [0, 8], [0, 5], YELLOW, { watts: 400, lbs: 8, ...bare }),
  box('solar', 'Solar panel', [88, 156], [-22, 22], [79, 80.5], YELLOW, { watts: 400, lbs: 52, ...bare }), box('fan', 'Roof fan', [225, 239], [-7, 7], [77, 84], PINK, { watts: 40, lbs: 11, ...bare }),
];
const dev = (id, kind, n, at, more = {}) => ({ id, kind, n, ...P(at), ...more }), devices = [
  dev('fuses', 'panel', 1, [174.5, -36.5, 44]), ...[[1, 120], [2, 174.5], [3, 210]].map(([n, x]) => dev('light' + n, 'light', n, [x, 0, 74.5], { watts: 8 })), dev('outlet1', 'outlet', 1, [158, -36.5, 42], { watts: 600 }), dev('outlet2', 'outlet', 2, [212, 36.5, 42], { watts: 100 }),
  dev('pump', 'pump', 1, [175, 14, 2], { watts: 60, lbs: 5 }), dev('inlet', 'inlet', 1, [200, 39, 22]), dev('out', 'drainout', 1, [106, -6, -15]), dev('vent1', 'inlet', 2, [208, 39, 26], { label: 'Vent' }), dev('vent2', 'drainout', 2, [160, 6, -2], { label: 'Vent' }), dev('people', 'load', 1, [70, 0, 12], { label: 'Two people', lbs: 330 }), dev('things', 'load', 2, [172, 12, 20], { label: 'Clothes, food, tools', lbs: 260 }),
];
// A line from one thing to the next, through these points.
const joint = (id, p, pipes) => { const b = boxes.find(o => o.id === id); return b ? { t: 'box', id, o: { x: p.x - b.x, y: p.y - b.y, z: p.z - b.z0 } } : devices.some(o => o.id === id) ? { t: 'dev', id } : { t: 'pipe', id, p }; };
const lines = L => { const n = {}; return L.map(([id, sys, a, b, ...pts]) => { pts = pts.map(P); return { id, n: n[sys] = (n[sys] || 0) + 1, sys, pts, a: joint(a, pts[0]), b: joint(b, pts.at(-1)) }; }); };
const wires = lines([
  ['w1', '12', 'battery', 'fuses', [216, -30, 8], [174.5, -30, 8], [174.5, -36.5, 8], [174.5, -36.5, 44]], ['w2', '12', 'fuses', 'fridge', [174.5, -36.5, 44], [174.5, -36.5, 39], [106, -36.5, 39], [106, -36.5, 34]],
  ['w3', '12', 'fuses', 'light2', [174.5, -36.5, 44], [174.5, -36.5, 74.5], [174.5, 0, 74.5]], ['w4', '12', 'light2', 'light1', [174.5, 0, 74.5], [120, 0, 74.5]], ['w5', '12', 'light2', 'light3', [174.5, 0, 74.5], [210, 0, 74.5]],
  ['w6', '12', 'fuses', 'fan', [174.5, -36.5, 44], [174.5, -36.5, 71], [232, -36.5, 71], [232, 0, 71], [232, 0, 77]], ['w7', '12', 'fuses', 'pump', [174.5, -36.5, 44], [174.5, -36.5, 0.5], [174.5, 14, 0.5], [175, 14, 0.5], [175, 14, 2]],
  ['w8', 'pv', 'solar', 'charger', [156, 12, 79.5], [175, 12, 79.5], [175, 36.5, 79.5], [175, 36.5, 9], [222, 36.5, 9], [222, 4, 9], [222, 4, 5]], ['w9', '12', 'charger', 'battery', [226, 2, 5], [226, 2, 9], [226, -22, 9]],
  ['w10', '12', 'battery', 'inverter', [230, -22, 4], [230, -18, 4]], ['w11', '120', 'inverter', 'outlet1', [216, -9, 4], [176, -9, 4], [176, -36.5, 4], [176, -36.5, 42], [158, -36.5, 42]], ['w12', '120', 'inverter', 'outlet2', [233, -6, 4], [233, 36.5, 4], [233, 36.5, 42], [212, 36.5, 42]],
]), pipes = lines([
  ['p1', 'cold', 'fresh', 'pump', [180, 14, 2], [175, 14, 2]], ['p2', 'cold', 'pump', 'sink', [175, 14, 2], [175, -34, 2], [140, -34, 2], [140, -34, 32]], ['p3', 'cold', 'p2', 'shower', [175, 10, 2], [175, 10, 36], [167, 10, 36]], ['p4', 'cold', 'p2', 'heater', [175, -16, 2], [180, -16, 2]],
  ['p5', 'hot', 'heater', 'sink', [180, -22, 12], [173, -22, 12], [173, -31, 12], [143, -31, 12], [143, -31, 32]], ['p6', 'hot', 'p5', 'shower', [173, -22, 12], [173, 14, 12], [173, 14, 36], [167, 14, 36]],
  ['p7', 'drain', 'sink', 'gray', [132, -24, 28], [132, -24, -6], [132, -12, -6]], ['p8', 'drain', 'shower', 'gray', [146, 12, 0], [146, 12, -6]], ['p9', 'drain', 'gray', 'out', [118, -6, -13], [106, -6, -13], [106, -6, -15]], ['p10', 'fill', 'inlet', 'fresh', [200, 39, 22], [200, 20, 22], [200, 20, 13]],
  ['p11', 'vent', 'fresh', 'vent1', [208, 20, 15], [208, 20, 26], [208, 39, 26]], ['p12', 'vent', 'gray', 'vent2', [150, 6, -4], [150, 6, -2], [160, 6, -2]],
]), load = { front: 3150, rear: 2450, gross: 9000, maxFront: 4200, maxRear: 5500, track: 67, axles: { a: 'x', p: [FRONT + DX, REAR + DX], z: HUB - FLOOR } };

// ---- in the app: import the van, put the rest in the plan, and take the pictures ----
const { app, page, errors } = await launch({ args: ['--force-device-scale-factor=1.5'] }), dir = tempDir('fps-example-'), at = f => path.join(dir, f), out = process.argv[2] || root; for (const d of ['docs', 'examples']) fs.mkdirSync(path.join(out, d), { recursive: true });
try {
  const k = kit(page), click = k.click1, wait = (f, a) => page.waitForFunction(f, a, { timeout: 60000, polling: 50 }), main = (f, a) => app.evaluate(f, a);
  await main(({ BrowserWindow }, s) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setContentSize(...s); }, [1420, 860]);
  fs.writeFileSync(at('Made-up van.stp'), makeStep(VAN)); await main(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, at('Made-up van.stp'));
  await menuClick(app, 'File', 'Import STEP…'); await page.waitForSelector('#stTree .stRow', { timeout: 30000 }); await page.evaluate(() => { const i = document.querySelector('#stMin'); i.value = '0'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(100);
  await click('#stGo'); await page.waitForSelector('.sideGrid', { timeout: 60000 }); await click('#mClose'); await stubDialogs(app, { save: at('Van.fplan'), ask: 'discard' }); await menuClick(app, 'File', 'Save'); await wait(() => document.title.startsWith('Van.fplan —'));
  const plan = JSON.parse(fs.readFileSync(at('Van.fplan'), 'utf8')), u = plan.underlay, src = u.sources[0]; if (u.dx !== DX || u.dy !== DY) throw new Error('The van is somewhere else: ' + [u.dx, u.dy]);
  // The glass is made transparent. Parts go by their number in the model, which stands at its beginning (encodeGeo in src/step/store.js).
  const raw = zlib.inflateRawSync(Buffer.from(plan.stepData[src.geo], 'base64')), parts = JSON.parse(raw.subarray(12, 12 + raw.readUInt32LE(8)).toString()).inst.map(i => i.n);
  src.clear = parts.flatMap((n, i) => (/^(WINDSHIELD|SIDE_WINDOW_.H)$/.test(n) ? [{ n, i: [i] }] : [])); if (src.clear.length !== 3) throw new Error('No glass: ' + parts);
  u.dz = -FLOOR; Object.assign(plan, { boxes, devices, wires, pipes, load, sides: { front: 'left', back: 'right', left: 'front', right: 'back' } });

  const settings = { ...plan.settings, load: { hide: true } }, HIDE = { hide: true }; let count = 0;   // (the axles and the weights that were put in by themselves are one tick away)
  const open = async more => { const f = at(`Camper-van ${++count}.fplan`); fs.writeFileSync(f, JSON.stringify({ ...plan, settings: { ...settings, ...more } })); await stubDialogs(app, { open: f, ask: 'discard', save: path.join(out, 'examples', 'Camper-van.fplan') }); await menuClick(app, 'File', 'Open…'); await page.waitForFunction(n => document.title.startsWith(n), path.basename(f), { polling: 50 }); await shapesRead(page); await click('[data-tool="select"]'); };
  const photo = async () => Buffer.from(await main(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true })).toPNG().toString('base64')), 'base64');
  const shot = async name => { await photo(); await wait(() => !document.querySelector('#toast.show')); await sleep(1300); fs.writeFileSync(path.join(out, 'docs', name), await photo()); };   // (the first one can still be from before)
  const unfold = (...on) => page.evaluate(on => { for (const id of ['elecBox', 'waterBox', 'loadBox']) { const d = document.querySelector('#' + id)?.closest('details'); if (d) d.open = on.includes(id); } }, on), press = async p => { const [x, y] = k.px(p), r = await page.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(); return [r.left, r.top]; }); await page.mouse.click(r[0] + x, r[1] + y); };
  const PLAN = { x0: 0, x1: 244.5, z0: -79, z1: 0 }, SIDE = { x0: 0, x1: 244.5, z0: -28, z1: 84 };

  // The example itself, saved by the app.
  await open(); await menuClick(app, 'File', 'Save as…'); await wait(() => document.title.startsWith('Camper-van.fplan —'));
  const look = await page.evaluate(() => [...document.querySelectorAll('#side .num')].map(n => n.textContent).filter(Boolean)); console.log(look.join(' | ')); if (look.some(s => /look at/.test(s))) throw new Error('Something in the example needs a look');

  // The plan with the shower selected (how far it is from what is around it), and the driver's side with the wires and pipes.
  await open({ elec: HIDE, water: HIDE }); await unfold(); await k.view('plan', PLAN); await press([145, -10]); await shot('plan.png');
  await open({ showDims: false }); await unfold('elecBox', 'waterBox'); await k.view('front', SIDE); await shot('wiring.png');

  // 3D: the roof and the driver's side cut away, a little closer and more from the side than at first.
  await open(); await unfold('loadBox'); await click('#views button[data-mode="3d"]'); await wait(() => document.querySelector('#cv3')?.style.display === 'block'); await click('#fitBtn'); await click('[data-cut="top"]'); await click('[data-cut="front"]');
  await page.mouse.move(600, 500); await page.mouse.down({ button: 'right' }); await page.mouse.move(580, 495); await page.mouse.move(540, 480); await page.mouse.up({ button: 'right' }); for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100); await shot('3d.png');
  if (errors.length) throw new Error(errors.join(' | '));
} finally { await app.close(); }
