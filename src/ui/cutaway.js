// The cutaway in 3D: leaves out the outer part of the model and the walls on any of five sides, so the inside can be
// seen and worked on. Boxes stay, except what is on the outside there: solar panels go with the roof. It only changes the
// 3D picture: what is left out still counts for snapping and for the fit check. Not saved in the plan. The panel in the
// corner of the 3D view turns each side on and sets how deep. The other way to see the inside from outside is there too:
// all of the model see-through (S.underlay.ghost, which is saved).
import { S } from '../state.js';
import { $, wrap } from '../dom.js';
import { clamp } from '../geom.js';
import { after, snapshot } from '../history.js';
import { fmt } from '../units.js';
import { viewOf, sideLabel } from '../sides.js';
import { wh } from '../model/walls.js';
import { wallBodyWorld } from '../model/topology.js';
import { meets } from '../step/solids.js';
import { world } from '../step/store.js';
import { draw } from '../render/draw.js';
import { build3D } from '../render/view3d.js';
import { isSel } from '../selection.js';

// Per side the axis it is on (0 x, 1 y, 2 height) and which end of it. Sides go by view (`mode`), not by name.
const AT={top:[2,1],front:[1,1],back:[1,-1],left:[0,-1],right:[0,1]};
const cuts={};    // side -> how far in from the outer edge, in inches; missing when that side is whole
const kept={};    // the depth a side had before it was turned off
export function clearCuts(){ for(const o of [cuts,kept]) for(const k in o) delete o[k]; }

const body=w=>{ const B=wallBodyWorld(w), t=B.t/2, x=Math.abs(B.n.x)*t, y=Math.abs(B.n.y)*t; return [Math.min(B.p0.x,B.p1.x)-x,Math.min(B.p0.y,B.p1.y)-y,Math.min(w.z0||0,wh(w)),Math.max(B.p0.x,B.p1.x)+x,Math.max(B.p0.y,B.p1.y)+y,wh(w)]; };
const model=()=>S.underlay&&world();
// Everything that can be cut away: the model and the walls. (computeWallOff has run: build3D does that first.)
function extent(){
  const m=model(), all=[...(m?[m.bb]:[]),...S.walls.filter(w=>!w.invis).map(body)];
  return all.length?[0,1,2,3,4,5].map(i=>Math[i<3?'min':'max'](...all.map(b=>b[i]))):null;
}
// The cuts as { a, dir, v }: along axis a, what is beyond v in direction dir is left out.
export function cutPlanes(){
  const E=extent(); if(!E) return [];
  return Object.keys(cuts).map(k=>{ const [a,dir]=AT[k]; return {a,dir,v:dir>0?E[a+3]-cuts[k]:E[a]+cuts[k]}; });
}
// Does the model show at a point, or is it cut away there?
export const uncut=(cut=cutPlanes())=>p=>cut.every(c=>c.dir*(p[c.a]-c.v)<=0);
// A wall is left out when all of it is beyond a cut. The cut from above shortens walls: how high they show.
export const wallCut=(w,planes)=>{ const b=body(w); return planes.some(p=>p.a<2&&(p.dir>0?b[p.a]>=p.v:b[p.a+3]<=p.v)); };
// A box that is all outside the model, on a side that is cut away. (Not a selected one: it may be on its way there.)
export const boxCut=(b,planes)=>{ const m=model(), B=[b.x,b.y,b.z0,b.x+b.w,b.y+b.d,b.z1]; return !!m&&!isSel('box',b.id)&&planes.some(p=>p.dir>0?B[p.a]>=m.bb[p.a+3]-1:B[p.a+3]<=m.bb[p.a]+1); };
export const topCut=planes=>{ const p=planes.find(q=>q.a===2); return p?p.v:Infinity; };

