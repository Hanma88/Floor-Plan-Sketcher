// Pointer input in the 3D view: the left button. With Select it selects things of the plan and parts of the imported model, moves boxes
// along the floor or up and down, pulls their sides, and draws a rectangle around things. Turning, panning and zooming are in view3d.js,
// which asks here first.
import { byId, dimDraft, drag, hist, lineTool, LP_MS, lpTimer, multi, picks, redoStack, S, set, shift, tool, view, wiring } from '../state.js';
import { after, restore } from '../history.js';
import { isSel, selBoxes, selList, setSel, toggleSel } from '../selection.js';
import { pullBoxes, pullSide } from '../sideSnap.js';
import { solid } from '../step/fit.js';
import { dropParts, hoverPart, isPicked, partsAt, pickPart, pickParts } from '../step/parts.js';
import { looks } from '../step/store.js';
import { computeWallOff, wallBodyWorld } from '../model/topology.js';
import { wh } from '../model/walls.js';
import { draw } from '../render/draw.js';
import { handleAt } from '../render/over3d.js';
import { close3D, ghost3D, hidden3D, over3D, pick3D, project3D, ray3D, scale3D, updateBoxes3D, updateWires3D, visible3D } from '../render/view3d.js';
import { flying, gliding, noDive } from './fly3d.js';
import { closeGap, gapAt, openGap, overGap } from './gaps.js';
import { endNudge, lowOf } from './move.js';
import { buzz } from '../ui/feedback.js';
import { menuFor } from '../ui/itemMenu.js';
import { renderPanel } from '../ui/panel.js';
import { updateHint } from '../ui/hint.js';
import { dragWiring, hitWiring, startDrag, WIRING_DRAGS } from '../elec/edit.js';
import { devicesShown, linesShown, riders, typeOf, wirePts } from '../elec/model.js';
import { clickWiring, endWire, hoverWiring } from '../elec/tool.js';
import { clickMeasure, dropMeasure, hoverMeasure, lightUp, measureAt, measures3D } from './measure3d.js';
import { refreshHover } from './tools.js';

const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
// drag.off: from the pointer to the point it holds, on screen, so that point follows the pointer exactly.
const held=sp=>({x:sp.x+drag.off.x,y:sp.y+drag.off.y}), offset=(p,sp)=>{ const q=project3D(p); return {x:q.x-sp.x,y:q.y-sp.y}; };
// Where the pointer is along axis a through point p (how far from p), and on the level plane through p (null above the horizon).
export function along3D(p,a,sp){ const {o,d}=ray3D(sp), w=[0,1,2].map(k=>p[k]-o[k]), b=d[a], n=1-b*b; return n<1e-4?0:(b*dot(d,w)-w[a])/n; }
function level(p,sp){ const {o,d}=ray3D(sp), t=(p[2]-o[2])/d[2]; return Number.isFinite(t)&&t>0?[o[0]+d[0]*t,o[1]+d[1]*t]:null; }
const refresh=()=>{ renderPanel(); draw(); };
// With a finger, things that a tap selects but a drag doesn't move, so that you can look around: what isn't selected while you are
// inside or right under it, and what is behind the model where that is solid.
const stays=(sp,{item,p,line})=>(close3D()&&!isSel(item.type,item.id))||(!line&&hidden3D(sp,p));

