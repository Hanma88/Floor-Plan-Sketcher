// Moving the selection by an exact amount. Shared by dragging (pointer.js, elevInput.js), the arrow keys (nudge)
// and "Place at a distance…" (place.js), so all of them move the same things and stop at the same limits.
import { arrOf, byId, drag, here, hist, mode, redoStack, S } from '../state.js';
import { clamp, dist } from '../geom.js';
import { after, snapshot } from '../history.js';
import { selBoxes, selList } from '../selection.js';
import { G } from '../viewport.js';
import { groupAt, splitWalls, wallU, wh } from '../model/walls.js';
import { computeWallOff, dimWorld, faceAt, wallBodyWorld } from '../model/topology.js';
import { ELEV, elevItems } from '../render/elevation.js';
import { right3D } from '../render/view3d.js';
import { lowZ } from '../step/store.js';
import { toast } from '../ui/feedback.js';
import { riders } from '../elec/model.js';

export const frontBack=()=>mode==='front'||mode==='back';
// What a move by 1" to the right in this side view is in the plan, and what one by 1" up in the drawing is (in Top and Bottom that is
// a move along the floor too).
export const across=()=>{ const E=ELEV[mode]; return {x:E.h({x:1,y:0}),y:E.h({x:0,y:1})}; };
export const upward=()=>{ const {k,s}=ELEV[mode].V; return {x:0,y:k===1?s:0,z:k===2?s:0}; };
// What a move by x to the right and y down on the drawing is in the plan, in any flat view.
export function inPlanBy(x,y){ if(mode==='plan') return {x,y,z:0}; const h=across(), u=upward(); return {x:h.x*x-u.x*y,y:h.y*x-u.y*y,z:0-u.z*y}; }
// A box's left and right edges in this side view, and its lower and upper edge in the drawing.
export const span=b=>{ const E=ELEV[mode], p=E.h(b), q=E.h({x:b.x+b.w,y:b.y+b.d}); return [Math.min(p,q),Math.max(p,q)]; };
export const rise=b=>{ const {k,s}=ELEV[mode].V; if(k===2) return [b.z0,b.z1]; const p=b.y*s, q=(b.y+b.d)*s; return [Math.min(p,q),Math.max(p,q)]; };
// Pulls side i of a box (as in solids.js: 0 left, 1 back, 2 bottom, 3 right, 4 front, 5 top of it in the plan) to v. The opposite
// side stays, and the bottom goes no lower than `low`.
export function putSide(b,i,v,low=-Infinity){
  if(i===5) b.z1=Math.max(v,b.z0+0.25);
  else if(i===2) b.z0=clamp(v,low,b.z1-0.25);
  else { const [at,len]=i%3?['y','d']:['x','w'], lo=b[at], hi=lo+b[len]; if(i<3){ b[at]=Math.min(v,hi-0.25); b[len]=hi-b[at]; } else b[len]=Math.max(v,lo+0.25)-lo; }
}
// How low a box may go: it stops at the floor, unless it is already below it.
export const lowOf=b=>b.z0<0?Math.min(lowZ(),b.z0):0;
const ends=a=>a.length?[Math.min(...a),Math.max(...a)]:[];
// Moves one box, and what is on it, by [x, y, z] in the plan, in any view. Like a drag it stops at the floor: false when it did.
export function shiftBox(b,[x,y,z]){
  const ride=riders([{type:'box',id:b.id}]), tall=b.z1-b.z0, low=Math.max(lowOf(b)-b.z0,...ride.devs.map(({p})=>p.z<0?-Infinity:-p.z)), up=Math.max(z,low);
  b.x+=x; b.y+=y; b.z0+=up; b.z1=b.z0+tall; ride.shift(x,y,up); return up===z;
}

// ---- in the plan ----
// members: every point that moves (walls take the ends of the walls joined to them along). ride: the wiring and pipes that go
// along. refs: the outer edges the grid pulls (text and room fills are not measured items, and those only count on
// their own). cells: painted squares on their own go by whole squares.
export function planMembers(list){
  const pts=new Set(), ride=riders(list);
  for(const i of list){
    const o=byId(arrOf(i.type),i.id); if(!o) continue;
    if(i.type==='wall'){ for(const m of groupAt(o.a)) pts.add(m.obj); for(const m of groupAt(o.b)) pts.add(m.obj); }
    else if(i.type==='dim'){ pts.add(o.a); pts.add(o.b); }
    else if(i.type==='open'||i.type==='wire'||i.type==='pipe'||i.type==='dev') continue;
    else pts.add(o);
  }
  const ck=q=>Math.round(q.x*1000)+','+Math.round(q.y*1000), moved=new Set([...pts].map(ck));
  for(const f of S.fills){ if(f.kind!=='region'||pts.has(f)) continue; const face=faceAt(f); if(face && face.poly.every(q=>moved.has(ck(q)))) pts.add(f); }
  const free=o=>S.labels.includes(o)||S.fills.includes(o), rx=[], ry=[];
  for(const o of [...pts].some(p=>!free(p))?pts:ride.points) if(!free(o)){ rx.push(o.x,o.x+(o.w||0)); ry.push(o.y,o.y+(o.d||0)); }
  return {ride,members:[...pts].map(o=>({obj:o,ox:o.x,oy:o.y})),refs:{x:ends(rx),y:ends(ry)},cells:!rx.length&&[...pts].some(o=>o.kind==='cell')};
}
export function shiftPlan(m,dx,dy){ for(const q of m.members){ q.obj.x=q.ox+dx; q.obj.y=q.oy+dy; } m.ride.shift(dx,dy); }

