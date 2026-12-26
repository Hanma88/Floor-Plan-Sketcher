// Wire sizes and fuses. Plain arithmetic without app imports (the tests run it in Node).
// These are planning numbers from published tables, not a check against any electrical code:
// - DC: copper with 105 °C insulation, outside engine spaces (ABYC E-11; 33 CFR 183.425 has the same values), less when
//   wires run together for more than 2 feet.
// - AC: the 60 °C column of NEC table 310.16, because that is what the terminals are good for, with the limits for 14,
//   12 and 10 AWG from 240.4(D). In a bundle the 90 °C column is reduced instead, but never to more than that.
// - Voltage drop: copper at 10.75 ohm-circular mils per foot, there and back.
// Each row: gauge, circular mils, amps for DC (a wire on its own), for AC at 60 °C, and for AC at 90 °C.
const ROWS = [
  ['18', 1620, 20, 0, 0], ['16', 2580, 25, 0, 0], ['14', 4110, 35, 15, 25], ['12', 6530, 45, 20, 30], ['10', 10380, 60, 30, 40],
  ['8', 16510, 80, 40, 55], ['6', 26240, 120, 55, 75], ['4', 41740, 160, 70, 95], ['2', 66360, 210, 95, 130], ['1', 83690, 245, 110, 145],
  ['1/0', 105600, 285, 125, 170], ['2/0', 133100, 330, 145, 195], ['3/0', 167800, 385, 165, 225], ['4/0', 211600, 445, 195, 260],
];
export const GAUGES = ROWS.map(r => r[0]);
// What a foot of one wire weighs, in pounds: only its copper (3.027 pounds per 1000 feet and 1000 circular mils).
export const copper = gauge => (ROWS.find(r => r[0] === gauge)?.[1] || 0) * 3.027e-6;
const DC_FUSES = [5, 7.5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70, 80, 100, 125, 150, 175, 200, 225, 250, 300, 350, 400];
const BREAKERS = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200];
// The thinnest wire to suggest. Thinner ones can still be chosen by hand.
const least = ac => (ac ? '14' : '16');
// Continuous loads get a quarter extra. Solar: 1.25 twice, on the short-circuit current, which is about 6% more than
// the current the panels normally work at.
const EXTRA = 1.25, EXTRA_SOLAR = 1.65;

// How much of its amps a wire keeps with this many current-carrying wires in one bundle (two per circuit).
const dcKeeps = n => (n <= 3 ? 0.7 : n <= 6 ? 0.6 : n <= 24 ? 0.5 : 0.4);
const acKeeps = n => (n <= 3 ? 1 : n <= 6 ? 0.8 : n <= 9 ? 0.7 : n <= 20 ? 0.5 : n <= 30 ? 0.45 : 0.4);

// The most amps a gauge can carry, with `circuits` running together.
export function capacity(gauge, ac, circuits = 1) {
  const r = ROWS.find(x => x[0] === gauge), n = circuits * 2; if (!r) return 0;
  return ac ? Math.min(r[3], r[4] * acKeeps(n)) : r[2] * dcKeeps(n);
}
// The voltage lost on the way there and back, in percent.
export function dropOf(gauge, amps, volts, feet) {
  const r = ROWS.find(x => x[0] === gauge); return r && volts > 0 ? 100 * 10.75 * amps * 2 * feet / r[1] / volts : 0;
}
// What a wire needs: { amps, fuse, gauge (null: no single wire will do), because ('load' or 'drop', what decided that), use (the gauge
// chosen by hand, else the suggested one), drop (for `use`, in percent), weak (chosen by hand and too thin) }.
// behind: the amps of a fuse farther back that has to protect this wire too (0: it has its own).
// feet: its own length. reach: of the whole way that it is a part of, from the supply to the last thing on it. The voltage
// that may be lost is shared out over that way by length, so the wire has to be as thick as one that long.
export function sizeWire({ watts, volts, ac = false, solar = false, feet, reach = feet, circuits = 1, maxDrop = 3, chosen = null, behind = 0 }) {
  const amps = watts / volts, need = amps * (solar ? EXTRA_SOLAR : EXTRA) - 1e-9;
  const own = (ac ? BREAKERS : DC_FUSES).find(f => f >= need), fuse = own ? Math.max(own, behind) : null, from = GAUGES.indexOf(least(ac));
  const carries = g => fuse !== null && capacity(g, ac, circuits) >= fuse - 1e-9, holds = g => dropOf(g, amps, volts, reach) <= maxDrop + 1e-9;
  const list = GAUGES.slice(from), load = list.find(carries) || null, gauge = list.find(g => carries(g) && holds(g)) || null;
  const use = GAUGES.includes(chosen) ? chosen : gauge;
  return { amps, fuse, gauge, because: load && gauge !== load ? 'drop' : 'load', use, drop: use ? dropOf(use, amps, volts, feet) : null, weak: !!use && use === chosen && (!gauge || GAUGES.indexOf(use) < GAUGES.indexOf(gauge)) };
}
