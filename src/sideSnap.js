// What things catch on in the side views: the edges of the walls, openings and boxes there, the floor, and an imported
// model. Points in a side view are (left-to-right position, -height), like on screen. Top and Bottom are such views too, but
// what is up in the drawing is a place in the plan there, so there is no floor to catch on. Boxes moved in the plan catch
// the same way (pullPlan), and so do boxes in 3D (pullBoxes, pullSide). On the model the whole box counts, front to back: it stops at the first thing it would
// touch, which can be nearer than the outline drawn there.
import { mode, S, view } from './state.js';
import { clamp } from './geom.js';
import { ELEV, elevShown } from './render/elevation.js';
import { isLevel } from './sides.js';
import { GRID_PX, gridLine, softG, softMove } from './snap.js';
import { boxBetween } from './input/elevInput.js';
import { wh } from './model/walls.js';
import { wallBodyWorld } from './model/topology.js';
import { solid, stopAt } from './step/fit.js';
import { lowZ } from './step/store.js';

export const FLOOR={a:{x:-1e5,y:0},b:{x:1e5,y:0}};
const CATCH_PX=10, CATCH_IN=6;   // how near an edge has to come: 10 px, but never more than 6"

// The outlines of everything that can be seen, as lines (for drawing measurements and boxes: snap() in snap.js).
export function sideLines(){
  const out=[], rect=(h0,h1,z0,z1)=>{ const a={x:h0,y:-z0}, b={x:h1,y:-z0}, c={x:h1,y:-z1}, d={x:h0,y:-z1}; out.push({a,b},{a:b,b:c},{a:c,b:d},{a:d,b:a}); };
  for(const it of elevShown()){ if(it.poly) it.poly.forEach((a,i)=>out.push({a,b:it.poly[(i+1)%4]})); else rect(it.h0,it.h1,it.z0,it.z); for(const o of it.ops) rect(o.h0,o.h1,o.z0,o.z1); }
  return out;
}
// Where the edge of a box being drawn, resized or moved catches, or null. axis 'z': a top or bottom edge at height
// `at` from lo to hi across; axis 'h': a left or right edge at position `at`, from height lo to hi. dir: the way it
// faces (1 up or right, -1 down or left). skip: boxes that are moving themselves. solids: the boxes this is about, where
// they would be now (as in solids.js), for the model.
// Returns { v, line }: the position, and the line to show there.
export function pullEdge(axis,dir,at,lo,hi,skip=[],solids=[]){
  if(!S.settings.snap) return null;
  const tol=Math.min(CATCH_PX/view.scale,CATCH_IN), flat=axis==='z';
  let v=null, d=tol, from=lo, to=hi;
  for(const it of elevShown()){
    if(it.poly || it.box && skip.includes(it.box)) continue;
    const [e0,e1,s0,s1]=flat?[it.z0,it.z,it.h0,it.h1]:[it.h0,it.h1,it.z0,it.z];
    for(const e of [e0,e1]) if(Math.abs(e-at)<=d){ d=Math.abs(e-at); v=e; from=Math.min(lo,s0); to=Math.max(hi,s1); }
  }
  // The model: the first thing the edge would touch. The floor is height 0 even where the model is a hair off it.
  const {k,s}=ELEV[mode][flat?'V':'H'], room=modelRoom(solids,dir*s>0?k+3:k,tol); let m=room===null?null:at+dir*room;
  if(k===2 && (m===null ? Math.abs(at)<=tol : Math.abs(m)<=0.05)) m=0;
  if(m!==null && Math.abs(m-at)<=d){ v=m; from=lo; to=hi; }
  return v===null?null:{v,line:flat?{a:{x:from,y:-v},b:{x:to,y:-v}}:{a:{x:v,y:-from},b:{x:v,y:-to}}};
}
// How much further side i of these boxes can go before one of them touches the model (less than 0: already past it by
// that much), when that is within tol. Otherwise null.
function modelRoom(solids,i,tol){
  let best=null;
  for(const B of solids){ const v=stopAt(B,i,tol); if(v!==null){ const d=(i<3?-1:1)*(v-B[i]); if(best===null||d<best) best=d; } }
  return best;
}
// Moving boxes by d along one axis: e0 and e1 are their outer edges before the move, lo..hi what they cover the other
// way, refs what the grid pulls. An axis that is barely dragged stays where it was.
export function pullMove(axis,d,e0,e1,lo,hi,skip,refs,solids){
  if(Math.abs(d)>GRID_PX/view.scale){
    const near=[pullEdge(axis,-1,e0+d,lo,hi,skip,solids),pullEdge(axis,1,e1+d,lo,hi,skip,solids)].map((p,i)=>p&&{d:p.v-(i?e1:e0),line:p.line}).filter(Boolean);
    if(near.length) return near.reduce((a,b)=>Math.abs(b.d-d)<Math.abs(a.d-d)?b:a);
  }
  return {d:softMove(d,refs),line:null};
}
// What else moving boxes catch on in the plan and in 3D: the other boxes and straight walls, as in solids.js.
function standing(skip){
  const out=S.boxes.filter(b=>!skip.includes(b)).map(solid);
  for(const w of S.walls){
    if(w.invis) continue;
    const q=wallBodyWorld(w), t=q.t/2, x=Math.abs(q.n.x), y=Math.abs(q.n.y); if(x>1e-6&&y>1e-6) continue;
    out.push([Math.min(q.p0.x,q.p1.x)-x*t,Math.min(q.p0.y,q.p1.y)-y*t,Math.min(w.z0||0,wh(w)),Math.max(q.p0.x,q.p1.x)+x*t,Math.max(q.p0.y,q.p1.y)+y*t,wh(w)]);
  }
  return out;
}
// The nearest thing side i of these boxes comes close to, or null: { m: how much further that is, v: where, i, from, to
// (what it covers across, for a line in the plan) }.
function nearSide(at,i,tol,others){
  const a=i%3, o=a?0:1, e=(i<3?Math.min:Math.max)(...at.map(b=>b[i])), lo=Math.min(...at.map(b=>b[o])), hi=Math.max(...at.map(b=>b[o+3]));
  let best=null; const add=(m,from,to)=>{ if(Math.abs(m)<=tol && (!best||Math.abs(m)<Math.abs(best.m)-1e-9)) best={m,v:e+m,i,from,to}; };
  if(a===2) add(-e,lo,hi);   // the floor, also where the model is a hair off it
  const m=modelRoom(at,i,tol); if(m!==null && !(a===2 && Math.abs(e+(i<3?-m:m))<=0.05)) add(i<3?-m:m,lo,hi);
  for(const q of others) for(const v of [q[a],q[a+3]]) add(v-e,Math.min(lo,q[o]),Math.max(hi,q[o+3]));
  return best;
}
const catchTol=()=>Math.min(CATCH_PX/view.scale,CATCH_IN);
// Moving boxes by `by` (x, y, height), along these axes. L: the boxes before the move (as in solids.js), objs: which ones
// they are, refs: per axis, what the grid pulls. Each axis catches on the model, on the other boxes, on straight walls and
// on the floor, and otherwise on the grid. Returns { by, caught (from nearSide) }.
export function pullBoxes(L,objs,by,axes,refs){
  if(!S.settings.snap) return {by,caught:[]};
  const tol=catchTol(), others=standing(objs), to=by.map((d,a)=>axes.includes(a)?softMove(d,refs[a]):0), caught=[];
  for(const a of axes){
    if(Math.abs(by[a])<=GRID_PX/view.scale) continue;
    const at=L.map(b=>b.map((v,i)=>v+(i%3===a?by[a]:to[i%3]))), [p,q]=[nearSide(at,a,tol,others),nearSide(at,a+3,tol,others)];
    const best=p&&q?(Math.abs(q.m)<Math.abs(p.m)-1e-9?q:p):p||q;
    if(best){ to[a]=by[a]+best.m; caught.push(best); }
  }
  return {by:to,caught};
}
// Moving boxes in the plan by dx, dy. Returns { dx, dy, lines (to show there) }.
export function pullPlan(boxes,dx,dy,refs){
  const {by,caught}=pullBoxes(boxes.map(m=>solid({...m.obj,x:m.ox,y:m.oy})),boxes.map(m=>m.obj),[dx,dy,0],[0,1],[refs.x,refs.y]);
  return {dx:by[0],dy:by[1],lines:caught.map(c=>c.i%3?{a:{x:c.from,y:c.v},b:{x:c.to,y:c.v}}:{a:{x:c.v,y:c.from},b:{x:c.v,y:c.to}})};
}
// Pulling side i of a box to v (in 3D). Returns { v, caught }.
export function pullSide(b,i,v){
  if(!S.settings.snap) return {v,caught:false};
  const B=solid(b); B[i]=v; const n=nearSide([B],i,catchTol(),standing([b]));
  return n?{v:n.v,caught:true}:{v:softG(v),caught:false};
}
// Drawing a box: how low it may go. It stops at the floor unless it was started below it.
const lowFrom=a=>-a.y<0?lowZ():0;
export const boxStart=p=>isLevel(mode)?p:{x:p.x,y:Math.min(p.y,-lowZ())};
// The corner opposite `a`, following the pointer: both of its edges catch.
export function boxCorner(a,wp){
  const low=isLevel(mode)?-Infinity:lowFrom(a), z=Math.max(low,-wp.y), az=-a.y, body=h=>[boxBetween(a,{x:h,y:-z}).B];   // the box as it would be now
  const p=pullEdge('h',wp.x<a.x?-1:1,wp.x,Math.min(az,z),Math.max(az,z),[],body(wp.x)), h=p?p.v:softG(wp.x);
  const q=pullEdge('z',z<az?-1:1,z,Math.min(a.x,h),Math.max(a.x,h),[],body(h)), top=clamp(q?q.v:softG(z),low,Infinity);
  return {p:{x:h,y:0-top},kind:p||q?'wall':gridLine(wp.x)!==null||gridLine(z)!==null?'grid':'free',lines:[p,q].filter(Boolean).map(e=>e.line)};
}
