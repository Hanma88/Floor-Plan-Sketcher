// Wall graph edits: split at junctions, merge collinear pieces, add, group shared points.
// Also wall height/direction helpers and drawing bounds.
import { inPlan, S, uid } from '../state.js';
import { dist, proj, same } from '../geom.js';
import { save, snapshot } from '../history.js';
import { dimWorld } from './topology.js';
import { planBounds } from '../step/store.js';
import { wiringSpots, zonesShown } from '../elec/model.js';

export function splitWalls(){
  let guard=0, changed=true;
  while(changed && guard++<1000){
    changed=false;
    const pts=[]; for(const w of S.walls) pts.push(w.a,w.b);
    outer: for(const w of S.walls){
      if(dist(w.a,w.b)<1e-6) continue;
      for(const p of pts){
        const r=proj(p,w.a,w.b);
        if(r.t>1e-6 && r.t<1-1e-6 && r.d<0.02 && dist(p,w.a)>1e-3 && dist(p,w.b)>1e-3){
          const P={x:p.x,y:p.y}, Lf=dist(w.a,P);
          const nw={...w,id:uid(),a:{...P},b:{x:w.b.x,y:w.b.y}};
          if(w.lbs){ const k=Lf/dist(w.a,w.b); nw.lbs=w.lbs*(1-k); w.lbs*=k; }   // each piece weighs its part
          S.walls.push(nw);
          for(const o of (S.openings||[])) if(o.wallId===w.id && o.pos>=Lf-1e-6){ o.wallId=nw.id; o.pos-=Lf; }
          w.b={...P};
          changed=true; break outer;
        }
      }
    }
  }
  S.walls=S.walls.filter(w=>dist(w.a,w.b)>1e-3);
}
export function mergeAt(P){
  const t=S.walls.filter(w=>same(w.a,P)||same(w.b,P));
  if(t.length!==2) return;
  const [w1,w2]=t;
  const o1=same(w1.a,P)?w1.b:w1.a, o2=same(w2.a,P)?w2.b:w2.a;
  const L=dist(o1,o2); if(L<1e-6) return;
  if(Math.abs(dist(o1,P)+dist(P,o2)-L)>0.01) return;
  if(Math.abs((w1.t||0)-(w2.t||0))>1e-6) return;
  const L1=dist(o1,P), L2=dist(P,o2), w1rev=same(w1.a,P), w2fwd=same(w2.a,P);
  for(const o of (S.openings||[])){
    if(o.wallId===w1.id && w1rev) o.pos=L1-(o.pos+o.width);
    else if(o.wallId===w2.id){ o.wallId=w1.id; o.pos=w2fwd?L1+o.pos:L1+(L2-o.pos-o.width); }
  }
  if(w1.lbs||w2.lbs) w1.lbs=(w1.lbs||0)+(w2.lbs||0);
  w1.a={x:o1.x,y:o1.y}; w1.b={x:o2.x,y:o2.y};
  S.walls=S.walls.filter(w=>w!==w2);
}
export function addWall(a,b){
  snapshot();
  S.walls.push({id:uid(),a:{x:a.x,y:a.y},b:{x:b.x,y:b.y},t:S.settings.thick,flip:false,hide:false});
  splitWalls(); save();
}
export function groupAt(P){
  const g=[];
  for(const w of S.walls){ if(same(w.a,P)) g.push({obj:w.a,w}); if(same(w.b,P)) g.push({obj:w.b,w}); }
  for(const d of S.dims) if(inPlan(d)){ if(same(d.a,P)) g.push({obj:d.a}); if(same(d.b,P)) g.push({obj:d.b}); }
  return g;
}
export function bounds(){
  let b=null;
  const add=(x,y)=>{ if(!b) b={minX:x,maxX:x,minY:y,maxY:y}; else {b.minX=Math.min(b.minX,x);b.maxX=Math.max(b.maxX,x);b.minY=Math.min(b.minY,y);b.maxY=Math.max(b.maxY,y);} };
  for(const w of S.walls){add(w.a.x,w.a.y);add(w.b.x,w.b.y);}
  for(const d of S.dims) if(inPlan(d)){ const g=dimWorld(d); add(g.A.x,g.A.y); add(g.B.x,g.B.y); add(d.a.x,d.a.y); add(d.b.x,d.b.y);}
  for(const l of S.labels) if(inPlan(l)) add(l.x,l.y);
  for(const bx of [...S.boxes,...zonesShown()]){ add(bx.x,bx.y); add(bx.x+bx.w,bx.y+bx.d); }
  for(const p of wiringSpots()) add(p.x,p.y);
  for(const f of S.fills){ add(f.x,f.y); if(f.kind==='cell') add(f.x+f.w,f.y+f.w); }
  const ub=S.underlay&&planBounds(); if(ub){ add(ub.minX,ub.minY); add(ub.maxX,ub.maxY); }
  return b;
}
export const wh=w=>w.h||S.settings.wallHeight||96;
export function wallU(w){ const L=dist(w.a,w.b)||1; return {L,u:{x:(w.b.x-w.a.x)/L,y:(w.b.y-w.a.y)/L}}; }
