// Sizes of pipes and ducts, and what a tank holds. A size is a name (½"): `outside` is what it really measures, which says
// how much room it takes. Plain numbers without app imports (the tests run this file, slope.js and flow.js in Node).
// PEX tube measures ⅛" more than its name (ASTM F876); plastic pipe as in ASTM D1785, schedule 40.
const TUBE = [[0.375, 0.5], [0.5, 0.625], [0.75, 0.875], [1, 1.125]], PIPE = [[0.75, 1.05], [1, 1.315], [1.25, 1.66], [1.5, 1.9], [2, 2.375], [3, 3.5]], DUCT = [3, 4, 5, 6, 7, 8, 10, 12].map(d => [d, d]);
const KINDS = { cold: TUBE, hot: TUBE, vent: TUBE, drain: PIPE, fill: PIPE.slice(1, 5), duct: DUCT };
export const USUAL = { cold: 0.5, hot: 0.5, drain: 1.5, fill: 1.25, vent: 0.5, duct: 6 }, DRIP = 0.75;   // DRIP: what runs off an air conditioner
export const sizesOf = sys => KINDS[sys].map(([size]) => size);
// wrap: how thick the insulation around a duct is.
export const outside = (sys, size, wrap = 0) => (KINDS[sys].find(([s]) => s === size) || [0, size])[1] + (sys === 'duct' ? 2 * wrap : 0);

// What a tank of this size holds, in gallons, with walls ¼" thick. Makers' numbers for real tanks are within about an eighth.
export const gallons = (w, d, h) => Math.max(0, w - 0.5) * Math.max(0, d - 0.5) * Math.max(0, h - 0.5) / 231;
export const POUNDS = 8.34;   // what a gallon of water weighs
// What a foot weighs, in pounds: PEX with the water in it, and plastic pipe or hose, which is empty most of the time. Ducts weigh next to nothing.
const FOOT = { tube: { 0.375: 0.09, 0.5: 0.135, 0.75: 0.263, 1: 0.424 }, pipe: { 0.75: 0.21, 1: 0.32, 1.25: 0.43, 1.5: 0.51, 2: 0.68, 3: 1.41 } };
export const perFoot = (sys, size) => (FOOT[{ cold: 'tube', hot: 'tube', drain: 'pipe', fill: 'pipe' }[sys]]?.[size] || 0);

// How much air a round duct carries, in cubic feet a minute, when it moves at 500 feet a minute (400 to 600 is usual for the
// ducts to a room: faster is louder), and the smallest size for an amount of air (null: more than one duct is needed).
export const carries = d => 500 * Math.PI * (d / 24) ** 2;
export const ductFor = cfm => sizesOf('duct').find(d => carries(d) * 1.05 >= cfm) || null;