// ---- in a side view, and in Top and Bottom ----
// Boxes, doors and windows, wiring and pipes, "don't drill" areas, and this view's measurements and text. Walls stay where they are. dh, dz: how far it can
// go before something reaches the floor or the end of its wall. rect: what the boxes cover.
export function sideMembers(list){
  const E=ELEV[mode], tall=E.V.k===2, its=elevItems(), boxes=[], areas=[], ops=[], pts=[], ride=riders(list), h=[], z=[], dh=[-Infinity,Infinity], dz=[-Infinity,Infinity];
  const limit=(r,lo,hi)=>{ r[0]=Math.max(r[0],lo); r[1]=Math.min(r[1],hi); };
  for(const i of list){
    const o=byId(arrOf(i.type),i.id); if(!o) continue;
    if(i.type==='box'){ boxes.push({o,x:o.x,y:o.y,z0:o.z0,z1:o.z1}); h.push(...span(o)); z.push(...rise(o)); if(tall) limit(dz,lowOf(o)-o.z0,Infinity); }
    else if(i.type==='open'){
      const it=its.find(q=>q.w&&q.w.id===o.wallId&&q.facing); if(!it) continue;
      const w=it.w, hu=it.hu, h0=E.h(w.a)+o.pos*hu, room=Math.max(0,dist(w.a,w.b)-o.width), high=o.head-o.sill;
      ops.push({o,hu,h0,pos:o.pos,sill:o.sill,head:o.head}); h.push(h0,h0+o.width*hu); z.push(o.sill,o.head);
      limit(dh,...[-o.pos*hu,(room-o.pos)*hu].sort((a,b)=>a-b)); limit(dz,-o.sill,Math.max(0,wh(w)-high)-o.sill);
    }
    else if(i.type==='zone'){ if(!tall){ areas.push({o,x:o.x,y:o.y}); h.push(...span(o)); z.push(...rise(o)); } }
    else if((i.type==='dim'||i.type==='label') && here(o)) for(const p of i.type==='dim'?[o.a,o.b]:[o]){ pts.push({p,x:p.x,y:p.y}); if(i.type==='dim'){ h.push(p.x); z.push(-p.y); } }
  }
  if(tall) for(const {p} of ride.devs) limit(dz,p.z<0?-Infinity:-p.z,Infinity);   // a device doesn't go through the floor either
  if(!h.length) for(const p of ride.points){ h.push(E.h(p)); z.push(E.up(p)); }
  for(const r of [dh,dz]) r[1]=Math.max(r[0],r[1]);
  return {boxes,areas,ops,pts,ride,hv:across(),uv:upward(),refs:{h:ends(h),z:ends(z)},dh,dz,
    rect:boxes.length?{h:ends(boxes.flatMap(b=>span(b.o))),z:ends(boxes.flatMap(b=>rise(b.o)))}:null};
}
export function shiftSide(m,x,z){
  const by=inPlanBy(x,0-z);
  for(const q of m.areas){ q.o.x=q.x+by.x; q.o.y=q.y+by.y; }
  for(const b of m.boxes){ b.o.x=b.x+by.x; b.o.y=b.y+by.y; b.o.z0=b.z0+by.z; b.o.z1=b.o.z0+(b.z1-b.z0); }
  for(const q of m.ops){ q.o.pos=q.pos+x/q.hu; q.o.sill=q.sill+z; q.o.head=q.o.sill+(q.head-q.sill); }
  for(const q of m.pts){ q.p.x=q.x+x; q.p.y=q.y-z; }
  m.ride.shift(by.x,by.y,by.z);
}

