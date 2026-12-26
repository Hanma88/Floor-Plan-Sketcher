// Tool switching, plan hit testing, and what each drawing tool does on click
// (walls, measurements, text, doors and windows, boxes).
import { arrOf, boxDraft, byId, CUT, dimDraft, drag, gaps, here, lineTool, mode, mouse, pile, S, sel, set, snapInfo, tool, uid, view, viewTag, wallStart, wiring } from '../state.js';
import { $, canvas, ctx } from '../dom.js';
import { clamp, dist, proj } from '../geom.js';
import { after, save, snapshot } from '../history.js';
import { setSel } from '../selection.js';
import { toS, toW } from '../viewport.js';
import { snap } from '../snap.js';
import { boxCorner, boxStart } from '../sideSnap.js';
import { isLevel, turn } from '../sides.js';
import { addWall, wh } from '../model/walls.js';
import { computeWallOff, dimOff, wallBodySeg } from '../model/topology.js';
import { openingSegScreen, snapPos } from '../model/openings.js';
import { lfont } from '../render/palette.js';
import { draw } from '../render/draw.js';
import { customDimGeom, wallDimGeom } from '../render/plan.js';
import { finishSideBox } from './elevInput.js';
import { hideBox, openLabelBox } from './floating.js';
import { closeGap } from './gaps.js';
import { toast } from '../ui/feedback.js';
import { renderPanel } from '../ui/panel.js';
import { build3D, T3 } from '../render/view3d.js';
import { elevHit } from '../render/elevation.js';
import { hitWiring, hitZone } from '../elec/edit.js';
import { addZone, boxesInSide, chooseWiring, clickWiring, hoverWiring, zoning } from '../elec/tool.js';
import { renderElecPanel } from '../elec/panel.js';
import { hoverMeasure } from './measure3d.js';
import { noWay, straight, syncWays, wayAxis } from './ways.js';
import { dropParts } from '../step/parts.js';
import { syncToolBox } from '../ui/toolBox.js';

