// Writes small STEP (AP214) test files: an assembly of box-shaped solids, in mm or inches, with
// placements (moves and turns about the vertical axis). Sizes and positions are given in inches.
//   makeStep({ units: 'mm', root: 'TEST VAN', groups: [{ name, parts: [{ name, size: [x,y,z], at: [x,y,z], turn: deg }] }] })
// A part with pipe: [diameter, length] instead of size is a round tube along x (a cylinder face with
// two end circles, and flat end caps), like brake pipes and sealant beads in car CAD data.
// A part with profile: [[x, z], …] and width instead of size is that outline (seen from the front, counter-clockwise) made as wide as that along y.
// A part listed twice with the same name and placement is a duplicate. An entry with parts instead of a size is an
// assembly inside the group (or inside another assembly); listed twice, the second is the same one in another place.
export function makeStep({ units = 'mm', root = 'ASSEMBLY', groups = [] }) {
  const k = units === 'mm' ? 25.4 : 1;   // file units per inch
  const L = [];
  let n = 0;
  const e = s => { n++; L.push(`#${n}=${s};`); return n; };
  const f = v => { const s = String(Math.round(v * k * 1e6) / 1e6); return s.includes('.') || s.includes('e') ? s : s + '.'; };
  const pt = (x, y, z) => e(`CARTESIAN_POINT('',(${f(x)},${f(y)},${f(z)}))`);
  const d = (x, y, z) => e(`DIRECTION('',(${[x, y, z].map(v => Number(v).toFixed(6)).join(',')}))`);
  const axis = (o, z, x) => e(`AXIS2_PLACEMENT_3D('',#${pt(...o)},#${d(...z)},#${d(...x)})`);

  const ac = e("APPLICATION_CONTEXT('automotive design')");
  e(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${ac})`);
  const pc = e(`PRODUCT_CONTEXT('',#${ac},'mechanical')`);
  const pdc = e(`PRODUCT_DEFINITION_CONTEXT('part definition',#${ac},'design')`);
  let ctx;
  if (units === 'mm') {
    const u = e('(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))');
    const a = e('(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))');
    const s = e('(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())');
    const unc = e(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),#${u},'distance_accuracy_value','')`);
    ctx = e(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc})) GLOBAL_UNIT_ASSIGNED_CONTEXT((#${u},#${a},#${s})) REPRESENTATION_CONTEXT('',''))`);
  } else {
    const mm = e('(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))');
    const lm = e(`LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(25.4),#${mm})`);
    const de = e('DIMENSIONAL_EXPONENTS(1.,0.,0.,0.,0.,0.,0.)');
    const u = e(`(CONVERSION_BASED_UNIT('INCH',#${lm}) LENGTH_UNIT() NAMED_UNIT(#${de}))`);
    const a = e('(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))');
    const s = e('(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())');
    const unc = e(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),#${u},'distance_accuracy_value','')`);
    ctx = e(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc})) GLOBAL_UNIT_ASSIGNED_CONTEXT((#${u},#${a},#${s})) REPRESENTATION_CONTEXT('',''))`);
  }

  // A product with its shape representation; returns { pd, sr, ax } (ax = its origin placement).
  function product(name, items = []) {
    const p = e(`PRODUCT('${name}','${name}','',(#${pc}))`);
    const pf = e(`PRODUCT_DEFINITION_FORMATION('','',#${p})`);
    const pd = e(`PRODUCT_DEFINITION('design','',#${pf},#${pdc})`);
    const pds = e(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);
    const ax = axis([0, 0, 0], [0, 0, 1], [1, 0, 0]);
    const sr = e(`SHAPE_REPRESENTATION('',(#${[ax, ...items].join(',#')}),#${ctx})`);
    e(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${sr})`);
    return { pd, sr, ax };
  }
  // A box solid from (0,0,0) to size, in the part's own frame.
  function boxPart(name, [a, b, c]) {
    const P = []; for (let i = 0; i < 8; i++) P.push(pt(i & 1 ? a : 0, i & 2 ? b : 0, i & 4 ? c : 0));
    const V = P.map(p => e(`VERTEX_POINT('',#${p})`));
    const edges = new Map();
    const edge = (i, j) => {
      const key = Math.min(i, j) + '-' + Math.max(i, j);
      if (!edges.has(key)) {
        const lo = Math.min(i, j), hi = Math.max(i, j);
        const q = [lo, hi].map(t => [t & 1 ? a : 0, t & 2 ? b : 0, t & 4 ? c : 0]);
        const dv = [0, 1, 2].map(r => q[1][r] - q[0][r]), len = Math.hypot(...dv);
        const vec = e(`VECTOR('',#${d(...dv.map(v => v / len))},${f(len)})`);
        const line = e(`LINE('',#${pt(...q[0])},#${vec})`);
        edges.set(key, e(`EDGE_CURVE('',#${V[lo]},#${V[hi]},#${line},.T.)`));
      }
      return e(`ORIENTED_EDGE('',*,*,#${edges.get(key)},${i < j ? '.T.' : '.F.'})`);
    };
    // corners counter-clockwise seen from outside, with the outward normal and a direction in the face
    const faces = [[[0, 2, 3, 1], [0, 0, -1], [1, 0, 0]], [[4, 5, 7, 6], [0, 0, 1], [1, 0, 0]], [[0, 1, 5, 4], [0, -1, 0], [1, 0, 0]],
      [[2, 6, 7, 3], [0, 1, 0], [1, 0, 0]], [[0, 4, 6, 2], [-1, 0, 0], [0, 1, 0]], [[1, 3, 7, 5], [1, 0, 0], [0, 1, 0]]];
    const F = faces.map(([c4, nrm, x]) => {
      const loop = e(`EDGE_LOOP('',(#${c4.map((v, i) => edge(v, c4[(i + 1) % 4])).join(',#')}))`);
      const bound = e(`FACE_OUTER_BOUND('',#${loop},.T.)`);
      const o = [c4[0] & 1 ? a : 0, c4[0] & 2 ? b : 0, c4[0] & 4 ? c : 0];
      const plane = e(`PLANE('',#${axis(o, nrm, x)})`);
      return e(`ADVANCED_FACE('',(#${bound}),#${plane},.T.)`);
    });
    const shell = e(`CLOSED_SHELL('',(#${F.join(',#')}))`);
    const brep = e(`MANIFOLD_SOLID_BREP('${name}',#${shell})`);
    const bax = axis([0, 0, 0], [0, 0, 1], [1, 0, 0]);
    const absr = e(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(#${brep},#${bax}),#${ctx})`);
    const pr = product(name);
    e(`SHAPE_REPRESENTATION_RELATIONSHIP('','',#${pr.sr},#${absr})`);
    return pr;
  }
  // An outline in x and z, from y = 0 to its width.
  function profilePart(name, pts, wide) {
    const m = pts.length, P = [...pts.map(([x, z]) => [x, 0, z]), ...pts.map(([x, z]) => [x, wide, z])], V = P.map(p => e(`VERTEX_POINT('',#${pt(...p)})`)), edges = new Map();
    const dir = (i, j) => { const v = [0, 1, 2].map(r => P[j][r] - P[i][r]), len = Math.hypot(...v); return { u: v.map(q => q / len), len }; };
    const edge = (i, j) => {
      const lo = Math.min(i, j), hi = Math.max(i, j), key = lo + '-' + hi;
      if (!edges.has(key)) { const { u, len } = dir(lo, hi), line = e(`LINE('',#${pt(...P[lo])},#${e(`VECTOR('',#${d(...u)},${f(len)})`)})`); edges.set(key, e(`EDGE_CURVE('',#${V[lo]},#${V[hi]},#${line},.T.)`)); }
      return e(`ORIENTED_EDGE('',*,*,#${edges.get(key)},${i < j ? '.T.' : '.F.'})`);
    };
    const face = (loop, nrm, x) => { const lp = e(`EDGE_LOOP('',(#${loop.map((v, i) => edge(v, loop[(i + 1) % loop.length])).join(',#')}))`); return e(`ADVANCED_FACE('',(#${e(`FACE_OUTER_BOUND('',#${lp},.T.)`)}),#${e(`PLANE('',#${axis(P[loop[0]], nrm, x)})`)},.T.)`); };
    const all = [...pts.keys()], F = [face(all, [0, -1, 0], [1, 0, 0]), face(all.map(i => m + i).reverse(), [0, 1, 0], [1, 0, 0]), ...all.map(i => { const j = (i + 1) % m, { u } = dir(i, j); return face([i, m + i, m + j, j], [u[2], 0, -u[0]], u); })];
    const brep = e(`MANIFOLD_SOLID_BREP('${name}',#${e(`CLOSED_SHELL('',(#${F.join(',#')}))`)})`), absr = e(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(#${brep},#${axis([0, 0, 0], [0, 0, 1], [1, 0, 0])}),#${ctx})`), pr = product(name);
    e(`SHAPE_REPRESENTATION_RELATIONSHIP('','',#${pr.sr},#${absr})`);
    return pr;
  }
  // A pipe along x from (0,0,0) to (len,0,0).
  function pipePart(name, [dia, len]) {
    const r = dia / 2;
    const c0 = e(`CIRCLE('',#${axis([0, 0, 0], [1, 0, 0], [0, 1, 0])},${f(r)})`), c1 = e(`CIRCLE('',#${axis([len, 0, 0], [1, 0, 0], [0, 1, 0])},${f(r)})`);
    const v0 = e(`VERTEX_POINT('',#${pt(0, r, 0)})`), v1 = e(`VERTEX_POINT('',#${pt(len, r, 0)})`);
    const e0 = e(`EDGE_CURVE('',#${v0},#${v0},#${c0},.T.)`), e1 = e(`EDGE_CURVE('',#${v1},#${v1},#${c1},.T.)`);
    const loop = (ed, sense) => e(`EDGE_LOOP('',(#${e(`ORIENTED_EDGE('',*,*,#${ed},${sense})`)}))`);
    const cyl = e(`CYLINDRICAL_SURFACE('',#${axis([0, 0, 0], [1, 0, 0], [0, 1, 0])},${f(r)})`);
    const side = e(`ADVANCED_FACE('',(#${e(`FACE_BOUND('',#${loop(e0, '.F.')},.T.)`)},#${e(`FACE_BOUND('',#${loop(e1, '.T.')},.T.)`)}),#${cyl},.T.)`);
    const cap0 = e(`ADVANCED_FACE('',(#${e(`FACE_OUTER_BOUND('',#${loop(e0, '.F.')},.T.)`)}),#${e(`PLANE('',#${axis([0, 0, 0], [-1, 0, 0], [0, 1, 0])})`)},.T.)`);
    const cap1 = e(`ADVANCED_FACE('',(#${e(`FACE_OUTER_BOUND('',#${loop(e1, '.T.')},.T.)`)}),#${e(`PLANE('',#${axis([len, 0, 0], [1, 0, 0], [0, 1, 0])})`)},.T.)`);
    const brep = e(`MANIFOLD_SOLID_BREP('${name}',#${e(`CLOSED_SHELL('',(#${side},#${cap0},#${cap1}))`)})`);
    const absr = e(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(#${brep},#${axis([0, 0, 0], [0, 0, 1], [1, 0, 0])}),#${ctx})`);
    const pr = product(name);
    e(`SHAPE_REPRESENTATION_RELATIONSHIP('','',#${pr.sr},#${absr})`);
    return pr;
  }
  // Place child in parent at `at`, turned `turn` degrees about the vertical axis.
  let occ = 0;
  function place(parent, child, name, at = [0, 0, 0], turn = 0) {
    const t = turn * Math.PI / 180;
    const ax2 = axis(at, [0, 0, 1], [Math.cos(t), Math.sin(t), 0]);
    const nauo = e(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${++occ}','${name}','',#${parent.pd},#${child.pd},$)`);
    const pds = e(`PRODUCT_DEFINITION_SHAPE('','',#${nauo})`);
    const idt = e(`ITEM_DEFINED_TRANSFORMATION('','',#${child.ax},#${ax2})`);
    const rr = e(`(REPRESENTATION_RELATIONSHIP('','',#${child.sr},#${parent.sr}) REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(#${idt}) SHAPE_REPRESENTATION_RELATIONSHIP())`);
    e(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(#${rr},#${pds})`);
  }

  const top = product(root);
  const made = new Map();
  const fill = (parent, parts) => {
    for (const p of parts) {
      const key = p.name + '|' + JSON.stringify(p.parts || p.size || p.pipe || [p.profile, p.width]);
      if (!made.has(key)) { if (p.parts) { const a = product(p.name); made.set(key, a); fill(a, p.parts); } else made.set(key, p.pipe ? pipePart(p.name, p.pipe) : p.profile ? profilePart(p.name, p.profile, p.width) : boxPart(p.name, p.size)); }
      place(parent, made.get(key), p.name, p.at, p.turn || 0);
    }
  };
  for (const g of groups) {
    const gp = product(g.name);
    place(top, gp, g.name);
    fill(gp, g.parts);
  }
  return ['ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('Floor Plan Sketcher test file'),'2;1');",
    "FILE_NAME('test.stp','2026-12-19T00:00:00',(''),(''),'test','Floor Plan Sketcher tests','');",
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));", 'ENDSEC;', 'DATA;', ...L, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n');
}

// The test van, in mm: a floor, two side walls (the left one listed twice: a duplicate), four small
// bolts, a ¼" brake pipe 40" long, and a cabinet turned 90°. Everything in inches here.
export const VAN = {
  units: 'mm', root: 'TEST VAN',
  groups: [
    { name: 'ABC00001/001-BODY STRUCTURE (View)', parts: [
      { name: 'FLOOR_PANEL_101', size: [100, 60, 1], at: [0, -30, 10] },
      { name: 'SIDE_WALL_LH_201', size: [100, 1, 50], at: [0, 29, 11] },
      { name: 'SIDE_WALL_LH_202', size: [100, 1, 50], at: [0, 29, 11] },
      { name: 'SIDE_WALL_RH_301', size: [100, 1, 50], at: [0, -30, 11] },
      ...[0, 1, 2, 3].map(i => ({ name: `BOLT_M6_${400 + i}`, size: [0.5, 0.5, 1], at: [10 + i * 20, 0, 11] })),
      { name: 'BRAKE_PIPE_901', pipe: [0.25, 40], at: [5, -10, 12] },
    ] },
    { name: 'ABC00002/001-EQUIPMENT (View)', parts: [
      { name: 'CABINET_501', size: [20, 10, 30], at: [70, -20, 11], turn: 90 },
    ] },
  ],
};
// A second file, in inches: a roof, plus the same floor panel as the van file (a duplicate across files).
export const ROOF = {
  units: 'in', root: 'TEST ROOF',
  groups: [
    { name: 'ROOF', parts: [{ name: 'ROOF_PANEL_601', size: [100, 60, 1], at: [0, -30, 61] }] },
    { name: 'FLOOR COPY', parts: [{ name: 'FLOOR_PANEL_777', size: [100, 60, 1], at: [0, -30, 10] }] },
  ],
};
// A model whose floor is not its lowest point: a frame at 0–6", a ¼" floor sheet whose top is at 15", walls to 75"
// and a roof, plus a tank under the floor (5–13").
export const RAISED = {
  units: 'in', root: 'RAISED VAN',
  groups: [
    { name: 'BODY', parts: [
      { name: 'FRAME_1', size: [100, 60, 6], at: [0, -30, 0] },
      { name: 'FLOOR_2', size: [100, 60, 0.25], at: [0, -30, 14.75] },
      { name: 'WALL_LH_3', size: [100, 1, 60], at: [0, 29, 15] },
      { name: 'WALL_RH_4', size: [100, 1, 60], at: [0, -30, 15] },
      { name: 'ROOF_5', size: [100, 60, 1], at: [0, -30, 75] },
    ] },
    { name: 'TANKS', parts: [{ name: 'TANK_6', size: [20, 20, 8], at: [10, -10, 5] }] },
  ],
};
// The same with a rib under the roof, in the plan only at y 45–55: there the ceiling is at 70" instead of 75".
export const RIBBED = { ...RAISED, groups: [...RAISED.groups, { name: 'RIBS', parts: [{ name: 'RIB_7', size: [100, 10, 5], at: [0, -25, 70] }] }] };
// One to look at from above and below. Its floor sheet is 14–15" up, with walls to 75" on it and a roof (75–76") that has three bows under it
// (2" wide, from 73½") and a vent on it (5" high, at x 82–96 and y 39–53 in the plan). Under the floor: two rails (4–14"), a battery beside one of them (6–14") and four wheels down to 0. In the plan: rails
// at y 14–18 and 42–46, the battery at x 30–50 and y 18–30, wheels at x 10–24 and 76–90 along both edges, bows at x 20–22, 50–52 and 80–82.
export const FRAMED = {
  units: 'in', root: 'FRAMED VAN',
  groups: [
    { name: 'BODY', parts: [{ name: 'FLOOR_1', size: [100, 60, 1], at: [0, -30, 14] }, { name: 'WALL_LH_2', size: [100, 1, 60], at: [0, 29, 15] }, { name: 'WALL_RH_3', size: [100, 1, 60], at: [0, -30, 15] }] },
    { name: 'ROOF', parts: [{ name: 'ROOF_4', size: [100, 60, 1], at: [0, -30, 75] }, ...[20, 50, 80].map((x, i) => ({ name: `BOW_${'ABC'[i]}_5`, size: [2, 58, 1.5], at: [x, -29, 73.5] })), { name: 'VENT_10', size: [14, 14, 5], at: [82, -23, 76] }] },
    { name: 'FRAME', parts: [{ name: 'RAIL_LH_6', size: [100, 4, 10], at: [0, 12, 4] }, { name: 'RAIL_RH_7', size: [100, 4, 10], at: [0, -16, 4] }, { name: 'BATTERY_8', size: [20, 12, 8], at: [30, 0, 6] },
      ...[[10, 24], [76, 24], [10, -30], [76, -30]].map(([x, y], i) => ({ name: `WHEEL_${'ABCD'[i]}_9`, size: [14, 6, 14], at: [x, y, 0] }))] },
  ],
};
// An open van with two of the same seat (each an assembly of a frame, itself an assembly of two legs, a cushion and a
// back) and a bulkhead between them. In the plan: walls at y 0–1 and 59–60, seats at x 10–30 and 60–80, y 20–40.
const SEAT = [{ name: 'FRAME ASM-SEAT (View)', at: [0, 0, 0], parts: [{ name: 'ABC10001_002_LEG_LH_70101', size: [20, 2, 12], at: [0, 15, 0] }, { name: 'ABC10002_002_LEG_RH_70201', size: [20, 2, 12], at: [0, 3, 0] }] },
  { name: 'ABC10003_001_CUSHION_70301', size: [20, 20, 4], at: [0, 0, 12] }, { name: 'ABC10004_001_SEAT_BACK_70401', size: [4, 20, 24], at: [0, 0, 16] }];
export const SEATED = {
  units: 'in', root: 'SEATED VAN',
  groups: [
    { name: 'BODY', parts: [{ name: 'FLOOR_PANEL_101', size: [100, 60, 1], at: [0, -30, 0] }, { name: 'WALL_LH_201', size: [100, 1, 50], at: [0, 29, 1] }, { name: 'WALL_RH_301', size: [100, 1, 50], at: [0, -30, 1] }] },
    { name: 'SEATS', parts: [{ name: 'SEAT ASM-FRT (View)', parts: SEAT, at: [10, -10, 1] }, { name: 'SEAT ASM-FRT (View)', parts: SEAT, at: [60, -10, 1] }] },
    { name: 'BULKHEAD', parts: [{ name: 'ABC10009_001_PNL_BULKHEAD_90101', size: [2, 58, 40], at: [45, -29, 1] }] },
  ],
};
