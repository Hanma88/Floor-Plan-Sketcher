// Pointer input in the side views, and in Top and Bottom: dragging heights, edges and positions, moving a selection, and new boxes.
import { byId, drag, here, lpTimer, mode, multi, S, set, tool, uid } from '../state.js';
import { clamp, dist } from '../geom.js';
import { after, snapshot } from '../history.js';
import { isSel, selBoxes, selList, setSel } from '../selection.js';
import { softG, softMove } from '../snap.js';
import { pullEdge, pullMove } from '../sideSnap.js';
import { bounds, wh } from '../model/walls.js';
import { isLevel } from '../sides.js';
import { draw } from '../render/draw.js';
import { ELEV, elevHit, elevItems, elevShown } from '../render/elevation.js';
import { fmt } from '../units.js';
import { solid } from '../step/fit.js';
import { meets } from '../step/solids.js';
import { lowZ, sectionLines, world } from '../step/store.js';
import { hitCorner, hitNotes, newOpening, pickedAt } from './tools.js';
import { frontBack, lowOf, putSide, rise, shiftSide, sideMembers, span } from './move.js';
import { pressCorner, pressEmpty, pressItem } from './pointer.js';
import { toast } from '../ui/feedback.js';
import { hitWiring, hitZone, pressWiring } from '../elec/edit.js';
import { renderPanel } from '../ui/panel.js';

