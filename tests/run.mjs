// npm run test:desktop [-- suite ...]: runs the desktop tests against the built app (run npm run build first).
// Suites: shell, parity, panels, rightside, itemmenu, help, files, damaged, stuck, oddsteps, pdf, step, snap, sides, floor, views, levels, levelsmodel, levelslines, move, fit, gaps, gaps3d, edit3d, fly, flyfree, measure3d, across3d, kept3d, model3d, ways, ways3d, sides3d, parts, seethrough, names, versions, wires, wires3d, water, water3d, weight, weightlist, weight3d. With no names, runs all of them.
// Also packed, only by name: it looks at the finished app in release/, so run npm run dist before it.
import fs from 'node:fs';
import path from 'node:path';
import { failed, root } from './lib.mjs';
import { damaged, oddsteps, stuck } from './damaged.mjs';
import { edit3d } from './edit3d.mjs';
import { files } from './files.mjs';
import { fit } from './fit.mjs';
import { floor } from './floor.mjs';
import { fly } from './fly.mjs';
import { flyfree } from './flyfree.mjs';
import { gaps, gaps3d } from './gaps.mjs';
import { help } from './help.mjs';
import { itemmenu } from './itemmenu.mjs';
import { levels, levelslines, levelsmodel } from './levels.mjs';
import { across3d, kept3d, measure3d, model3d } from './measure3d.mjs';
import { move } from './move.mjs';
import { names } from './names.mjs';
import { packed } from './packed.mjs';
import { panels, rightside } from './panels.mjs';
import { parity } from './parity.mjs';
import { parts, seethrough } from './parts.mjs';
import { pdf } from './pdf.mjs';
import { shell } from './shell.mjs';
import { sides } from './sides.mjs';
import { snap } from './snap.mjs';
import { step } from './step.mjs';
import { versions } from './versions.mjs';
import { views } from './views.mjs';
import { water, water3d } from './water.mjs';
import { sides3d, ways, ways3d } from './ways.mjs';
import { weight, weight3d, weightlist } from './weight.mjs';
import { wires, wires3d } from './wires.mjs';

const suites = { shell, parity, panels, rightside, itemmenu, help, files, damaged, stuck, oddsteps, pdf, step, snap, sides, floor, views, levels, levelsmodel, levelslines, move, fit, gaps, gaps3d, edit3d, fly, flyfree, measure3d, across3d, kept3d, model3d, ways, ways3d, sides3d, parts, seethrough, names, versions, wires, wires3d, water, water3d, weight, weightlist, weight3d, packed };
const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(suites).filter(n => n !== 'packed');

if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) { console.error('No dist/ folder: run npm run build first.'); process.exit(1); }
for (const name of want) {
  if (!suites[name]) { console.error(`Unknown suite ${name}`); process.exit(1); }
  await suites[name]();
}
console.log(failed() ? `\n${failed()} check(s) failed` : '\nAll checks passed');
process.exit(failed() ? 1 : 0);