// How deep to cut a side at first: just past the inside face of the model there. That is looked up from a grid of spots
// in the middle of the model, because the sides are curved and have things sticking out. Without a model: just past
// the outer walls, and from above at 4', like the plan.
function firstDepth(k){
  const [a,dir]=AT[k], E=extent(), m=model(), edge=dir>0?E[a+3]:E[a], len=E[a+3]-E[a];
  if(m){
    const b=m.bb, [p,q]=[0,1,2].filter(i=>i!==a), start=(b[a]+b[a+3])/2, on=[.2,.35,.5,.65,.8], at=[];
    for(const u of on) for(const v of on){
      const B=[0,0,0,0,0,0], put=(i,c)=>{ B[i]=c-.5; B[i+3]=c+.5; }; put(a,start); put(p,b[p]+(b[p+3]-b[p])*u); put(q,b[q]+(b[q+3]-b[q])*v);
      const r=meets(m.items,B,dir>0?a+3:a,start,dir>0?b[a+3]+1:b[a]-1); if(r) at.push(dir*(edge-r.at));
    }
    at.sort((x,y)=>y-x); if(at.length) return clamp(at[Math.floor(at.length*.3)]+1,1,len*.45);
    return len*.1;
  }
  if(a===2) return Math.max(0,len-48);
  const outer=S.walls.filter(w=>!w.invis).map(body).filter(w=>Math.abs((dir>0?w[a+3]:w[a])-edge)<1).map(w=>w[a+3]-w[a]);
  return Math.min(...outer)+.1;
}

let shown='';
// Keeps the panel in step with the plan: which sides there are, their names, and the depths. build3D calls it.
export function syncCutaway(){
  let box=$('#cutBox'); if(!box){ box=document.createElement('div'); box.id='cutBox'; wrap.insertBefore(box,$('#hint')); shown=''; }
  const E=extent(); box.style.display=E?'block':'none'; if(!E) return;
  const m=!!model(), rows=[['top',m?'Roof':'Top of the walls'],...['front','back','left','right'].map(n=>[viewOf(n),sideLabel(n)])];
  const key=JSON.stringify([rows,Object.keys(cuts),m,!!(m&&S.underlay.ghost)]);
  if(key!==shown){
    shown=key;
    box.innerHTML=`<b>Cut away</b>${rows.map(([k,name])=>`<div class="cutRow"><label><input type="checkbox" data-cut="${k}"${k in cuts?' checked':''}> ${name}</label>${k in cuts?`<input type="range" data-deep="${k}" min="0" max="1000" aria-label="How deep to cut: ${name}"><span data-in="${k}"></span>`:''}</div>`).join('')}
      ${m?`<div class="cutRow glass"><label title="The model looks solid from outside. With this you see what is in it, too"><input type="checkbox" id="cutGhost"${S.underlay.ghost?' checked':''}> See-through from outside</label></div>`:''}`;
    box.querySelectorAll('[data-cut]').forEach(c=>c.onchange=()=>{ const k=c.dataset.cut; if(c.checked) cuts[k]=kept[k]??firstDepth(k); else { kept[k]=cuts[k]; delete cuts[k]; } redraw(); });
    if(m) $('#cutGhost').onchange=e=>{ snapshot(); if(e.target.checked) S.underlay.ghost=true; else delete S.underlay.ghost; after(); };
    box.querySelectorAll('[data-deep]').forEach(r=>r.oninput=()=>{ const k=r.dataset.deep, [a]=AT[k], X=extent(); cuts[k]=r.value/1000*(X[a+3]-X[a]); redraw(); });
  }
  for(const k in cuts){
    const [a]=AT[k], r=box.querySelector(`[data-deep="${k}"]`), v=String(Math.round(cuts[k]/Math.max(1e-6,E[a+3]-E[a])*1000));
    if(r.value!==v) r.value=v;
    box.querySelector(`[data-in="${k}"]`).textContent=fmt(cuts[k]);
  }
}
function redraw(){ build3D(false); draw(); }
