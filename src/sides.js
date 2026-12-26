// Which side is which: the names of the four side views. (The views from above and below, Top and Bottom, keep theirs.)
// The views themselves never change: mode 'front' always looks from the bottom edge of the plan, 'left' from
// its left edge, and so on (ELEV in render/elevation.js). An imported model can face any way, so S.sides can
// rename them, for example { front:'left', back:'right', left:'front', right:'back' } when the model's front
// is at the left of the plan. It is optional; without it (or if it is damaged) the names are the usual ones.
import { mode, S } from './state.js';

export const SIDES=['front','back','left','right'];
// Straight down on the top, and straight up at the underside. Which way is up is never in doubt, so nobody has to rename these.
export const LEVELS=['top','bottom'];
export const isLevel=view=>LEVELS.includes(view);
// Plan, Top and Bottom show the two axes of the plan, and no heights. turn: from a point of the drawing to the plan there, and back
// (Bottom has the bottom edge of the plan at the top).
export const overhead=()=>mode==='plan'||isLevel(mode);
export const turn=p=>mode==='bottom'?{...p,y:0-p.y}:p;
const NAME={front:'Front',back:'Back',left:'Left',right:'Right',top:'Top',bottom:'Bottom'};
const TITLE={plan:'Plan','3d':'3D view',front:'Front view',back:'Back view',left:'Left side view',right:'Right side view',top:'Top view',bottom:'Bottom view'};
const OPP={front:'back',back:'front',left:'right',right:'left'};
const ROUND=['front','left','back','right'];   // the order when walking around the plan
const USUAL={front:'front',back:'back',left:'left',right:'right'};

// A checked copy of a name table, or null: every view has its own name, and opposite views have opposite names.
export function validSides(o){
  if(!o || !SIDES.every(k=>SIDES.includes(o[k]) && o[OPP[k]]===OPP[o[k]]) || new Set(SIDES.map(k=>o[k])).size<4) return null;
  return {front:o.front,back:o.back,left:o.left,right:o.right};
}
// The part of a loaded plan that holds the names (spread into S).
export const sidesFrom=o=>{ const m=validSides(o.sides); return m?{sides:m}:{}; };
export const sides=()=>validSides(S.sides)||{...USUAL};
export const viewOf=(name,m=sides())=>SIDES.find(k=>m[k]===name);
// Which way that side is in the plan: { a: along which axis, s: 1 toward the larger numbers of it, -1 toward the smaller ones }.
const EDGE={front:{a:'y',s:1},back:{a:'y',s:-1},left:{a:'x',s:-1},right:{a:'x',s:1}};
export const toward=name=>EDGE[viewOf(name)];
export const sideLabel=name=>NAME[name];
export const sideName=view=>NAME[isLevel(view)?view:sides()[view]];
export const viewTitle=view=>TITLE[SIDES.includes(view)?sides()[view]:view];
// The names of a pair of views that slice the model at the same place: 'Front and Back' or 'Left and Right'.
export const pairName=view=>['front','back'].includes(sides()[view])?'Front and Back':'Left and Right';
// The axis between such a pair, in the words that measuring in one direction uses: how long something is from front to back, or from side to side.
export const pairWords=view=>pairName(view)==='Front and Back'?'Front to back':'Side to side';
// The side that this view looks from, in words, as in "10 inches in from the right side".
export const theSide=view=>{ const n=sides()[view]; return n==='left'||n==='right'?`the ${n} side`:`the ${n}`; };

// The table after calling this view `name`. Turning the model around moves all four names together. Swapping
// Left and Right only swaps those two, because which one is "left" depends on who is looking: the driver's
// side of a car, but your own left when you face a building.
export function renameSide(m,view,name){
  if(m[view]===name) return m;
  const r={...m};
  if((name==='left'||name==='right') && m[view]===OPP[name]){ r[view]=name; r[OPP[view]]=OPP[name]; return r; }
  const at=ROUND.indexOf(name), from=ROUND.indexOf(view), dir=ROUND.indexOf(m.left)===(ROUND.indexOf(m.front)+1)%4?1:-1;
  ROUND.forEach((v,i)=>{ r[v]=ROUND[(at+dir*(i-from)+8)%4]; });
  return r;
}
// The eight tables that name every side once, with opposite names on opposite sides.
const ALL=SIDES.flatMap(f=>SIDES.filter(l=>l!==f&&l!==OPP[f]).map(l=>({front:f,back:OPP[f],left:l,right:OPP[l]})));
// The table for several choices at once, whatever order they were made in. picks: [view,name], newest first.
// A side that was chosen keeps its name; only the sides nobody chose follow along, starting from `base`.
// If two choices can't both be true (Front twice, say), the newest one counts.
export function arrange(base,picks){
  let left=ALL; const used=[];
  for(const [v,n] of picks){ const ok=left.filter(m=>m[v]===n); if(ok.length){ left=ok; used.push([v,n]); } }
  return left.length===1||!used.length ? {...(used.length?left[0]:base)} : renameSide(base,...used[0]);
}
export function setSides(m){ if(SIDES.every(k=>m[k]===k)) delete S.sides; else S.sides=validSides(m); }

// Point the Front, Back, Left and Right buttons at the views that have those names now.
export function syncSides(){
  document.querySelectorAll('#views button').forEach(b=>{
    if(!SIDES.includes(b.dataset.side)) return;
    b.dataset.mode=viewOf(b.dataset.side); b.classList.toggle('active',b.dataset.mode===mode);
  });
}