// ---- what is at a spot of the picture ----
// For Select, in the order clicks take it: { item, p } for something of the plan (line: how a wire, pipe or device was hit), and { it, t }
// for a part of the model. What is solid hides what is behind it, and transparent parts come last. Where all of the model is see-through,
// the plan comes first. Measurements and wiring show through everything, so they can be clicked through everything.
function under3D(sp){
  const m=measureAt(sp), w=m?null:hitWiring(sp), q=pick3D(sp), L=partsAt(sp), {o,d}=ray3D(sp), t=q?q.p.reduce((s,v,k)=>s+(v-o[k])*d[k],0)-0.1:0;
  const front=q&&!ghost3D()?L.filter(h=>!h.clear&&h.t<t).length:q?0:L.length;
  return [...(m?[m]:w?[{item:w.item,p:w.p,line:w}]:[]),...L.slice(0,front),...(q?[q]:[]),...L.slice(front)];
}
// What a drag from there moves: the box or the wiring on top, or one that is selected already and behind a part of the model, because
// its outline shows through that. Null: nothing there moves.
const movable=L=>{ const h=L[0]&&L[0].item?L[0]:L.find(q=>q.item&&isSel(q.item.type,q.item.id)); return h&&(h.item.type==='box'||h.line)?h:null; };
const idOf=h=>h.it?h.it.geo+'/'+h.it.i:h.item.type+'/'+h.item.id;
// A click with Select. add: Ctrl, Shift, or press and hold, which adds what is on top or lets go of it. Where that was a part of the model,
// clicking the same spot again takes the next thing behind it, and so on, but not in a double-click.
function take({sx:x,sy:y,extra:add,list:L}){   // as it was when the button went down
  const l=picks.last, now=performance.now(), ids=L.map(idOf).sort().join(); let k=0;
  if(l&&!add&&l.ids===ids&&Math.hypot(x-l.x,y-l.y)<=4){ if(now-l.at<350) return; k=(L.findIndex(h=>idOf(h)===l.id)+1)%L.length; }
  const h=L[k]; if(h&&h.it) pickPart(h.it,add); else if(h&&add) toggleSel(h.item); else if(!add){ dropParts(); setSel(h?[h.item]:[]); }
  picks.last=h&&!add&&(h.it||k)?{x,y,at:now,ids,id:idOf(h)}:null; refresh();
}
// Everything completely inside a rectangle on the picture that can be seen: things of the plan, and parts of the model when there are none.
function takeRect({x0,y0,x,y,add}){
  const r={x0:Math.min(x0,x),y0:Math.min(y0,y),x1:Math.max(x0,x),y1:Math.max(y0,y)}, inR=p=>{ const q=project3D(p); return !!q&&q.x>=r.x0&&q.x<=r.x1&&q.y>=r.y0&&q.y<=r.y1; };
  const corners=B=>[0,1,2,3,4,5,6,7].map(i=>[B[i&1?3:0],B[i&2?4:1],B[i&4?5:2]]), all=L=>L.every(inR), at=p=>inR([p.x,p.y,p.z]); let seen=visible3D(r,!ghost3D());
  const ids=new Set([...seen].map(q=>q.type+q.id)), shows=(t,id)=>ids.has(t+id), items=[]; computeWallOff();
  const slab=(w,s0,s1,z0,z1)=>{ const B=wallBodyWorld(w); return [s0,s1].flatMap(s=>[-B.t/2,B.t/2].flatMap(n=>[z0,z1].map(z=>[B.p0.x+B.u.x*s+B.n.x*n,B.p0.y+B.u.y*s+B.n.y*n,z]))); };
  if(!(add&&picks.units.length)){
    for(const b of S.boxes) if(all(corners(solid(b)))&&shows('box',b.id)) items.push({type:'box',id:b.id});
    for(const w of S.walls) if(!w.invis&&all(slab(w,0,wallBodyWorld(w).L,w.z0||0,wh(w)))&&shows('wall',w.id)) items.push({type:'wall',id:w.id});
    for(const o of S.openings){ const w=byId(S.walls,o.wallId); if(w&&!w.invis&&all(slab(w,o.pos,o.pos+o.width,o.sill,o.head))&&shows('wall',w.id)) items.push({type:'open',id:o.id}); }
    for(const m of measures3D()) if(at(m.a)&&at(m.b)) items.push({type:'dim',id:m.id});
    for(const v of devicesShown()) if(at(v)) items.push({type:'dev',id:v.id});
    for(const w of linesShown()) if(wirePts(w).every(at)) items.push({type:typeOf(w),id:w.id});
  }
  if(items.length||(add&&selList().length)){ setSel(add?[...selList(),...items]:items); return; }
  if(ghost3D()) seen=visible3D(r,true);
  // A part is inside when the block around it is, or else when all its points are.
  const within=it=>all(corners(it.bb))||(inR([0,1,2].map(k=>(it.bb[k]+it.bb[k+3])/2))&&(()=>{ const P=it.pos; for(let i=0;i<P.length;i+=3) if(!inR([P[i],P[i+1],P[i+2]])) return false; return true; })());
  const parts=looks().solid.filter(it=>seen.has(it)&&within(it)); if(!add) setSel([]); if(!add||parts.length) pickParts(parts,add);
}

