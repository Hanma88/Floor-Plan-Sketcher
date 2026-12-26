// "Place at a distance…": click a wall, a box or an edge of the model, type a distance, and the selection moves so
// that its nearest side is exactly that far from it. In a side view the floor and heights work the same way.
import { mode, mouse, P, placing, S, set, tool, view } from '../state.js';
import { $ } from '../dom.js';
import { dist, proj } from '../geom.js';
import { after, snapshot } from '../history.js';
import { isSel } from '../selection.js';
import { fmtZ, noLen, parseZ } from '../units.js';
import { toS } from '../viewport.js';
import { splitWalls } from '../model/walls.js';
import { computeWallOff, wallBodyWorld } from '../model/topology.js';
import { draw, dimLine } from '../render/draw.js';
import { elevShown } from '../render/elevation.js';
import { FLOOR } from '../sideSnap.js';
import { snapEdge } from '../step/store.js';
import { hideBox, placeBox } from './floating.js';
import { endNudge, mover } from './move.js';
import { setTool } from './tools.js';
import { toast } from '../ui/feedback.js';
import { isLevel, overhead, SIDES, turn } from '../sides.js';

export function startPlace(){
  if(mode==='3d'){ toast('Place at a distance works in Plan and the side views'); return; }
  endNudge();
  const m=mover(); if(!m||!m.corners.length){ toast(mode==='plan'?'Select a box, wall, door or window first':isLevel(mode)?'Select a box first':'Select a box, door or window first'); return; }
  if(tool!=='select') setTool('select');
  set.placing({ref:null}); draw();
}
export function cancelPlace(){ set.placing(null); hideBox($('#distBox')); draw(); }

