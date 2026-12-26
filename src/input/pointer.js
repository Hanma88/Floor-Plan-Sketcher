// Mouse, pen and touch input on the plan canvas: clicks, drags, long-press multi-select, marquee, pinch zoom, wheel.
import { boxDraft, byId, dimDraft, drag, hist, lineTool, LP_MS, lpTimer, mode, mouse, multi, pendingTap, picking, pinch, placing, pointers, redoStack, S, set, snapInfo, space, tool, view, wallStart, wiring } from '../state.js';
import { $, canvas } from '../dom.js';
import { clamp, dist, proj } from '../geom.js';
import { after, restore, save, snapshot } from '../history.js';
import { isSel, itemsInRect, selList, setSel, toggleSel } from '../selection.js';
import { G, toS, toW, zoomAt } from '../viewport.js';
import { snap, softMove } from '../snap.js';
import { pullPlan } from '../sideSnap.js';
import { pickFloor } from '../step/floor.js';
import { pickAxle } from '../load/axles.js';
import { groupAt, splitWalls } from '../model/walls.js';
import { dimOff } from '../model/topology.js';
import { paintAt, paintCell } from '../model/fills.js';
import { snapPos } from '../model/openings.js';
import { draw } from '../render/draw.js';
import { elevHit } from '../render/elevation.js';
import { clickAt, cornerAt, endChain, finishBox, hitCorner, hitNotes, hitTest, itemAt, pickedAt, pileAt, refreshHover } from './tools.js';
import { elevDown, elevDragMove } from './elevInput.js';
import { hideBox, openLabelBox } from './floating.js';
import { endNudge, planMembers, shiftPlan } from './move.js';
import { cancelPlace, pickPlace } from './place.js';
import { closeGap, gapAt, openGap, overGap } from './gaps.js';
import { dragWiring, hitWiring, hitZone, pressWiring, WIRING_DRAGS } from '../elec/edit.js';
import { clickWiring, endWire, hoverWiring, zoning } from '../elec/tool.js';
import { turn } from '../sides.js';
import { buzz } from '../ui/feedback.js';
import { menuFor } from '../ui/itemMenu.js';
import { renderPanel } from '../ui/panel.js';