const free=e=>e.ctrlKey||e.metaKey||e.altKey;   // drawing a line: ignore items (Ctrl in the flat views; here that also goes down). Measuring: don't catch on anything
const clicks=()=>lineTool()?clickWiring:tool==='dim'?clickMeasure:null;   // the tools that take clicks here
// The grid and the catching measure "near" in screen pixels: use the scale where the box is.
const useScale=p=>set.view({...view,scale:Math.max(0.05,scale3D(p))});

// Was Alt held for a press of the mouse button since this was last asked? Then letting go of it isn't meant for the menu bar.
let alt=false;
export const altUsed=()=>{ const was=alt; alt=false; return was; };
// What of the selected box is at a spot: a handle, or the number of one of its distances as { gap }. A dot can be caught a little beside it,
// but not where there is a number.
function gripAt(sp,finger){
  const h=handleAt(sp,finger?20:12), on=h&&Math.hypot(h.at.x-sp.x,h.at.y-sp.y)<=(h.kind==='lift'?12:8), gap=on?null:gapAt(sp,finger?8:3); return gap?{gap}:h;
}
// A press with the left button, or a first finger. A finger that drags turns the view, unless it is on something that it moves; with Alt
// the mouse does that too, wherever it starts.
export function press3D(e){
  endNudge(); closeGap(); clearTimeout(lpTimer); set.drag(null); if(e.altKey) alt=true;
  const sp={x:e.offsetX,y:e.offsetY}, pre=JSON.stringify(S), extra=e.shiftKey||e.ctrlKey||e.metaKey, finger=e.pointerType!=='mouse', click=clicks();
  if(click&&!finger&&!e.altKey){ noDive(); click(sp,free(e)); return; }   // the other tools act right away, as in the flat views
  if(click){ set.drag({type:'3dPress',sx:sp.x,sy:sp.y,click,free:free(e)}); return; }   // this may also turn the view
  if(e.altKey) return;
  const h=extra||flying()?null:gripAt(sp,finger), gap=h&&h.gap;
  if(h&&!gap){
    const boxes=selBoxes().map(o=>({o,x:o.x,y:o.y,z0:o.z0,z1:o.z1})), ride=riders(selList()); useScale(h.p);
    set.drag(h.kind==='lift'?{type:'3dLift',pre,boxes,ride,p:h.p,off:offset(h.p,sp)}:{type:'3dSide',pre,box:boxes[0].o,i:h.i,p:h.p,off:offset(h.p,sp),low:lowOf(boxes[0].o)});
    return;
  }
  const L=under3D(sp), own=movable(L);
  set.drag({type:'3dPress',pre,sx:sp.x,sy:sp.y,list:L,own:own&&!(finger&&stays(sp,own))?own:null,extra,finger,gap});
  if(L.length&&!gap) set.lpTimer(setTimeout(()=>{ if(drag&&drag.type==='3dPress'&&!drag.far){ const d=drag; set.drag({type:'3dDone'}); buzz(); take({...d,extra:true}); } },LP_MS));
}
// Returns true when the left button has something to do with this movement, and false when it may move the view.
export function drag3D(e){
  if(!drag) return false;
  const sp={x:e.offsetX,y:e.offsetY};
  if(drag.type==='3dDone') return true;
  if(drag.type==='3dRect'){ drag.x=sp.x; drag.y=sp.y; over3D(); return true; }
  if(drag.type==='3dPress'){
    const d=drag, {own}=d; if(!d.far){ if(Math.hypot(sp.x-d.sx,sp.y-d.sy)<=6) return !d.finger||d.list.length>0||!!d.gap; d.far=true; clearTimeout(lpTimer); onGap(null); }
    if(d.click||(d.finger&&(!own||d.extra||flying()))) return false;   // a finger turns the view, and so does the mouse with Alt
    hoverPart(null);
    if(flying()){ set.drag({type:'3dDone'}); return true; }   // on the way somewhere nothing is moved
    if(!own||d.extra){ set.drag({type:'3dRect',x0:d.sx,y0:d.sy,x:sp.x,y:sp.y,add:d.extra}); over3D(); return true; }
    if(own.line && !(multi.length>1 && isSel(own.item.type,own.item.id))){ if(own.line.end===undefined) setSel([own.item]); set.drag(startDrag(own.line,d.pre,sp,{x:d.sx,y:d.sy})); }
    else grab({...own,pre:d.pre,sx:d.sx,sy:d.sy});
  }
  const own=WIRING_DRAGS.includes(drag.type); if(!own && !drag.type.startsWith('3d')) return false;
  if(!drag.moved){ drag.moved=true; hist.push(drag.pre); redoStack.length=0; }
  if(own) dragWiring(sp,free(e)); else if(drag.type==='3dMove') slide(sp); else if(drag.type==='3dLift') lift(sp); else pullOut(sp);
  if(!own) updateBoxes3D(drag.box?[drag.box]:drag.boxes.map(b=>b.o)); updateWires3D(); renderPanel(); draw();
  return true;
}
// Start moving the pressed box, and the other selected boxes and wiring with it. Walls, doors and windows stay where they are.
function grab({item,p,pre,sx,sy}){
  if(!isSel(item.type,item.id))setSel([item]);
  const boxes=selBoxes().map(o=>({o,x:o.x,y:o.y,z0:o.z0,z1:o.z1})), ride=riders(selList()), {d}=ray3D({x:sx,y:sy}); useScale(p);
  // Seen almost from the side, the pointer can't say how far away: then it moves only along the axis that is more across the view.
  const flat=Math.abs(d[2])<0.2, size=a=>{ const q=[...p]; q[a]+=1; const A=project3D(p), B=project3D(q); return A&&B?Math.hypot(B.x-A.x,B.y-A.y):0; };
  set.drag({type:'3dMove',pre,boxes,ride,p,off:{x:0,y:0},only:flat?(size(0)>=size(1)?0:1):null});
}
const starts=()=>drag.boxes.map(b=>solid({...b.o,x:b.x,y:b.y,z0:b.z0,z1:b.z1}));
const edges=(L,a)=>L.length?[Math.min(...L.map(b=>b[a])),Math.max(...L.map(b=>b[a+3]))]:[];
function slide(sp){
  const by=[0,0,0], L=starts();
  if(drag.only!==null) by[drag.only]=along3D(drag.p,drag.only,sp);
  else { const q=level(drag.p,sp); if(!q) return; by[0]=q[0]-drag.p[0]; by[1]=q[1]-drag.p[1]; }
  const r=pullBoxes(L,drag.boxes.map(b=>b.o),by,drag.only!==null?[drag.only]:[0,1],[edges(L,0),edges(L,1)]);
  for(const b of drag.boxes){ b.o.x=b.x+r.by[0]; b.o.y=b.y+r.by[1]; }
  drag.ride.shift(r.by[0],r.by[1]);
  drag.caught=r.caught.map(c=>c.i);
}
function lift(sp){
  const L=starts(), low=Math.max(...drag.boxes.map(b=>lowOf({z0:b.z0})-b.z0)), r=pullBoxes(L,drag.boxes.map(b=>b.o),[0,0,along3D(drag.p,2,held(sp))],[2],[[],[],edges(L,2)]), dz=Math.max(low,r.by[2]);
  for(const b of drag.boxes){ b.o.z0=b.z0+dz; b.o.z1=b.o.z0+(b.z1-b.z0); }
  drag.ride.shift(0,0,dz);
  drag.caught=dz===r.by[2]?r.caught.map(c=>c.i):[];
}
function pullOut(sp){
  const b=drag.box, i=drag.i, a=i%3, B=solid(b), min=0.25, v=drag.p[a]+along3D(drag.p,a,held(sp));
  const ok=x=>i<3?Math.min(x,B[a+3]-min):Math.max(x,B[a]+min), r=pullSide(b,i,ok(v)); let to=ok(r.v); if(i===2) to=Math.max(to,drag.low);
  if(a===2){ if(i<3) b.z0=to; else b.z1=to; }
  else { const [at,len]=a?['y','d']:['x','w'], far=B[a+3]; if(i<3){ b[at]=to; b[len]=far-to; } else b[len]=to-B[a]; }
  drag.caught=r.caught&&to===r.v?[i]:[];
}
export function release3D(){
  clearTimeout(lpTimer); const d=drag; if(!d || !(d.type.startsWith('3d')||WIRING_DRAGS.includes(d.type))) return;
  set.drag(null); if(d.type==='3dPress'&&!d.far) noDive();   // a click with Ctrl isn't for going down
  if(d.moved) after();
  else if(d.click){ if(!d.far) d.click({x:d.sx,y:d.sy},d.free); }
  else if(d.type==='3dRect'){ takeRect(d); refresh(); }
  else if(d.type==='3dPress' && !d.far){ if(d.gap) openGap(d.gap,{x:d.sx,y:d.sy}); else take(d); }
}
// The right button was only clicked. As in the flat views that ends the wire, pipe or measurement that is being drawn, and when there is
// none it opens the menu of what is there: what is selected at that spot, or else what is in front. Parts of the model only with Select.
let ended=-Infinity;
export function endClick3D(e){
  const now=performance.now(); if(wiring.draft||dimDraft){ if(lineTool()) endWire(); else dropMeasure(); ended=now; refreshHover(); draw(); return; }
  if(now-ended<500) return;   // that one was still meant for the line
  const L=under3D({x:e.offsetX,y:e.offsetY}), on=h=>h.it?isPicked(h.it):isSel(h.item.type,h.item.id), h=L.find(on)||L[0]; if(!h||(h.it&&tool!=='select')) return;
  if(h.it&&!on(h)){ pickPart(h.it); refresh(); } picks.last=null; menuFor(h.item||null,e.clientX,e.clientY);
}
// A second finger, or the press was taken away: put back what was being dragged.
export function cancel3D(){
  clearTimeout(lpTimer); const d=drag; if(!d || !(d.type.startsWith('3d')||WIRING_DRAGS.includes(d.type))) return;
  set.drag(null); if(d.moved){ restore(d.pre); hist.pop(); after(); } else over3D();
}
// The pointer is on the number of a distance around the selected box, or on none (null).
const onGap=g=>{ if(overGap(g)){ over3D(); updateHint(); } };
// The pointer is there, or null: it left, or it turns the view. Returns how it should look.
export function hover3D(e){
  if(lineTool()){ hoverWiring(e?{x:e.offsetX,y:e.offsetY}:null,!!e&&free(e)); over3D(); updateHint(); return 'crosshair'; }
  if(tool==='dim'){ hoverMeasure(e?{x:e.offsetX,y:e.offsetY}:null,!!e&&(free(e)||gliding())); over3D(); return 'crosshair'; }   // (it catches again once the view stands still)
  if(!e||e.altKey||gliding()){ hoverPart(null); lightUp(null); onGap(null); return e&&e.altKey?'grab':'default'; }   // while the view moves, other parts come by all the time
  const sp={x:e.offsetX,y:e.offsetY}, h=shift?null:gripAt(sp), L=h?[]:under3D(sp), top=L[0]||{}; hoverPart(top.it||null,sp); lightUp(top.item&&top.item.type==='dim'?top.item.id:null); onGap(h&&h.gap);
  return h?(h.kind==='lift'?'ns-resize':'pointer'):!L.length?'default':movable(L)&&!shift?'move':'pointer';
}
