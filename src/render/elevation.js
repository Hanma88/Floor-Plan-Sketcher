// The flat views from outside (Front, Back, Left, Right, and Top and Bottom): projection, visibility, drawing and hit testing.
import { here, mode, P, pile, S, set } from '../state.js';
import { clamp, pip, proj } from '../geom.js';
import { fmt, fmtZ } from '../units.js';
import { isSel } from '../selection.js';
import { toS } from '../viewport.js';
import { wh } from '../model/walls.js';
import { buildNodeT, computeWallOff, dimWorld, wallBodyWorld } from '../model/topology.js';
import { DARK, LIGHT } from './palette.js';
import { clearOf, nameIn, nameRoom, smallText, tint } from './boxLook.js';
import { dimLine, drawGrid } from './draw.js';
import { drawDims, drawLabels, drawOverlay } from './plan.js';
import { drawUnderlayElev, tag } from '../step/draw.js';
import { isLevel, sideName } from '../sides.js';
import { drawFit, drawOverlap, overlap } from '../step/fit.js';
import { drawFloorPick } from '../step/floor.js';
import { behind, elevBounds as underlayElevBounds } from '../step/store.js';
import { drawWiring, drawZones } from '../elec/draw.js';
import { wiringSpots } from '../elec/model.js';
import { drawAxlePick } from '../load/axles.js';
import { drawLoad, wheelSpots } from '../load/draw.js';
import { boxTag } from '../load/model.js';