// The straight edge at wp to measure from: { a, b, n (unit, toward the selection), gap (distance now) }, or null.
// Inside a wall or a box its nearest edge counts, unless something else is closer. For a wall seen from above or below
// that is the face on the selection's side.
export function refAt(wp){
  const m=mover(); if(!m||!m.corners.length) return null;
  const tol=10/view.scale, cs=m.corners, c={x:cs.reduce((s,p)=>s+p.x,0)/cs.length,y:cs.reduce((s,p)=>s+p.y,0)/cs.length};
  let best=null, bd=tol;
  const add=(a,b,d)=>{
    const L=dist(a,b); if(d>=bd||L<1e-6) return;
    let n={x:-(b.y-a.y)/L,y:(b.x-a.x)/L}; if((c.x-a.x)*n.x+(c.y-a.y)*n.y<0) n={x:-n.x,y:-n.y};
    if(m.along && Math.abs(n.x*m.along.x+n.y*m.along.y)<0.99) return;   // a door can't move away from this edge
    n={x:n.x||0,y:n.y||0}; bd=d; best={a,b,n,gap:Math.min(...cs.map(p=>(p.x-a.x)*n.x+(p.y-a.y)*n.y))};
  };
  const inside=d=>d<tol*0.98?d:tol*(1-0.0196*tol/d);   // always near enough, and the nearest edge stays the nearest
  const rect=(x0,y0,x1,y1)=>{
    const q=[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}], isIn=wp.x>x0&&wp.x<x1&&wp.y>y0&&wp.y<y1;
    for(let i=0;i<4;i++){ const a=q[i], b=q[(i+1)%4], d=proj(wp,a,b).d; add(a,b,isIn?inside(d):d); }
  };
  const wall=w=>{
    const B=wallBodyWorld(w), o=turn(c), s=Math.sign((o.x-B.p0.x)*B.n.x+(o.y-B.p0.y)*B.n.y)||1, k=s*B.t/2, a=turn({x:B.p0.x+B.n.x*k,y:B.p0.y+B.n.y*k}), b=turn({x:B.p1.x+B.n.x*k,y:B.p1.y+B.n.y*k});
    const mid=proj(turn(wp),B.p0,B.p1).d-B.t/2; add(a,b,mid<=0?inside(proj(wp,a,b).d):mid);
  };
  if(overhead()) computeWallOff();
  if(mode==='plan'){
    for(const w of S.walls) if(!m.joined(w)||m.along) wall(w);
    for(const b of S.boxes) if(!isSel('box',b.id)) rect(b.x,b.y,b.x+b.w,b.y+b.d);
  } else {
    for(const it of elevShown()){
      if(it.w&&isLevel(mode)) wall(it.w);
      else if(!it.box||!isSel('box',it.box.id)) rect(it.h0,-it.z,it.h1,-it.z0);
      for(const o of it.ops) if(!isSel('open',o.o.id)) rect(o.h0,-o.z1,o.h1,-o.z0);
    }
    if(SIDES.includes(mode)) add(FLOOR.a,FLOOR.b,Math.abs(wp.y));
  }
  const e=S.underlay&&snapEdge(wp,Math.min(tol,bd)); if(e) add(e.a,e.b,dist(e.q,wp));
  return best;
}
// The next click (or a new one, to pick another edge): show the box to type in.
export function pickPlace(wp,sp){
  const ref=refAt(wp);
  if(!ref){ if(mover()) toast('Click a wall, a box or an edge of the model'); else cancelPlace(); return; }
  set.placing({ref}); draw();
  setTimeout(()=>{ if(!placing) return; placing.open=true; const box=$('#distBox'); box.value=fmtZ(ref.gap); placeBox(box,sp); box.focus(); box.select(); draw(); },0);
}
function apply(){
  const {ref}=placing, want=parseZ($('#distBox').value), m=mover();
  if(!isFinite(want)){ toast(noLen($('#distBox').value,'Could not read that. Try 12½ or 1\'6"')); return; }
  if(m && Math.abs(want-ref.gap)>1e-6){
    snapshot(); m.to(ref.n.x*(want-ref.gap),ref.n.y*(want-ref.gap)); if(m.walls) splitWalls();
    const now=mover(), gap=now?Math.min(...now.corners.map(p=>(p.x-ref.a.x)*ref.n.x+(p.y-ref.a.y)*ref.n.y)):want;
    after(); if(Math.abs(gap-want)>0.01) toast(`It can't go that far. It is now ${fmtZ(gap)} away.`);
  }
  cancelPlace();
}
export function initPlace(){
  const box=$('#distBox');
  box.addEventListener('keydown',e=>{ if(e.key==='Enter') apply(); else if(e.key==='Escape') cancelPlace(); });
  // Clicking elsewhere goes back to picking, so another edge can be chosen.
  box.addEventListener('blur',()=>{ if(placing&&placing.open){ placing.open=false; hideBox(box); draw(); } });
}
// The edge it would measure from, and the distance now.
export function drawPlace(c,v){
  if(!placing) return;
  if(!placing.open) placing.ref=mouse.in?refAt(mouse.w):placing.ref;
  const r=placing.ref, m=r&&mover(); if(!m||!m.corners.length) return;
  const d=p=>(p.x-r.a.x)*r.n.x+(p.y-r.a.y)*r.n.y, near=m.corners.filter(p=>d(p)-r.gap<1e-3), A=toS(r.a,v), B=toS(r.b,v);
  // From the middle of the nearest side when it is parallel to the edge, else from the nearest corner.
  const p={x:near.reduce((s,q)=>s+q.x,0)/near.length,y:near.reduce((s,q)=>s+q.y,0)/near.length}, f={x:p.x-r.n.x*r.gap,y:p.y-r.n.y*r.gap}, F=toS(f,v);
  c.save(); c.strokeStyle=P.align; c.lineWidth=3; c.beginPath(); c.moveTo(A.x,A.y); c.lineTo(B.x,B.y); c.stroke();
  const on=proj(f,r.a,r.b); if(on.d>0.01){ const q=toS(on.q,v); c.lineWidth=1; c.setLineDash([5,4]); c.beginPath(); c.moveTo(q.x,q.y); c.lineTo(F.x,F.y); c.stroke(); }
  c.restore();
  const Q=toS(p,v), L=dist(F,Q); if(L>2) dimLine(c,F,Q,{x:-(Q.y-F.y)/L,y:(Q.x-F.x)/L},0,0,fmtZ(r.gap),P.accent);
}