// ---- both ----
const rectPts=(x0,y0,x1,y1)=>[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];
// The selection as one thing to move in the open view, or null when nothing in it can move here.
// to(x,y): puts it x to the right and y down from where it is now, and returns how far it could really go.
// corners: of its solid parts (none for text and measurements). along: a door or window in the plan only slides
// along its wall. joined(w): does this wall move, or stretch, with it?
export function mover(){
  const list=selList(); if(!list.length) return null;
  if(mode==='3d'){   // boxes, wiring and pipes only, along the floor
    const m=selBoxes().map(o=>({o,x:o.x,y:o.y})), ride=riders(list); if(!m.length&&!ride.points.length) return null;
    return {corners:[],joined:()=>false,to(x,y){ for(const b of m){ b.o.x=b.x+x; b.o.y=b.y+y; } ride.shift(x,y); return {x,y}; }};
  }
  const one=list.length===1?byId(arrOf(list[0].type),list[0].id):null, plan=mode==='plan', none=()=>false;
  if(one && list[0].type==='dim'){ const off=one.off, {n}=dimWorld(one); return {corners:[],joined:none,to(x,y){ one.off=off+x*n.x+y*n.y; return {x,y}; }}; }
  if(plan && one && list[0].type==='open'){
    const w=byId(S.walls,one.wallId); if(!w) return null;
    const {L,u}=wallU(w), p0=one.pos, at=s=>({x:w.a.x+u.x*s,y:w.a.y+u.y*s});
    return {along:u,corners:[at(p0),at(p0+one.width)],joined:q=>q===w,to(x,y){ const s=clamp(x*u.x+y*u.y,-p0,Math.max(-p0,L-one.width-p0)); one.pos=p0+s; return {x:s*u.x,y:s*u.y}; }};
  }
  if(plan){
    const m=planMembers(list), moving=new Set(m.members.map(q=>q.obj)), corners=[]; if(!moving.size&&!m.ride.points.length) return null;
    computeWallOff();
    for(const i of list){
      const o=byId(arrOf(i.type),i.id);
      if(i.type==='box'||i.type==='zone') corners.push(...rectPts(o.x,o.y,o.x+o.w,o.y+o.d));
      else if(i.type==='dev') corners.push({x:o.x,y:o.y});
      else if(i.type==='wall'){ const B=wallBodyWorld(o), t=B.t/2; for(const p of [B.p0,B.p1]) for(const s of [t,-t]) corners.push({x:p.x+B.n.x*s,y:p.y+B.n.y*s}); }
    }
    const cell=m.cells&&m.members.find(q=>q.obj.kind==='cell').obj.w;
    return {corners,cell,walls:list.some(i=>i.type==='wall'),joined:w=>moving.has(w.a)||moving.has(w.b),to(x,y){ shiftPlan(m,x,y); return {x,y}; }};
  }
  const m=sideMembers(list), devs=list.filter(i=>i.type==='dev').map(i=>byId(S.devices,i.id)).filter(Boolean); if(!m.boxes.length&&!m.areas.length&&!m.ops.length&&!m.pts.length&&!m.ride.points.length) return null;
  return {corners:[...[...m.boxes,...m.areas].flatMap(b=>{ const [a,c]=span(b.o), [d,e]=rise(b.o); return rectPts(a,-e,c,-d); }),...m.ops.flatMap(q=>rectPts(q.h0,-q.head,q.h0+q.o.width*q.hu,-q.sill)),...devs.map(d=>({x:ELEV[mode].h(d),y:-ELEV[mode].up(d)}))],joined:none,
    to(x,y){ const h=clamp(x,...m.dh), z=clamp(-y,...m.dz); shiftSide(m,h,z); return {x:h,y:0-z}; }};
}

// The arrow keys. Presses in a row are one move: one undo step, and walls passed on the way are not cut or picked up
// (as with dragging, where that happens when the button is let go).
let burst=null;
export function endNudge(){
  if(!burst) return;
  const b=burst; burst=null; clearTimeout(b.timer); if(S!==b.doc||!b.m.walls) return;
  const was=JSON.stringify(S.walls); splitWalls(); if(JSON.stringify(S.walls)!==was) after();
}
// x, y: the arrow's direction on screen. size: 'big' (a grid square), 'small' (the "Round to" step) or 1".
export function nudge(x,y,size){
  if(drag) return;
  if(mode==='3d'){ const r=right3D(); [x,y]=[r.x*x-r.y*y,r.y*x+r.x*y]; }   // right on screen, or away from the viewer
  const key=mode+JSON.stringify(selList()); let first=false;
  if(!burst || burst.key!==key || burst.doc!==S || redoStack.length || hist[hist.length-1]!==burst.pre){
    endNudge();
    const m=mover();
    if(!m){ toast(mode==='3d'?'Only boxes, wiring and pipes move in 3D':mode==='plan'?'Doors and windows move one at a time in the plan':'Switch to Plan to move walls'); return; }
    snapshot(); first=true; burst={key,doc:S,pre:hist[hist.length-1],m,x:0,y:0};
  }
  const {m}=burst, u=m.along, dot=u?x*u.x+y*u.y:0, step=m.cell||(size==='big'?G():size==='small'?S.settings.prec:1);
  const v=u?(Math.abs(dot)<0.3?{x:0,y:0}:{x:Math.sign(dot)*u.x,y:Math.sign(dot)*u.y}):{x,y};
  const got=m.to(burst.x+v.x*step,burst.y+v.y*step);
  if(Math.hypot(got.x-burst.x,got.y-burst.y)<1e-9){ if(first){ hist.pop(); burst=null; } return; }   // it can't go that way
  burst.x=got.x; burst.y=got.y;
  clearTimeout(burst.timer); burst.timer=setTimeout(endNudge,800); after();
}