export function elevDown(e,sp,wp){
  clearTimeout(lpTimer);
  const corner=mode==='bottom'&&tool==='select'&&hitCorner(sp); if(corner){ pressCorner(corner); return; }
  const free=tool==='select'&&!pickedAt(sp), n=free?hitNotes(sp):null, q=free&&!n?hitWiring(sp)||hitZone(sp):null, h=n?null:elevHit(sp);
  if(q){ pressWiring(e,q,sp,wp); return; }
  if(tool==='door'||tool==='window'){
    if(!h || !h.it.facing || h.type==='box'){ toast(`Click on a wall that faces you to add a ${tool}`); return; }
    const E=ELEV[mode], w=h.it.w, s=(wp.x-E.h(w.a))/h.it.hu;
    newOpening(w,tool,s); return;
  }
  if(!n && !h){ pressEmpty(e,sp,wp); return; }
  const pre=JSON.stringify(S);
  if(n){ const item=n.type==='label'?{type:'label',id:n.l.id}:{type:'dim',id:n.d.id}; pressItem(e,item,sp,wp,{go:()=>startSideMove(item,wp,pre)}); return; }
  if(h.type==='wall' && h.zone==='bottom'){
    if(!isSel('wall',h.w.id)) setSel([{type:'wall',id:h.w.id}]);
    const targets=selList().filter(i=>i.type==='wall').map(i=>byId(S.walls,i.id)).filter(Boolean);
    set.drag({type:'wbottom',pre,targets}); renderPanel(); draw(); return;
  }
  if(h.type==='wall' && h.zone==='top'){
    if(!isSel('wall',h.w.id)) setSel([{type:'wall',id:h.w.id}]);
    const targets=selList().filter(i=>i.type==='wall').map(i=>byId(S.walls,i.id)).filter(Boolean);
    set.drag({type:'height',pre,targets}); renderPanel(); draw(); return;
  }
  // Walls stay where they are here, and can fill the whole view: dragging on one draws a box around things to select.
  if(h.type==='wall'){ pressItem(e,{type:'wall',id:h.w.id},sp,wp,{go:()=>set.drag({type:'marquee',a:wp,b:wp,add:drag.additive})}); return; }
  // A box, door or window: dragging an edge resizes it, unless it is one of several selected items: those move together.
  const item=h.type==='box'?{type:'box',id:h.box.id}:{type:'open',id:h.o.id};
  pressItem(e,item,sp,wp,{go:()=>{
    if(h.zone==='body' || (multi.length && isSel(item.type,item.id))){ startSideMove(item,wp,pre); return; }
    setSel([item]);
    set.drag(h.type==='open'?{type:'oEdge',pre,o:h.o,w:h.it.w,hu:h.it.hu,zone:h.zone}:{type:'bEdge',pre,box:h.box,edge:h.zone,low:lowOf(h.box)});
    renderPanel();
  }});
}
// Move the selection: boxes, doors and windows, the wiring, and this view's measurements and text. Walls stay where they are.
export function startSideMove(item,start,pre){
  if(!isSel(item.type,item.id)) setSel([item]);
  const list=selList();
  if(list.length===1 && item.type==='dim'){ set.drag({type:'dimoff',pre,d:byId(S.dims,item.id)}); renderPanel(); return; }
  set.drag({type:'sMove',pre,start,...sideMembers(list)}); renderPanel();
}
function sideMoveTo(wp){
  const {refs,rect}=drag, skip=drag.boxes.map(b=>b.o); let x=wp.x-drag.start.x, z=drag.start.y-wp.y;
  drag.lines=[];
  const move=(axis,d,range,lims,solids)=>{   // along one axis; range: what the boxes cover the other way; solids: where they would be
    const p=rect?pullMove(axis,d,...rect[axis],...range,skip,refs[axis],solids):{d:refs[axis].length?softMove(d,refs[axis]):d}, to=clamp(p.d,...lims);
    if(p.line && to===p.d) drag.lines.push(p.line);
    return to;
  };
  const at=(axis,d)=>rect&&rect[axis].map(v=>v+d);
  const {hv,uv}=drag, bodies=(h,v)=>drag.boxes.map(b=>solid({x:b.x+hv.x*h+uv.x*v,y:b.y+hv.y*h+uv.y*v,w:b.o.w,d:b.o.d,z0:b.z0+uv.z*v,z1:b.z1+uv.z*v})), z0=clamp(softMove(z,refs.z),...drag.dz);
  x=move('h',x,at('z',z0),drag.dh,bodies(x,z0)); z=move('z',z,at('h',x),drag.dz,bodies(x,z));
  shiftSide(drag,x,z);
}
// How deep a box drawn here is, and where: like the selected box, or 24" at the section line (in the middle of the
// plan when there is no model). at: its near or far side in the plan, whichever has the smaller x or y.
// In Top and Bottom that is its height: like the selected box, or it comes down from above until it touches something (the floor at
// last), or up from below, under a model (from 'low': nothing fits under that). r: the part of the plan it covers there, as [x0, y0, , x1, y1].
export function newDepth(r){
  const fb=frontBack(), b=selBoxes().pop();
  if(isLevel(mode)){
    if(b) return {at:b.z0,size:b.z1-b.z0,from:'same'};
    if(mode==='top'){ const at=Math.max(0,r?meetsFrom(r,true)??0:0); return {at,size:at>0.01?4:36,from:at>0.01||!r?'top':'floor'}; }
    if(!world()) return {at:0,size:36,from:'floor'};
    const low=lowZ(), m=r?meetsFrom(r,false):null, top=m===null?0:low<0?Math.min(0,m):m, at=Math.max(low,top-12), room=top-at>=1; return {at,size:room?top-at:12,from:room||!r?'bottom':'low'};
  }
  if(b) return {at:fb?b.y:b.x,size:fb?b.d:b.w,from:'box'};
  const L=sectionLines(), q=!L&&bounds(), mid=L?(fb?L.fy:L.lx):q?(fb?q.minY+q.maxY:q.minX+q.maxX)/2:0;
  return {at:mid-12,size:24,from:L?'section':'middle'};
}
// The height of the first thing that a box over this part of the plan would touch on its way down (or up), or null. What it only reaches
// over by an inch doesn't count.
function meetsFrom(r,down){
  const t=[0,1].map(a=>Math.min(1,(r[a+3]-r[a])/4)), B=[r[0]+t[0],r[1]+t[1],0,r[3]-t[0],r[4]-t[1],0], E=ELEV[mode], p=E.up({y:B[1]}), q=E.up({y:B[4]}), w=world(), all=[];
  const m=w&&meets(w.items,B,down?2:5,down?w.bb[5]+1:w.bb[2]-1); if(m) all.push(m.at);
  for(const it of elevItems()) if(!it.poly&&it.h0<B[3]&&it.h1>B[0]&&it.z0<Math.max(p,q)&&it.z>Math.min(p,q)) all.push(it.box?(down?it.box.z1:it.box.z0):down?wh(it.w):it.w.z0||0);
  return all.length?(down?Math.max:Math.min)(...all):null;
}
// The box between two corners of the drawing: { B: as [x0, y0, z0, x1, y1, z1], D: the axis that can't be seen here, size: how long it is
// along that, from: where that comes from }.
export function boxBetween(a,b){
  const {H,V}=ELEV[mode], D=3-H.k-V.k, B=[0,0,0,0,0,0], put=(k,p,q)=>{ B[k]=Math.min(p,q)+0; B[k+3]=Math.max(p,q)+0; };
  put(H.k,a.x*H.s,b.x*H.s); put(V.k,0-a.y*V.s,0-b.y*V.s);
  const n=newDepth(B); put(D,n.at,n.at+n.size); return {B,D,size:n.size,from:n.from};
}
export function finishSideBox(a,b){
  const {B,D,size,from}=boxBetween(a,b), len=k=>k===D?size:B[k+3]-B[k];
  snapshot();
  const bx={id:uid(),x:B[0],y:B[1],w:len(0),d:len(1),z0:B[2],z1:B[5]};
  S.boxes.push(bx); setSel([{type:'box',id:bx.id}]); after();
  if(!elevShown().some(i=>i.box===bx)) toast('The box is behind something nearer. Turn on See-through side views to see it, or move it in Plan.');
  else if(from==='section'||from==='middle') toast(`Box added, 2 feet deep, ${from==='section'?'where this view slices the model':'in the middle of the plan'}. Change that in Plan.`);
  else if(from==='low') toast(`Box added at the lowest point of the model: there is no room under it here. Change its heights in the panel.`);
  else if(isLevel(mode)&&from!=='same') toast(`Box added ${{top:'on top of what is there',bottom:'under what is there',floor:'on the floor'}[from]}, ${fmt(size)} tall. Change its heights in the panel.`);
}
export function elevDragMove(wp){
  const E=ELEV[mode], z=-wp.y;
  if(drag.type==='height'){
    let hz=Math.max(softG(z),1);
    for(const w of drag.targets){ let mn=(w.z0||0)+0.5; for(const o of S.openings) if(o.wallId===w.id) mn=Math.max(mn,o.head); w.h=Math.max(hz,mn); }
    return;
  }
  if(drag.type==='wbottom'){ const zz=Math.max(0,softG(z)); for(const w of drag.targets) w.z0=clamp(zz,0,wh(w)-0.5); return; }
  if(drag.type==='sMove'){ sideMoveTo(wp); return; }
  // A box's edge catches on the model, the floor and other things, and otherwise on the grid.
  if(drag.type==='bEdge'){
    const b=drag.box, flat=drag.edge==='top'||drag.edge==='bottom', dir=drag.edge==='top'||drag.edge==='right'?1:-1, {k,s}=flat?E.V:E.H, i=k+(dir*s>0?3:0), at=flat?z:wp.x;
    const B=solid(b); B[i]=at*s;   // the box with this edge there
    const p=pullEdge(flat?'z':'h',dir,at,...(flat?span:rise)(b),[b],B[k]<B[k+3]?[B]:[]); drag.lines=p?[p.line]:[];
    putSide(b,i,(p?p.v:softG(at))*s,drag.low); return;
  }
  const o=drag.o, w=drag.w, L=dist(w.a,w.b), H=wh(w);
  if(drag.zone==='head'){ o.head=clamp(softG(z),o.sill+0.5,H); return; }
  if(drag.zone==='sill'){ o.sill=clamp(softG(z),0,o.head-0.5); return; }
  const target=(softG(wp.x)-E.h(w.a))/drag.hu, A=o.pos, B=o.pos+o.width, leftIsA=drag.hu>0;
  const end=drag.zone==='left'?(leftIsA?'A':'B'):(leftIsA?'B':'A');
  if(end==='A'){ const nA=clamp(target,0,B-0.5); o.pos=nA; o.width=B-nA; }
  else { const nB=clamp(target,A+0.5,L); o.width=nB-A; }
}
