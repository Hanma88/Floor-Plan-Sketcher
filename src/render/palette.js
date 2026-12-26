// Colors (dark on screen, light for image export) and fonts. wire: one color per kind of power (elec/model.js) and of pipe
// (water/model.js); zone: where nobody may drill.

export const DARK={bg:'#16181d',grid:'#20242b',gridMajor:'#2e343e',wall:'#d7dbe2',accent:'#60a5fa',dim:'#aab3c0',dim2:'#93c5fd',label:'#f1f3f5',fillAlpha:.55,preview:'rgba(96,165,250,.45)',end:'#22c55e',onWall:'#fb923c',align:'#f472b6',handle:'#16181d',under:'#8d97a6',under2:'#59616e',section:'#c084fc',bad:'#f87171',room:'#4ade80',wire:{12:'#bef264',48:'#a78bfa',120:'#22d3ee',240:'#e879f9',pv:'#fde047',cold:'#4f8cff',hot:'#fb923c',drain:'#c4956a',fill:'#5eead4',vent:'#cbd5e1',duct:'#7dd3fc'},zone:'#fbbf24'};
export const LIGHT={bg:'#ffffff',grid:'#ebeff4',gridMajor:'#d3dae4',wall:'#2b2f36',accent:'#2563eb',dim:'#374151',dim2:'#1e3a8a',label:'#111827',fillAlpha:.45,preview:'rgba(37,99,235,.45)',end:'#16a34a',onWall:'#ea580c',align:'#db2777',handle:'#ffffff',under:'#6b7280',under2:'#b8bec8',section:'#9333ea',bad:'#dc2626',room:'#16a34a',wire:{12:'#4d7c0f',48:'#6d28d9',120:'#0e7490',240:'#a21caf',pv:'#a16207',cold:'#1d4ed8',hot:'#c2410c',drain:'#78350f',fill:'#0f766e',vent:'#475569',duct:'#0369a1'},zone:'#b45309'};
export const DFONT='600 12px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
export const lfont=sz=>'700 '+sz+'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