// h = left-to-right position as seen from that side, up = how high it is in the drawing, d = distance from the viewer, dir = the way
// the viewer looks along the floor. H and V: which axis of the plan runs to the right and up (k: 0 x, 1 y, 2 height; s: -1 when it
// runs the other way). A point of the drawing is { x: h, y: -up }.
// The keys are fixed: front looks from the bottom edge of the plan, left from its left edge. Their names can change (sides.js).
// Top looks straight down, turned like the plan. Bottom looks straight up: left stays left, and what is at the bottom of the plan
// is at the top there, as on drawings.
export const ELEV={
  front: {h:p=>p.x, up:p=>p.z, d:p=>-p.y,dir:{x:0,y:-1},H:{k:0,s:1}, V:{k:2,s:1}},
  back:  {h:p=>-p.x,up:p=>p.z, d:p=>p.y, dir:{x:0,y:1}, H:{k:0,s:-1},V:{k:2,s:1}},
  left:  {h:p=>p.y, up:p=>p.z, d:p=>p.x, dir:{x:1,y:0}, H:{k:1,s:1}, V:{k:2,s:1}},
  right: {h:p=>-p.y,up:p=>p.z, d:p=>-p.x,dir:{x:-1,y:0},H:{k:1,s:-1},V:{k:2,s:1}},
  top:   {h:p=>p.x, up:p=>-p.y,d:p=>-p.z,dir:{x:0,y:0}, H:{k:0,s:1}, V:{k:1,s:-1}},
  bottom:{h:p=>p.x, up:p=>p.y, d:p=>p.z, dir:{x:0,y:0}, H:{k:0,s:1}, V:{k:1,s:1}}
};
// The things in this view, far to near: { w (a wall) or box, h0, h1 (left and right), z0, z (lower and upper edge in the drawing: heights
// in a side view), d, facing, ops (doors and windows), poly (its corners, when it is a wall that stands at an angle in Top or Bottom),
// hid (in Top and Bottom: the model hides it, because it is under the roof or over the floor) }.
// In Top and Bottom the nearest is the highest or the lowest one. Of two that are equally near, the thinner one lies on the other.
function levelItem(it,corners,low,high){
  const E=ELEV[mode], poly=corners.map(p=>({x:E.h(p),y:0-E.up(p)})), hs=poly.map(p=>p.x), vs=poly.map(p=>0-p.y), h0=Math.min(...hs), h1=Math.max(...hs), z0=Math.min(...vs), z=Math.max(...vs);
  const straight=poly.every(p=>Math.min(p.x-h0,h1-p.x)<1e-6&&Math.min(0-p.y-z0,z+p.y)<1e-6);
  const xs=corners.map(p=>p.x), ys=corners.map(p=>p.y), hid=!!S.underlay&&behind(mode,{x:Math.min(...xs),y:Math.min(...ys)},{x:Math.max(...xs),y:Math.max(...ys)},low,high);
  return {...it,h0,h1,z0,z,d:mode==='top'?-high-low*1e-4:low+high*1e-4,ops:[],hid,...(straight?{}:{poly})};
}
export function elevItems(){
  computeWallOff();
  const E=ELEV[mode], nodeT=buildNodeT(), items=[], level=isLevel(mode);
  for(const w of S.walls){
    if(w.invis) continue;
    const B=wallBodyWorld(w,nodeT), ht=B.t/2;
    const cs=[{x:B.p0.x+B.n.x*ht,y:B.p0.y+B.n.y*ht},{x:B.p0.x-B.n.x*ht,y:B.p0.y-B.n.y*ht},{x:B.p1.x+B.n.x*ht,y:B.p1.y+B.n.y*ht},{x:B.p1.x-B.n.x*ht,y:B.p1.y-B.n.y*ht}];
    if(level){ items.push(levelItem({w,B,facing:false},[cs[0],cs[2],cs[3],cs[1]],Math.min(w.z0||0,wh(w)),wh(w))); continue; }
    const hs=cs.map(E.h), ds=cs.map(E.d);
    const facing=Math.abs(B.u.x*E.dir.x+B.u.y*E.dir.y)<0.3, z=wh(w);
    const it={w,B,h0:Math.min(...hs),h1:Math.max(...hs),d:(ds[0]+ds[1]+ds[2]+ds[3])/4,z,z0:Math.min(w.z0||0,z),facing,hu:E.h(B.u),ops:[]};
    if(facing) for(const o of S.openings){
      if(o.wallId!==w.id) continue;
      const s0=clamp(o.pos,0,B.L), s1=clamp(o.pos+o.width,0,B.L); if(s1-s0<1e-6) continue;
      const x0=E.h({x:w.a.x+B.u.x*s0,y:w.a.y+B.u.y*s0}), x1=E.h({x:w.a.x+B.u.x*s1,y:w.a.y+B.u.y*s1});
      const z0=clamp(o.sill,it.z0,z), z1=clamp(o.head,z0,z);
      if(z1-z0>1e-6) it.ops.push({o,h0:Math.min(x0,x1),h1:Math.max(x0,x1),z0,z1});
    }
    items.push(it);
  }
  for(const bx of S.boxes){
    const cs=[{x:bx.x,y:bx.y},{x:bx.x+bx.w,y:bx.y},{x:bx.x+bx.w,y:bx.y+bx.d},{x:bx.x,y:bx.y+bx.d}], hs=cs.map(E.h), ds=cs.map(E.d);
    if(level){ items.push(levelItem({box:bx,facing:true},cs,bx.z0,bx.z1)); continue; }
    items.push({box:bx,h0:Math.min(...hs),h1:Math.max(...hs),d:(ds[0]+ds[1]+ds[2]+ds[3])/4,z0:bx.z0,z:bx.z1,facing:true,ops:[]});
  }
  items.sort((a,b)=>b.d-a.d);
  return items;
}
export function elevBounds(){
  const items=elevItems(), E=ELEV[mode], level=isLevel(mode), ub=S.underlay?underlayElevBounds(mode):null, notes=[...S.dims.filter(here).flatMap(d=>{ const g=dimWorld(d); return [d.a,d.b,g.A,g.B]; }),...S.labels.filter(here),...[...wiringSpots(),...wheelSpots()].map(p=>({x:E.h(p),y:-E.up(p)}))];
  if(!items.length && !ub && !notes.length) return null;
  let b={minX:Infinity,maxX:-Infinity,minY:level?Infinity:0,maxY:level?-Infinity:0};   // a side view always shows the floor
  for(const it of items){ b.minX=Math.min(b.minX,it.h0); b.maxX=Math.max(b.maxX,it.h1); b.minY=Math.min(b.minY,-it.z); b.maxY=Math.max(b.maxY,-it.z0); }
  if(ub){ b.minX=Math.min(b.minX,ub.minH); b.maxX=Math.max(b.maxX,ub.maxH); b.minY=Math.min(b.minY,-ub.maxZ); b.maxY=Math.max(b.maxY,-ub.minZ); }
  for(const p of notes){ b.minX=Math.min(b.minX,p.x); b.maxX=Math.max(b.maxX,p.x); b.minY=Math.min(b.minY,p.y); b.maxY=Math.max(b.maxY,p.y); }
  if(!isFinite(b.minX)) return null;
  return b;
}
const chosen=it=>it.box?isSel('box',it.box.id):isSel('wall',it.w.id);
export function elevVisible(items,live){
  if(S.settings.seeThrough) return new Set(items);
  const vis=new Set();
  for(const it of items){
    if(!it.facing || it.hid&&!(live&&chosen(it))) continue;
    const hc=(it.h0+it.h1)/2;
    const hidden=items.some(j=>j!==it && !j.poly && !j.hid && j.d<it.d-0.5 && j.h0<=hc && hc<=j.h1 && j.z>=it.z-1e-6 && j.z0<=it.z0+1e-6);
    if(!hidden) vis.add(it);
  }
  return vis;
}
// What can be seen in this view, far to near: everything except items completely behind a nearer one.
export function elevShown(){
  const items=elevItems(); if(S.settings.seeThrough) return items;
  return items.filter((it,i)=>{ for(let k=i+1;k<items.length;k++){ const j=items[k]; if(!j.poly&&!j.hid&&j.h0<=it.h0+1e-6&&j.h1>=it.h1-1e-6&&j.z>=it.z-1e-6&&j.z0<=it.z0+1e-6) return false; } return true; });
}
export function renderElev(c,w,h,v,live){
  set.P(live?DARK:LIGHT);
  c.fillStyle=P.bg; c.fillRect(0,0,w,h);
  if(S.settings.showGrid) drawGrid(c,w,h,v);
  if(S.underlay) drawUnderlayElev(c,v,live);
  if(mode==='bottom') drawZones(c,v,live);
  const items=elevItems(), see=S.settings.seeThrough, level=isLevel(mode), Q=(x,z)=>toS({x,y:-z},v);
  const face=live?'#c3c9d2':'#d7dbe2', side=live?'#7d8592':'#9aa1ab', edge=live?'#4b5260':'#6b7280';
  const glass=live?'#1e3a5f':'#dbeafe', doorC=live?'#3a3f48':'#eceef1';
  for(const it of items){
    // What the model hides is dashed, like what is over the cut in the plan. The selected one never is.
    const A=Q(it.h0,it.z), B=Q(it.h1,it.z0), wsel=live&&chosen(it), dash=it.hid&&!see&&!wsel;
    c.globalAlpha=see?0.35:dash?0.12:1; c.fillStyle=it.box?tint(live&&overlap(it.box)?{}:it.box,live?'#8e9aae':'#c3cad5',live?.65:.45):it.facing?face:side;
    const turned=it.poly&&(()=>{ c.beginPath(); it.poly.forEach((p,i)=>{ const t=toS(p,v); if(i) c.lineTo(t.x,t.y); else c.moveTo(t.x,t.y); }); c.closePath(); });
    if(turned){ turned(); c.fill(); } else c.fillRect(A.x,A.y,B.x-A.x,B.y-A.y);
    c.globalAlpha=1; c.strokeStyle=wsel?P.accent:dash?it.box&&it.box.color&&tint(it.box,P.dim,1)||P.dim:edge; c.lineWidth=wsel?2.5:dash?1.3:1; if(dash) c.setLineDash([6,4]);
    if(turned){ turned(); c.stroke(); } else c.strokeRect(A.x,A.y,B.x-A.x,B.y-A.y); c.setLineDash([]);
    const bad=live&&it.box&&overlap(it.box); if(bad) drawOverlap(c,v,bad,A.x,A.y,B.x-A.x,B.y-A.y,wsel);
    for(const op of it.ops){
      const a=Q(op.h0,op.z1), b=Q(op.h1,op.z0), osel=live&&isSel('open',op.o.id), wdt=b.x-a.x, hgt=b.y-a.y;
      c.globalAlpha=see?0.6:1; c.fillStyle=op.o.kind==='window'?glass:doorC; c.fillRect(a.x,a.y,wdt,hgt); c.globalAlpha=1;
      c.strokeStyle=osel?P.accent:edge; c.lineWidth=osel?2.5:1.3; c.strokeRect(a.x,a.y,wdt,hgt);
      c.lineWidth=1;
      if(op.o.kind==='window'){ c.beginPath(); c.moveTo(a.x+wdt/2,a.y); c.lineTo(a.x+wdt/2,b.y); c.moveTo(a.x,a.y+hgt/2); c.lineTo(b.x,a.y+hgt/2); c.stroke(); }
      else { c.beginPath(); c.arc(a.x+wdt*0.85,a.y+hgt*0.55,Math.max(1.5,Math.min(4,wdt*0.05)),0,Math.PI*2); c.fillStyle=edge; c.fill(); }
    }
    if(wsel && live && !(level&&it.w)){
      const m=(A.x+B.x)/2; c.fillStyle=P.accent; c.fillRect(m-12,A.y-3,24,6); c.fillRect(m-12,B.y-3,24,6);
      if(it.box){ const my=(A.y+B.y)/2; c.fillRect(A.x-3,my-12,6,24); c.fillRect(B.x-3,my-12,6,24); }
    }
  }
  // names of the boxes, near to far, each where nothing nearer covers it (see-through: where no other name is), and beside
  // the measurements of other items when there is room
  const covers=[], rect=it=>{ const A=Q(it.h0,it.z), B=Q(it.h1,it.z0); return {x:A.x,y:A.y,w:B.x-A.x,h:B.y-A.y}; }, dims=S.settings.showDims?elevVisible(items,live):new Set();
  for(const it of [...items].reverse()){
    const R=rect(it), open=see||it.hid&&!(live&&chosen(it)), n=it.box&&boxTag(it.box), zs=level&&it.box?fmtZ(it.box.z0)+' – '+fmtZ(it.box.z1):'', col=live&&it.box&&isSel('box',it.box.id)&&P.accent;   // from above and below, the heights show under the name, as in the plan
    if(n){
      const lines=[...dims].filter(o=>o!==it&&o.facing).map(rect).flatMap(q=>[{x:q.x,y:q.y-17,w:q.w,h:17},{x:q.x+q.w,y:q.y,w:22,h:q.h}]);
      const at=nameIn(c,nameRoom(c,R,n,covers,lines)||clearOf(R,covers),n,zs,col); if(open&&at) covers.push(at);
    }
    else if(zs){ const q=clearOf(R,covers); if(q.w>70&&q.h>16) smallText(c,q.x+q.w/2,q.y+q.h/2,zs,col||P.dim,q.w); }
    if(!open&&!it.poly) covers.push(R);
  }
  // ground line
  if(!level){ const g0=Q(0,0).y; c.strokeStyle=live?'#d7dbe2':'#2b2f36'; c.lineWidth=2; c.beginPath(); c.moveTo(0,g0); c.lineTo(w,g0); c.stroke(); }
  drawZones(c,v,live,true); drawWiring(c,v,live);
  // measurements
  if(S.settings.showDims){
    const vis=elevVisible(items,live), done=new Set(), stack=new Map();
    for(const it of items){
      if(!vis.has(it) || !it.facing || (level&&it.box.hideDims)) continue;
      const key=Math.round(it.h1*100)+'|'+Math.round(it.z*100)+'|'+Math.round(it.z0*100);
      const isel=live&&(it.box?isSel('box',it.box.id):isSel('wall',it.w.id)), dc=isel?P.accent:it.box?P.dim2:P.dim;
      if(!done.has(key)){
        done.add(key);
        // side by side when they end at the same place; from above and below only those that would lie on each other
        const ek=Math.round(it.h1*10), row=stack.get(ek)||[]; let n=0; while(row.some(q=>q.n===n&&(!level||(q.z0<it.z&&q.z>it.z0)))) n++; row.push({n,z0:it.z0,z:it.z}); stack.set(ek,row);
        const off=16+n*24;
        if(it.z0>0.01&&!level) dimLine(c,Q(it.h1,0),Q(it.h1,it.z0),{x:1,y:0},3,off,fmt(it.z0),dc);
        dimLine(c,Q(it.h1,it.z0),Q(it.h1,it.z),{x:1,y:0},3,off,fmt(it.z-it.z0),dc);
      }
      if(it.box) dimLine(c,Q(it.h0,it.z),Q(it.h1,it.z),{x:0,y:-1},3,12,fmt(it.h1-it.h0),dc);
      for(const op of it.ops){
        const col=live&&isSel('open',op.o.id)?P.accent:P.dim2;
        if(op.z0>0.01) dimLine(c,Q(op.h0,0),Q(op.h0,op.z0),{x:-1,y:0},3,14,fmt(op.z0),col);
        dimLine(c,Q(op.h0,op.z0),Q(op.h0,op.z1),{x:-1,y:0},3,14,fmt(op.z1-op.z0),col);
        dimLine(c,Q(op.h0,op.z1),Q(op.h1,op.z1),{x:0,y:-1},3,12,fmt(op.h1-op.h0),col);
      }
    }
  }
  drawDims(c,v,live,S.dims.filter(here)); drawLabels(c,v,live,S.labels.filter(here)); if(level) nameSides(c,v,live);
  if(live){ drawLoad(c,v); drawFit(c,v); drawOverlay(c,v); drawFloorPick(c,v); drawAxlePick(c,v); }
}
// Which way is the front, in Top and Bottom: the names of the sides around the drawing. On screen they stay in sight.
function nameSides(c,v,live){
  const b=elevBounds(); if(!b) return;
  const a=toS({x:b.minX,y:b.minY},v), z=toS({x:b.maxX,y:b.maxY},v), x=(a.x+z.x)/2, y=(a.y+z.y)/2, far=mode==='top'?['back','front']:['front','back'], gap=46;
  for(const [side,px,py] of [['left',a.x-gap,y],['right',z.x+gap,y],[far[0],x,a.y-gap],[far[1],x,z.y+gap]]) tag(c,px,py,sideName(side),P.dim,'center',live?34:0);
}
// For box select: what a rectangle touches. A wall only counts when it is completely inside, because the wall
// behind a row of cabinets would otherwise always come along. What the model hides in Top and Bottom doesn't: drawing a box around
// what is on the roof would take the bed under it too.
export function elevInRect(r){
  const h0=r.x0, h1=r.x1, z0=-r.y1, z1=-r.y0, hit=q=>q.h0<=h1&&q.h1>=h0&&q.z0<=z1&&q.z1>=z0, out=[];
  for(const it of elevShown()){
    if(it.hid&&!S.settings.seeThrough) continue;
    if(it.box){ if(hit({...it,z1:it.z})) out.push({type:'box',id:it.box.id}); continue; }
    if(it.h0>=h0 && it.h1<=h1 && it.z0>=z0 && it.z<=z1) out.push({type:'wall',id:it.w.id});
    for(const o of it.ops) if(hit(o)) out.push({type:'open',id:o.o.id});
  }
  return out;
}
export function elevHit(sp){
  const items=elevItems(), Q=(x,z)=>toS({x,y:-z}), k=items.findIndex(it=>it.box&&it.box.id===pile.pick); if(k>=0) items.push(...items.splice(k,1));   // the box that was picked behind others
  for(let i=items.length-1;i>=0;i--){
    const it=items[i];
    for(const op of it.ops){
      const a=Q(op.h0,op.z1), b=Q(op.h1,op.z0);
      if(sp.x>=a.x-4&&sp.x<=b.x+4&&sp.y>=a.y-4&&sp.y<=b.y+4){
        let zone='body';
        if(Math.abs(sp.y-a.y)<=5) zone='head';
        else if(Math.abs(sp.y-b.y)<=5 && op.o.sill>0) zone='sill';
        else if(Math.abs(sp.x-a.x)<=5) zone='left';
        else if(Math.abs(sp.x-b.x)<=5) zone='right';
        return {type:'open',o:op.o,it,op,zone};
      }
    }
    const A=Q(it.h0,it.z), B=Q(it.h1,it.z0);
    const xt=it.box?6:3, turned=it.poly&&it.poly.map(p=>toS(p));
    if(turned&&!pip(sp,turned)&&!turned.some((p,i)=>proj(sp,p,turned[(i+1)%4]).d<=xt)) continue;
    if(sp.x>=A.x-xt&&sp.x<=B.x+xt&&sp.y>=A.y-6&&sp.y<=B.y+5){
      if(isLevel(mode)&&it.w) return {type:'wall',w:it.w,it,zone:'body'};   // its height can't be seen here
      let zone=Math.abs(sp.y-A.y)<=6?'top':Math.abs(sp.y-B.y)<=5?'bottom':'body';
      if(it.box && zone==='body'){ if(Math.abs(sp.x-A.x)<=6) zone='left'; else if(Math.abs(sp.x-B.x)<=6) zone='right'; }
      if(it.box) return {type:'box',box:it.box,it,zone};
      return {type:'wall',w:it.w,it,zone};
    }
  }
  return null;
}
