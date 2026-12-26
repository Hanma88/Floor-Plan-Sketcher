// Snapping while drawing: endpoints, points on walls, angle lock with alignment guides, then the grid.
// The grid only pulls lightly: a point stays exactly where the pointer is unless it is close to a grid line.
import { here, mode, S, shift, view } from './state.js';
import { dist, proj, rayHit } from './geom.js';
import { G } from './viewport.js';
import { SIDES } from './sides.js';
import { FLOOR, sideLines } from './sideSnap.js';
import { snapCorner, snapEdge, snapRay } from './step/store.js';

export const GRID_PX=8;
// How close (inches) a grid line has to be to pull. Never more than a quarter square, so there is always
// free room between the lines, however far the view is zoomed out.
const gridTol=()=>Math.min(GRID_PX/view.scale,G()/4);
// The grid line that pulls coordinate v, or null.
export function gridLine(v){ if(!S.settings.snap) return null; const g=G(), n=Math.round(v/g)*g; return Math.abs(n-v)<=gridTol()?n:null; }
export const softG=v=>gridLine(v)??v;
// The same, with extra values that also pull (to keep a wall straight, or a side where it was).
function pull(v,others){
  let best=gridLine(v), bd=best===null?GRID_PX/view.scale:Math.abs(best-v);
  if(S.settings.snap) for(const o of others) if(Math.abs(o-v)<=bd){ bd=Math.abs(o-v); best=o; }
  return best;
}
// Slide p along direction u onto the nearest grid line that pulls it; null when none does.
export function softAlong(p,u){
  if(!S.settings.snap) return null;
  let best=null, bd=gridTol();
  for(const [a,o] of [['x','y'],['y','x']]){
    if(Math.abs(u[a])<1e-6) continue;
    const n=Math.round(p[a]/G())*G(), d=(n-p[a])/u[a];
    if(Math.abs(d)<=bd){ bd=Math.abs(d); best={[a]:n,[o]:p[o]+u[o]*d}; }
  }
  return best;
}
// Dragging by d along one axis: refs are the coordinates of the item's edges before the drag. One of them
// is pulled onto a grid line, and an axis that is barely dragged stays where it was.
export function softMove(d,refs){
  if(!S.settings.snap) return d;
  let best=d, bd=Infinity;
  if(Math.abs(d)<=GRID_PX/view.scale){ best=0; bd=Math.abs(d); }
  for(const r of refs){ const n=gridLine(r+d); if(n!==null && Math.abs(n-r-d)<bd){ bd=Math.abs(n-r-d); best=n-r; } }
  return best;
}
// A point on the segment a-b, pulled along it to where a grid line crosses.
function softOn(q,a,b){
  const L=dist(a,b); if(L<1e-9) return q;
  const p=softAlong(q,{x:(b.x-a.x)/L,y:(b.y-a.y)/L});
  return p && proj(p,a,b).d<1e-6 ? p : q;
}

// opts: exclude (points) and exWalls are not snapped to; align: points whose x or y also pulls.
// In a side view (points are left-to-right position and -height) the edges of everything there take the place of the walls, and so they do
// in Top and Bottom, which have no floor line.
export function snap(wp,from,opts={}){
  const tol=10/view.scale, st=S.settings, ex=opts.exclude||[], exW=opts.exWalls||[], side=SIDES.includes(mode), lines=mode==='plan'?S.walls:sideLines();
  const locked=from && st.angle!=='free' && !shift;
  const cands=[]; for(const w of lines) cands.push(w.a,w.b); for(const d of S.dims) if(here(d)) cands.push(d.a,d.b);
  let best=null,bd=tol;
  for(const p of cands){ if(ex.includes(p)) continue; const d=dist(p,wp); if(d<bd){bd=d;best=p;} }
  if(best) return {p:{x:best.x,y:best.y},kind:'end'};
  if(side && !locked && Math.abs(wp.y)<tol) return {p:softOn({x:wp.x,y:0},FLOOR.a,FLOOR.b),kind:'wall'};
  // corners of an imported STEP model's section (a little less eager than wall ends). A curved roof is all
  // corners, so in a side view they don't bend a line that is kept straight.
  const uc=S.underlay&&!(side&&locked)&&snapCorner(wp,tol*0.7); if(uc) return {p:uc,kind:'end'};
  // Clicking the start again ends the run, even if the hand moved a little.
  if(from && dist(wp,from)<tol*0.6) return {p:{x:from.x,y:from.y},kind:'free'};
  const walls=lines.filter(w=>!exW.includes(w)); if(side) walls.push(FLOOR);
  if(locked){
    const dx=wp.x-from.x, dy=wp.y-from.y, step=st.angle==='90'?Math.PI/2:Math.PI/4;
    const ang=Math.round(Math.atan2(dy,dx)/step)*step;
    const u={x:Math.cos(ang),y:Math.sin(ang)};
    if(Math.abs(u.x)<1e-9) u.x=0; if(Math.abs(u.y)<1e-9) u.y=0;
    let L=Math.max(0,dx*u.x+dy*u.y);
    const cand={x:from.x+u.x*L,y:from.y+u.y*L};
    for(const w of walls){
      if(proj(cand,w.a,w.b).d<tol){
        const hit=rayHit(from,u,w.a,w.b);
        if(hit && hit.L>1e-6 && Math.abs(hit.L-L)<tol*3) return {p:hit.p,kind:'wall'};
      }
    }
    if(S.underlay){ const hp=snapRay(from,u,L,tol); if(hp) return {p:hp,kind:'wall'}; }
    let guide=null, bestA=tol;
    for(const p of cands){
      if(ex.includes(p)) continue;
      if(u.y===0 && u.x){ const d=Math.abs(cand.x-p.x); const L2=(p.x-from.x)/u.x; if(d<bestA && L2>0){bestA=d;L=L2;guide={a:{x:p.x,y:p.y},b:{x:p.x,y:from.y}};} }
      else if(u.x===0 && u.y){ const d=Math.abs(cand.y-p.y); const L2=(p.y-from.y)/u.y; if(d<bestA && L2>0){bestA=d;L=L2;guide={a:{x:p.x,y:p.y},b:{x:from.x,y:p.y}};} }
    }
    if(guide) return {p:{x:from.x+u.x*L,y:from.y+u.y*L},kind:'align',guide};
    const p={x:from.x+u.x*L,y:from.y+u.y*L}, gp=softAlong(p,u);
    return {p:gp||p,kind:gp?'grid':'free'};
  }
  let bw=null,bwd=tol,bq=null;
  for(const w of walls){ const r=proj(wp,w.a,w.b); if(r.d<bwd){bwd=r.d;bw=w;bq=r.q;} }
  if(bw) return {p:softOn(bwd<1e-6?{x:wp.x,y:wp.y}:bq,bw.a,bw.b),kind:'wall'};
  const ue=S.underlay&&snapEdge(wp,tol); if(ue) return {p:softOn(ue.q,ue.a,ue.b),kind:'wall'};
  const al=opts.align||[], gx=pull(wp.x,al.map(p=>p.x)), gy=pull(wp.y,al.map(p=>p.y));
  return {p:{x:gx??wp.x,y:gy??wp.y},kind:gx!==null||gy!==null?'grid':'free'};
}