export const SIDE_TOOLS=['select','pan','door','window','box','dim','label','wire','pipe'];   // the rest only works in the plan
export const LEVEL_TOOLS=SIDE_TOOLS.filter(t=>t!=='door'&&t!=='window');   // from above and below, no wall faces you
export const TOOLS_3D=['select','wire','pipe','dim'];
export function setTool(t){
  if(mode==='3d' && !TOOLS_3D.includes(t)) return;
  if(mode!=='plan' && mode!=='3d' && !(isLevel(mode)?LEVEL_TOOLS:SIDE_TOOLS).includes(t)){ toast('Switch to Plan to use that tool'); return; }
  set.tool(t); set.picking(null); set.placing(null); if(t!=='select') dropParts(); set.wallStart(null); set.dimDraft(null); set.boxDraft(null); set.snapInfo(null); wiring.draft=wiring.over=null;
  if(lineTool()) chooseWiring();
  hideBox($('#lenBox')); hideBox($('#distBox')); closeGap(); gaps.over=null;
  document.querySelectorAll('#tools button').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));
  canvas.style.cursor=t==='pan'?'grab':t==='select'?'default':t==='label'?'text':'crosshair';
  renderElecPanel(); syncWays(); syncToolBox(); hoverMeasure(null); if(mode==='3d') build3D(false);   // the model is solid while wires or pipes are drawn on it
  refreshHover(); draw();
}
export function endChain(){ set.wallStart(null); hideBox($('#lenBox')); }
// Where a corner of a box goes for a pointer at wp. In a side view the edges of the box catch, not just its corner.
export function cornerAt(wp){
  if(mode!=='plan' && boxDraft && !zoning()) return boxCorner(boxDraft.a,wp);
  const s=snap(wp,null); return mode==='plan'?s:{...s,p:boxStart(s.p)};
}
// Where the next point of a measurement goes. With one direction chosen (ways.js), the second point is straight from the first one, level with
// the spot that the pointer catches on (at).
function dimPoint(wp){
  if(!dimDraft||wayAxis()===null) return snap(wp,dimDraft?dimDraft.a:null);
  const s=snap(wp,null), p=straight(dimDraft.a,s.p); return {p,kind:s.kind,at:s.p,guide:{a:s.p,b:p}};
}
export function refreshHover(){
  if(lineTool() && !zoning()) hoverWiring(mode==='3d'?wiring.sp:mouse.in?{x:mouse.sx,y:mouse.sy}:null);
  if(mode==='3d'){ set.snapInfo(null); if(T3&&!lineTool()) T3.hover(); return; }
  if(tool==='box'||zoning()){ set.snapInfo(cornerAt(mouse.w)); if(boxDraft && boxDraft.click) boxDraft.b=snapInfo.p; return; }
  if(tool==='wall') set.snapInfo(snap(mouse.w,wallStart));
  else if(tool==='dim') set.snapInfo((dimDraft&&dimDraft.b)?null:dimPoint(mouse.w));
  else set.snapInfo(null);
}
// The text or measurement at sp in this view.
export function hitNotes(sp){
  for(let i=S.labels.length-1;i>=0;i--){
    const l=S.labels[i], p=toS(l), sz=l.size||14; if(!here(l)) continue;
    ctx.font=lfont(sz); const tw=ctx.measureText(l.text).width;
    if(Math.abs(sp.x-p.x)<=tw/2+6 && Math.abs(sp.y-p.y)<=sz*0.8+2) return {type:'label',l};
  }
  for(const d of S.dims){
    const g=here(d)&&customDimGeom(d,view); if(!g) continue;
    if(proj(sp,g.A,g.B).d<7) return {type:'dim',d};
  }
  return null;
}
// The boxes at a spot on the drawing, in the order clicks take them: in the plan those above 4' first, in a side view the nearest.
export const boxesAt=sp=>mode!=='plan'?boxesInSide(toW(sp)):[...S.boxes.filter(b=>b.z0<CUT),...S.boxes.filter(b=>b.z0>=CUT)].reverse().filter(bx=>{
  const a=toS({x:bx.x,y:bx.y}), b=toS({x:bx.x+bx.w,y:bx.y+bx.d}); return sp.x>=a.x-3&&sp.x<=b.x+3&&sp.y>=a.y-3&&sp.y<=b.y+3;
});
// The box that was picked at a spot: there it comes before everything else, also a wire or text that runs over it.
export const pickedAt=sp=>pile.pick&&boxesAt(sp).find(b=>b.id===pile.pick)||null;
// A box was clicked: the panel offers the others at that spot.
export function pileAt(sp){ const ids=boxesAt(sp).map(b=>b.id); pile.ids=sel&&sel.type==='box'&&ids.includes(sel.id)?ids:[]; }
export function pickBox(id,ids=pile.ids){ setSel([{type:'box',id}]); pile.ids=ids; pile.pick=id; renderPanel(); draw(); }
// Tab with Select: the next of the boxes at the pointer. False when there is none.
export function nextBox(){
  if(tool!=='select'||mode==='3d'||drag||!mouse.in) return false;
  const ids=boxesAt({x:mouse.sx,y:mouse.sy}).map(b=>b.id), now=sel&&sel.type==='box'?ids.indexOf(sel.id):-1; if(!ids.length) return false;
  if(ids.length>1||now<0) pickBox(ids[(now+1)%ids.length],ids); return true;
}
// The handle at sp on a corner of the selected box or area in the plan (of an area also in Bottom). r: how far from its middle, in pixels.
export function hitCorner(sp,r=9){
  const bx=sel && (sel.type==='zone'||sel.type==='box'&&mode==='plan') && byId(arrOf(sel.type),sel.id); if(!bx) return null;
  const cs=[{x:bx.x,y:bx.y},{x:bx.x+bx.w,y:bx.y},{x:bx.x+bx.w,y:bx.y+bx.d},{x:bx.x,y:bx.y+bx.d}], k=cs.findIndex(p=>dist(toS(turn(p)),sp)<r);
  return k<0?null:{type:'bhandle',b:bx,fixed:cs[(k+2)%4]};
}
export function hitTest(sp){
  const corner=hitCorner(sp); if(corner) return corner;
  if(sel && sel.type==='wall'){
    const w=byId(S.walls,sel.id);
    if(w) for(const P of [w.a,w.b]) if(dist(toS(P),sp)<9) return {type:'handle',p:P};
  }
  const own=pickedAt(sp); if(own) return {type:'box',b:own};
  const note=hitNotes(sp); if(note) return note;
  const wired=hitWiring(sp); if(wired) return {type:'wiring',...wired};
  for(const o of S.openings){
    const sg=openingSegScreen(o,view); if(!sg) continue;
    if(proj(sp,sg.A,sg.B).d<=Math.max(6,sg.tp/2+2)) return {type:'open',o};
  }
  let best=null,bd=Infinity;
  for(const w of S.walls){
    const [a,b]=wallBodySeg(w,view,null), r=proj(sp,a,b), tol=Math.max(7,w.t*view.scale/2+3);
    if(r.d<=tol && r.d<bd){bd=r.d;best=w;}
  }
  if(best) return {type:'wall',w:best};
  const zone=hitZone(sp); if(zone) return {type:'wiring',...zone};
  const bxs=boxesAt(sp); if(bxs.length) return {type:'box',b:bxs[0]};
  if(S.settings.showDims) for(const w of S.walls){
    if(w.hide || w.invis) continue;
    const g=wallDimGeom(w,view); if(!g) continue;
    const off=g.half+16, A={x:g.a.x+g.n.x*off,y:g.a.y+g.n.y*off}, B={x:g.b.x+g.n.x*off,y:g.b.y+g.n.y*off};
    if(proj(sp,A,B).d<8) return {type:'wall',w,dim:true};
  }
  return null;
}
// The thing at a spot of a flat view, the one that a click with Select takes, as { type, id }. Null where there is nothing.
export function itemAt(sp){
  const thing=h=>({type:h.type,id:(h.l||h.d||h.o||h.b||h.box||h.w).id});
  if(mode==='plan'){ const h=hitTest(sp); return !h?null:h.item||(/handle/.test(h.type)?sel:thing(h)); }
  if(mode==='bottom'&&hitCorner(sp)) return sel;
  const free=!pickedAt(sp), n=free&&hitNotes(sp), q=free&&!n&&(hitWiring(sp)||hitZone(sp)), h=!n&&!q&&elevHit(sp);
  return q?q.item:n||h?thing(n||h):null;
}
export function clickAt(sp){
  const wp=toW(sp);
  if(tool==='wall'){
    const si=snap(wp,wallStart);
    if(!wallStart){ set.wallStart({...si.p}); }
    else if(dist(si.p,wallStart)<1e-3){ endChain(); }
    else {
      addWall(wallStart,si.p);
      if(si.kind==='end'||si.kind==='wall') endChain(); else set.wallStart({...si.p});
    }
    set.snapInfo(snap(wp,wallStart)); renderPanel(); draw(); return;
  }
  if(tool==='dim'){
    if(!dimDraft){ set.dimDraft({a:dimPoint(wp).p}); }
    else if(!dimDraft.b){ const p=dimPoint(wp).p; if(dist(p,dimDraft.a)<1e-3){ if(wayAxis()!==null) toast(noWay()); return; } dimDraft.b=p; }
    else { snapshot(); S.dims.push({id:uid(),a:dimDraft.a,b:dimDraft.b,off:dimOff(dimDraft.a,dimDraft.b,wp),...viewTag()}); set.dimDraft(null); save(); }
    refreshHover(); draw(); return;
  }
  if(tool==='label'){ openLabelBox(sp,wp,null); return; }
  if(tool==='door'||tool==='window') placeOpeningPlan(sp,tool);
  if(lineTool()) clickWiring(sp);
}
export const DEF_OPEN={door:{width:32,sill:0,head:80},window:{width:36,sill:36,head:80}};
export function newOpening(w,kind,center){
  const L=dist(w.a,w.b), d=DEF_OPEN[kind], width=Math.min(d.width,L);
  const pos=clamp(snapPos(w,center-width/2,width),0,Math.max(0,L-width));
  const head=Math.min(d.head,wh(w)), sill=Math.min(d.sill,Math.max(0,head-1));
  snapshot();
  const o={id:uid(),wallId:w.id,kind,pos,width,sill,head};
  S.openings.push(o); setSel([{type:'open',id:o.id}]); after();
}
export function placeOpeningPlan(sp,kind){
  computeWallOff();
  let best=null,bd=Infinity;
  for(const w of S.walls){ const [a,b]=wallBodySeg(w,view,null), r=proj(sp,a,b), tol=Math.max(10,w.t*view.scale/2+4); if(r.d<tol&&r.d<bd){bd=r.d;best={w,t:clamp(r.t,0,1)};} }
  if(!best){ toast(`Click on a wall to add a ${kind}`); return; }
  newOpening(best.w,kind,best.t*dist(best.w.a,best.w.b));
}
export function finishBox(){
  const a=boxDraft.a, b=boxDraft.b; set.boxDraft(null);
  const w=Math.abs(b.x-a.x), d=Math.abs(b.y-a.y);
  if(w<0.25||d<0.25){ toast(lineTool()?'Drag a rectangle over the floor':'Drag a rectangle to make a box'); draw(); return; }
  if(lineTool()){ addZone(turn(a),turn(b)); return; }
  if(mode!=='plan'){ finishSideBox(a,b); return; }
  snapshot();
  const bx={id:uid(),x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w,d,z0:0,z1:36};
  S.boxes.push(bx); setSel([{type:'box',id:bx.id}]); after();
}