export function setMouse(e){ mouse.sx=e.offsetX; mouse.sy=e.offsetY; mouse.w=toW({x:e.offsetX,y:e.offsetY}); mouse.in=true; }
export function startMove(item,startWp){
  if(!isSel(item.type,item.id)) setSel([item]);
  const list=selList(), pre=JSON.stringify(S);
  if(list.length===1 && list[0].type==='dim'){ set.drag({type:'dimoff',pre,d:byId(S.dims,list[0].id)}); renderPanel(); return; }
  if(list.length===1 && list[0].type==='open'){
    const o=byId(S.openings,list[0].id), w=o&&byId(S.walls,o.wallId); if(!w){set.drag(null);return;}
    const L=dist(w.a,w.b), r=proj(startWp,w.a,w.b);
    set.drag({type:'oSlide',pre,o,w,grab:r.t*L-o.pos}); renderPanel(); return;
  }
  const m=planMembers(list); if(list.every(i=>i.type==='box')) m.boxes=m.members;   // boxes on their own catch on things
  set.drag({type:'move',pre,start:startWp,...m});
  renderPanel();
}
// The Select tool pressed empty space, or an item. What happens next depends on whether the pointer moves, stays or lets go.
// Empty space: dragging right away draws a box around things to select; press and hold first, and dragging moves the view.
export function pressEmpty(e,sp,wp){
  if(e.shiftKey){ set.drag({type:'marquee',a:wp,b:wp,add:true}); draw(); return; }
  set.drag({type:'pendEmpty',sx:sp.x,sy:sp.y,ox:view.ox,oy:view.oy,wp});
  set.lpTimer(setTimeout(()=>{ if(drag&&drag.type==='pendEmpty'){ set.drag({type:'pan',sx:mouse.sx,sy:mouse.sy,ox:drag.ox,oy:drag.oy}); buzz(); canvas.style.cursor='grabbing'; } },LP_MS));
}
// opts: noDrag (it can only be selected), go (starts the drag, instead of startMove).
export function pressItem(e,item,sp,wp,opts){
  set.drag({type:'pendItem',item,sx:sp.x,sy:sp.y,wp,additive:e.shiftKey||e.ctrlKey||e.metaKey,...opts});
  set.lpTimer(setTimeout(()=>{ if(drag&&drag.type==='pendItem'){ toggleSel(drag.item); set.drag({type:'done'}); buzz(); renderPanel(); draw(); } },LP_MS));
}
// Dragging a corner of a box or area: the opposite one stays. h: from hitCorner, in the plan.
export function pressCorner({b,fixed:f}){ set.drag({type:'bcorner',pre:JSON.stringify(S),b,fixed:{...f},align:[turn({x:f.x===b.x?b.x+b.w:b.x,y:f.y===b.y?b.y+b.d:b.y})]}); }
// A press with Select.
function press(e,sp,wp){
  if(mode!=='plan'){ elevDown(e,sp,wp); return; }
  clearTimeout(lpTimer);
  const h=hitTest(sp);
  if(!h){ pressEmpty(e,sp,wp); return; }
  if(h.type==='wiring'){ pressWiring(e,h,sp,wp); return; }
  if(h.type==='bhandle'){ pressCorner(h); return; }
  if(h.type==='handle'){
    const group=groupAt(h.p);
    const exWalls=group.filter(m=>m.w).map(m=>m.w);
    set.drag({type:'pt',pre:JSON.stringify(S),group,exWalls,align:[{...h.p},...group.filter(m=>m.w).map(m=>({...(m.obj===m.w.a?m.w.b:m.w.a)}))]});
    return;
  }
  const item=h.type==='wall'?{type:'wall',id:h.w.id}:h.type==='label'?{type:'label',id:h.l.id}:h.type==='open'?{type:'open',id:h.o.id}:h.type==='box'?{type:'box',id:h.b.id}:{type:'dim',id:h.d.id};
  pressItem(e,item,sp,wp,{noDrag:!!h.dim});
}
let menuAt=null, ended=-Infinity;   // where the right button went down, and when it last ended something
export function endPointer(e){
  pointers.delete(e.pointerId);
  if(e.button===2){ const sp=menuAt; menuAt=null; if(sp&&dist(sp,{x:e.offsetX,y:e.offsetY})<=6) menuFor(itemAt(sp),e.clientX,e.clientY,sp); }
  if(pinch){ if(pointers.size<2) set.pinch(null); set.pendingTap(null); return; }
  if(pendingTap){ const sp={x:e.offsetX,y:e.offsetY}; set.pendingTap(null); clickAt(sp); }
  clearTimeout(lpTimer);
  if(drag){
    if(drag.type==='boxdraw'){
      if(boxDraft && dist({x:boxDraft.sx,y:boxDraft.sy},{x:e.offsetX,y:e.offsetY})>6) finishBox();
      else if(boxDraft) boxDraft.click=true;
      draw();
    }
    else if(drag.type==='pendGap') openGap(drag.gap,{x:drag.sx,y:drag.sy});
    else if(drag.type==='pendEmpty'){ setSel([]); renderPanel(); draw(); }
    else if(drag.type==='pendItem'){ if(drag.additive) toggleSel(drag.item); else setSel([drag.item]); if(drag.item.type==='box') pileAt({x:drag.sx,y:drag.sy}); renderPanel(); draw(); }
    else if(drag.type==='marquee'){ const found=itemsInRect(drag.a,drag.b); setSel(drag.add?[...selList(),...found]:found); set.drag(null); renderPanel(); draw(); }
    else if(drag.moved && drag.type!=='pan'){
      if(drag.type==='pt'||drag.type==='move') splitWalls();
      after();
    }
    set.drag(null);
    canvas.style.cursor=tool==='pan'||space?'grab':tool==='select'?'default':tool==='label'?'text':'crosshair';
  }
}
export function initPointer(){
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('pointerdown',e=>{
    canvas.setPointerCapture(e.pointerId); endNudge();
    pointers.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
    hideBox($('#labelBox'),true); closeGap();
    if(pointers.size===2){
      const [p1,p2]=[...pointers.values()], mid={x:(p1.x+p2.x)/2,y:(p1.y+p2.y)/2};
      clearTimeout(lpTimer);
      if(drag && drag.moved && drag.pre){ restore(drag.pre); hist.pop(); }
      set.drag(null); set.pendingTap(null);
      set.pinch({d:dist(p1,p2)||1,scale:view.scale,wmid:toW(mid)});
      return;
    }
    setMouse(e);
    const sp={x:e.offsetX,y:e.offsetY}, wp=mouse.w;
    if(e.button===1 || space || tool==='pan'){ set.drag({type:'pan',sx:sp.x,sy:sp.y,ox:view.ox,oy:view.oy}); canvas.style.cursor='grabbing'; return; }
    if(e.button===2 && picking){ set.picking(null); draw(); return; }
    if(e.button===2 && placing){ cancelPlace(); return; }
    // The right button ends the wall, measurement, box or line that is being drawn. When there is none, a click with it opens the menu of
    // what is at the pointer (once the button goes up). One more click right after ending something doesn't: that was meant for the line.
    if(e.button===2){
      const busy=wallStart||dimDraft||boxDraft||wiring.draft, now=performance.now(); menuAt=busy||now-ended<500?null:sp; if(busy) ended=now;
      if(tool==='wall') endChain(); else if(tool==='dim') set.dimDraft(null); else if(boxDraft) set.boxDraft(null); else if(lineTool()) endWire(); refreshHover(); draw(); return;
    }
    if(e.button!==0) return;
    if(picking){ (picking==='floor'?pickFloor:pickAxle)(wp); return; }
    if(placing){ pickPlace(wp,sp); return; }
    if(tool==='select'){
      // A click on the number of a distance: another one can be typed. Until it is clear that this is no drag, nothing else happens.
      const gap=e.shiftKey||e.ctrlKey||e.metaKey||hitCorner(sp,6)?null:gapAt(sp,e.pointerType==='mouse'?3:8);
      if(gap) set.drag({type:'pendGap',gap,sx:sp.x,sy:sp.y,go:()=>press(e,sp,wp)}); else press(e,sp,wp); return;
    }
    if(mode!=='plan' && (tool==='door'||tool==='window')){ elevDown(e,sp,wp); return; }
    if(tool==='box'||zoning()){
      const p=cornerAt(wp).p;
      if(boxDraft && boxDraft.click){ boxDraft.b=p; finishBox(); return; }
      set.boxDraft({a:p,b:p,sx:sp.x,sy:sp.y}); set.drag({type:'boxdraw'}); draw(); return;
    }
    if(tool==='fill'){
      const pre=JSON.stringify(S), r=paintAt(wp);
      set.drag({type:'paint',pre,cellMode:r.cell});
      if(r.changed){ drag.moved=true; hist.push(pre); redoStack.length=0; save(); }
      draw(); return;
    }
    if(lineTool() && e.pointerType!=='touch'){ clickWiring(sp,e.ctrlKey||e.metaKey); return; }
    if(tool==='wall'||tool==='dim'||tool==='label'||tool==='door'||tool==='window'||lineTool()){
      if(e.pointerType==='touch'){ set.pendingTap({x:sp.x,y:sp.y}); refreshHover(); draw(); }
      else clickAt(sp);
    }
  });
  canvas.addEventListener('pointermove',e=>{
    if(pointers.has(e.pointerId)) pointers.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
    if(pinch && pointers.size>=2){
      const [p1,p2]=[...pointers.values()], mid={x:(p1.x+p2.x)/2,y:(p1.y+p2.y)/2};
      view.scale=clamp(pinch.scale*dist(p1,p2)/pinch.d,0.05,80);
      view.ox=mid.x-pinch.wmid.x*view.scale; view.oy=mid.y-pinch.wmid.y*view.scale;
      draw(); return;
    }
    setMouse(e);
    const sp={x:e.offsetX,y:e.offsetY}, wp=mouse.w;
    if(drag){
      if(drag.type==='done') return;
      if(drag.type==='pendGap'){ if(dist({x:drag.sx,y:drag.sy},sp)<=6) return; const {go}=drag; set.drag(null); overGap(null); go(); if(!drag) return; }   // a drag after all
      if(drag.type==='pendEmpty'){
        if(dist({x:drag.sx,y:drag.sy},sp)<=6) return;
        clearTimeout(lpTimer); set.drag({type:'marquee',a:drag.wp,b:wp,add:false}); canvas.style.cursor='crosshair';
      }
      if(drag.type==='boxdraw'){ if(boxDraft){ set.snapInfo(cornerAt(wp)); boxDraft.b=snapInfo.p; } draw(); return; }
      if(drag.type==='paint'){
        if(drag.cellMode && paintCell(wp)){ if(!drag.moved){drag.moved=true; hist.push(drag.pre); redoStack.length=0;} draw(); }
        return;
      }
      if(drag.type==='pendItem'){
        if(drag.noDrag || dist({x:drag.sx,y:drag.sy},sp)<=6) return;
        clearTimeout(lpTimer); if(drag.go) drag.go(); else startMove(drag.item,drag.wp);
      }
      if(drag.type==='marquee'){ drag.b=wp; draw(); return; }
      if(drag.type==='pan'){ view.ox=drag.ox+sp.x-drag.sx; view.oy=drag.oy+sp.y-drag.sy; draw(); return; }
      if(!drag.moved){ drag.moved=true; hist.push(drag.pre); redoStack.length=0; }
      if(drag.type==='pt'){
        const si=snap(wp,null,{exclude:drag.group.map(m=>m.obj),exWalls:drag.exWalls,align:drag.align});
        for(const m of drag.group){m.obj.x=si.p.x; m.obj.y=si.p.y;}
      } else if(drag.type==='move'){
        let dx=wp.x-drag.start.x, dy=wp.y-drag.start.y;
        if(drag.cells && S.settings.snap){const g=G(); dx=Math.round(dx/g)*g; dy=Math.round(dy/g)*g;}
        else if(drag.boxes){ const p=pullPlan(drag.boxes,dx,dy,drag.refs); dx=p.dx; dy=p.dy; drag.lines=p.lines; }
        else if(drag.refs.x.length){ dx=softMove(dx,drag.refs.x); dy=softMove(dy,drag.refs.y); }
        shiftPlan(drag,dx,dy);
      } else if(drag.type==='dimoff'){
        drag.d.off=dimOff(drag.d.a,drag.d.b,wp);
      } else if(drag.type==='oSlide'){
        const w=drag.w, o=drag.o, L=dist(w.a,w.b), r=proj(wp,w.a,w.b);
        o.pos=clamp(snapPos(w,r.t*L-drag.grab,o.width),0,Math.max(0,L-o.width));
      } else if(drag.type==='bcorner'){
        const p=turn(snap(wp,null,{align:drag.align}).p), f=drag.fixed, b=drag.b;
        b.x=Math.min(f.x,p.x); b.y=Math.min(f.y,p.y); b.w=Math.max(0.25,Math.abs(p.x-f.x)); b.d=Math.max(0.25,Math.abs(p.y-f.y));
      } else if(['height','oEdge','wbottom','bEdge','sMove'].includes(drag.type)){
        elevDragMove(wp);
      } else if(WIRING_DRAGS.includes(drag.type)) dragWiring(sp,e.ctrlKey||e.metaKey);
      renderPanel(); draw(); return;
    }
    if(pendingTap && dist(pendingTap,sp)>12 && tool!=='wall' && tool!=='dim') set.pendingTap(null);
    if(lineTool()) wiring.free=e.ctrlKey||e.metaKey;
    refreshHover();
    if(tool==='select' && !space){
      const gap=picking||placing||hitCorner(sp,6)?null:gapAt(sp); overGap(gap);
      if(picking||placing) canvas.style.cursor='crosshair';
      else if(gap) canvas.style.cursor='pointer';
      else if(mode==='plan') canvas.style.cursor=hitTest(sp)?'move':'default';
      else if(mode==='bottom'&&hitCorner(sp)||!pickedAt(sp)&&(hitNotes(sp)||hitWiring(sp)||hitZone(sp))) canvas.style.cursor='move';
      else { const h=elevHit(sp), one=h&&h.box||h&&h.o; canvas.style.cursor=!h?'default':one&&multi.some(i=>i.id===one.id)?'move':(h.zone==='top'||h.zone==='head'||h.zone==='sill'||h.zone==='bottom')?'ns-resize':(h.zone==='left'||h.zone==='right')?'ew-resize':h.type==='open'?'move':'pointer'; }
    }
    draw();
  });
  canvas.addEventListener('pointerup',endPointer);
  canvas.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId); clearTimeout(lpTimer); set.pinch(null); set.pendingTap(null); set.drag(null); draw();});
  canvas.addEventListener('pointerleave',()=>{ if(!drag){ mouse.in=false; overGap(null); if(lineTool()) hoverWiring(null); draw(); } });
  canvas.addEventListener('dblclick',e=>{
    if(tool!=='select') return;
    const sp={x:e.offsetX,y:e.offsetY}, h=gapAt(sp)?null:mode==='plan'?hitTest(sp):hitNotes(sp);
    if(h && h.type==='label') openLabelBox(toS(h.l),h.l,h.l);
    else if(h && h.type==='wall' && h.dim){ snapshot(); h.w.flip=!h.w.flip; setSel([{type:'wall',id:h.w.id}]); after(); }
    else if(h && h.type==='dim'){ snapshot(); h.d.off=-h.d.off; after(); }
  });
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const f=Math.exp(-e.deltaY*(e.deltaMode?0.05:0.0015));
    zoomAt({x:e.offsetX,y:e.offsetY},f);
  },{passive:false});
}
