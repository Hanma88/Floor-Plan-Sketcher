// Plan view drawing: fills, walls, doors and windows, boxes, measurements, labels, and the editing overlay.
import { boxDraft, byId, CUT, dimDraft, drag, inPlan, mode, mouse, P, pile, pointers, S, sel, set, snapInfo, tool, wallStart } from '../state.js';
import { dist } from '../geom.js';
import { fmt, fmtZ } from '../units.js';
import { isSel, selList } from '../selection.js';
import { toS } from '../viewport.js';
import { autoSides, computeWallOff, dimOff, faceAt, wallBodySeg, wallBodyWorld, wallOff } from '../model/topology.js';
import { openingSegScreen } from '../model/openings.js';
import { DARK, lfont, LIGHT } from './palette.js';
import { boxColor, clearOf, nameIn, nameRoom, smallText, tint } from './boxLook.js';
import { boxTag } from '../load/model.js';
import { drawLoad } from '../load/draw.js';
import { dimLine, drawGrid } from './draw.js';
import { drawUnderlayPlan } from '../step/draw.js';
import { drawFit, drawOverlap, overlap } from '../step/fit.js';
import { rise, span } from '../input/move.js';
import { drawPlace } from '../input/place.js';
import { zoning } from '../elec/tool.js';
import { drawDraft, drawWireEnds, drawWiring, drawZones } from '../elec/draw.js';

export function wallDimGeom(w,v){
  const a=toS(w.a,v), b=toS(w.b,v), L=dist(a,b);
  if(L<2) return null;
  const u={x:(b.x-a.x)/L,y:(b.y-a.y)/L}, n={x:-u.y,y:u.x};
  const sd=autoSides().get(w.id); let s=sd?sd.s:1;
  if(w.flip) s=-s;
  const c=wallOff.get(w.id)||0, reach=Math.max(0,s*c+(w.t||0)/2)*v.scale;
  return {a,b,n:{x:n.x*s,y:n.y*s},half:Math.max(0.75,reach)};
}
export function customDimGeom(d,v){
  const a=toS(d.a,v), b=toS(d.b,v), L=dist(a,b);
  if(L<1e-6) return null;
  const n={x:-(b.y-a.y)/L,y:(b.x-a.x)/L};
  const offPx=d.off*v.scale, s=offPx<0?-1:1;
  const nn={x:n.x*s,y:n.y*s}, off=Math.abs(offPx);
  return {a,b,n:nn,off,A:{x:a.x+nn.x*off,y:a.y+nn.y*off},B:{x:b.x+nn.x*off,y:b.y+nn.y*off}};
}
// Measurements and text drawn by hand, in the plan and in the side views.
export function drawDims(c,v,live,dims){
  for(const d of dims){
    const g=customDimGeom(d,v); if(!g) continue;
    const selected=live&&isSel('dim',d.id);
    dimLine(c,g.a,g.b,g.n,3,g.off,fmt(dist(d.a,d.b)),selected?P.accent:P.dim2);
  }
}
export function drawLabels(c,v,live,labels){
  c.textAlign='center'; c.textBaseline='middle';
  for(const l of labels){
    const p=toS(l,v), sz=l.size||14;
    c.font=lfont(sz);
    if(live && isSel('label',l.id)){
      const tw=c.measureText(l.text).width;
      c.strokeStyle=P.accent; c.lineWidth=1.5; c.strokeRect(p.x-tw/2-5,p.y-sz*0.8,tw+10,sz*1.6);
    }
    c.fillStyle=l.color&&l.color!=='auto'?l.color:P.label; c.fillText(l.text,p.x,p.y+0.5);
  }
}
export function renderPlan(c,w,h,v,live){
  set.P(live?DARK:LIGHT);
  c.fillStyle=P.bg; c.fillRect(0,0,w,h);
  if(S.settings.showGrid) drawGrid(c,w,h,v);
  // fills
  if(S.fills.length){
    c.save(); c.globalAlpha=P.fillAlpha;
    const sorted=[...S.fills.filter(f=>f.kind==='region'),...S.fills.filter(f=>f.kind==='cell')];
    for(const f of sorted){
      c.fillStyle=f.color; c.beginPath();
      let poly=null;
      if(f.kind==='region'){ const face=faceAt(f); if(!face) continue; poly=face.poly; poly.forEach((q,i)=>{const t=toS(q,v); i?c.lineTo(t.x,t.y):c.moveTo(t.x,t.y);}); c.closePath(); }
      else { const t=toS(f,v); c.rect(t.x,t.y,f.w*v.scale,f.w*v.scale); }
      c.fill();
      if(live && isSel('fill',f.id)){ c.save(); c.globalAlpha=1; c.strokeStyle=P.accent; c.lineWidth=2; c.setLineDash([6,4]); c.stroke(); c.restore(); }
    }
    c.restore();
  }
  if(S.underlay) drawUnderlayPlan(c,v,live);
  drawZones(c,v,live,false);
  drawBoxesPlan(c,v,live,false);
  // walls
  // Walls end exactly at their points (flat ends). Only where walls meet is an end
  // stretched by half the other wall's thickness, so corners come out solid.
  computeWallOff();
  const nodeT=new Map(), nk=q=>Math.round(q.x*1000)+','+Math.round(q.y*1000);
  for(const wl of S.walls) for(const q of [wl.a,wl.b]){ const k=nk(q); const e=nodeT.get(k)||[]; e.push(wl); nodeT.set(k,e); }
  const seg=wl=>wallBodySeg(wl,v,nodeT);
  c.lineCap='butt'; c.strokeStyle=P.wall;
  for(const wl of S.walls){
    if(wl.invis || (wl.z0||0)>=CUT){
      if(wl.invis && !live) continue;
      const B=wallBodyWorld(wl,nodeT), h2=Math.max(B.t/2,0.5/v.scale);
      const q=[[B.p0,h2],[B.p1,h2],[B.p1,-h2],[B.p0,-h2]].map(([p0,k])=>toS({x:p0.x+B.n.x*k,y:p0.y+B.n.y*k},v));
      c.save(); c.setLineDash([5,4]); c.lineWidth=wl.invis?1.2:1.6; c.strokeStyle=isSel('wall',wl.id)?P.accent:wl.invis?P.dim:P.wall;
      c.beginPath(); q.forEach((t,i)=>i?c.lineTo(t.x,t.y):c.moveTo(t.x,t.y)); c.closePath(); c.stroke(); c.restore();
      c.strokeStyle=P.wall; continue;
    }
    const [a,b]=seg(wl);
    c.lineWidth=Math.max(1.5,wl.t*v.scale);
    c.beginPath(); c.moveTo(a.x,a.y); c.lineTo(b.x,b.y); c.stroke();
  }
  if(live) for(const wl of S.walls){
    if(!isSel('wall',wl.id) || wl.invis || (wl.z0||0)>=CUT) continue;
    const [a,b]=seg(wl); c.strokeStyle=P.accent; c.lineWidth=Math.max(3,wl.t*v.scale); c.beginPath(); c.moveTo(a.x,a.y); c.lineTo(b.x,b.y); c.stroke();
  }
  drawOpeningsPlan(c,v,live);
  drawBoxesPlan(c,v,live,true);
  drawZones(c,v,live,true); drawWiring(c,v,live);
  // wall measurements
  if(S.settings.showDims){
    for(const wl of S.walls){
      if(wl.hide || wl.invis) continue;
      const g=wallDimGeom(wl,v); if(!g) continue;
      const selected=live&&isSel('wall',wl.id);
      dimLine(c,g.a,g.b,g.n,g.half+3,g.half+16,fmt(dist(wl.a,wl.b)),selected?P.accent:P.dim);
    }
  }
  drawDims(c,v,live,S.dims.filter(inPlan));
  // box measurements
  if(S.settings.showDims) for(const bx of S.boxes){
    if(bx.hideDims) continue;
    const col=live&&isSel('box',bx.id)?P.accent:P.dim2;
    const A=toS({x:bx.x,y:bx.y},v), B=toS({x:bx.x+bx.w,y:bx.y},v), C=toS({x:bx.x+bx.w,y:bx.y+bx.d},v), D=toS({x:bx.x,y:bx.y+bx.d},v);
    if(!(!!bx.flip !== (bx.z0>=CUT))){ dimLine(c,A,B,{x:0,y:-1},3,12,fmt(bx.w),col); dimLine(c,A,D,{x:-1,y:0},3,12,fmt(bx.d),col); }
    else { dimLine(c,D,C,{x:0,y:1},3,12,fmt(bx.w),col); dimLine(c,B,C,{x:1,y:0},3,12,fmt(bx.d),col); }
  }
  drawLabels(c,v,live,S.labels.filter(inPlan));
  if(live){ drawLoad(c,v); drawFit(c,v); drawOverlay(c,v); }
}
// The rectangle that selects what is in it, from a to b on the drawing.
export function marquee(c,a,b){
  c.fillStyle='rgba(96,165,250,.12)'; c.fillRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));
  c.setLineDash([5,4]); c.strokeStyle=P.accent; c.lineWidth=1.2; c.strokeRect(Math.min(a.x,b.x)+0.5,Math.min(a.y,b.y)+0.5,Math.abs(b.x-a.x),Math.abs(b.y-a.y)); c.setLineDash([]);
  c.beginPath(); c.arc(a.x,a.y,4,0,Math.PI*2); c.fillStyle=P.accent; c.fill();
}
// What is being drawn or dragged right now, in the plan and in the side views.
const boxHandles=(c,a,b)=>{ for(const q of [[a.x,a.y],[b.x,a.y],[b.x,b.y],[a.x,b.y]]){ c.beginPath(); c.arc(q[0],q[1],5,0,Math.PI*2); c.fillStyle=P.handle; c.fill(); c.lineWidth=2; c.strokeStyle=P.accent; c.stroke(); } };
export function drawOverlay(c,v){
  // the edge that a dragged or drawn box has caught on
  const caught=drag&&drag.lines||(tool==='box'&&snapInfo&&snapInfo.lines)||[];
  if(caught.length){ c.save(); c.setLineDash([4,4]); c.strokeStyle=P.align; c.lineWidth=1.5; c.beginPath(); for(const l of caught){ const a=toS(l.a,v), b=toS(l.b,v); c.moveTo(a.x,a.y); c.lineTo(b.x,b.y); } c.stroke(); c.restore(); }
  if(drag && drag.type==='marquee') marquee(c,toS(drag.a,v),toS(drag.b,v));
  // selected wall handles
  if(sel && sel.type==='wall' && tool==='select' && mode==='plan'){
    const wl=byId(S.walls,sel.id);
    if(wl) for(const P of [wl.a,wl.b]){ const p=toS(P,v); c.beginPath(); c.arc(p.x,p.y,5.5,0,Math.PI*2); c.fillStyle=P.handle; c.fill(); c.lineWidth=2; c.strokeStyle=P.accent; c.stroke(); }
  }
  if(sel && sel.type==='dim' && tool==='select'){
    const d=byId(S.dims,sel.id); const g=d&&customDimGeom(d,v);
    if(g) for(const p of [g.a,g.b]){ c.beginPath(); c.arc(p.x,p.y,4,0,Math.PI*2); c.fillStyle=P.accent; c.fill(); }
  }
  // a box that was picked under or behind others: its outline shows over them, in the plan with its handles
  const bx=tool==='select'&&sel&&sel.type==='box'&&pile.pick===sel.id&&byId(S.boxes,sel.id);
  if(bx){ const p=mode==='plan', [h0,h1]=p?[bx.x,bx.x+bx.w]:span(bx), [v0,v1]=p?[-bx.y-bx.d,-bx.y]:rise(bx), a=toS({x:h0,y:-v1},v), b=toS({x:h1,y:-v0},v); c.save(); c.strokeStyle=P.bg; c.lineWidth=4; c.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y); c.setLineDash([6,4]); c.strokeStyle=P.accent; c.lineWidth=2; c.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y); c.restore(); if(p) boxHandles(c,a,b); }
  drawPlace(c,v); drawWireEnds(c,v); drawDraft(c,v);
  const sp=snapInfo&&snapInfo.p;
  // wall preview
  if(tool==='wall' && wallStart && sp && (mouse.in||pointers.size)){
    const a=toS(wallStart,v), b=toS(sp,v);
    c.lineCap='butt'; c.strokeStyle=P.preview; c.lineWidth=Math.max(2,S.settings.thick*v.scale);
    c.beginPath(); c.moveTo(a.x,a.y); c.lineTo(b.x,b.y); c.stroke();
    const L=dist(a,b);
    if(L>2){ const n={x:-(b.y-a.y)/L,y:(b.x-a.x)/L}; const half=S.settings.thick*v.scale/2; dimLine(c,a,b,n,half+3,half+16,fmt(dist(wallStart,sp)),P.accent); }
  }
  if(tool==='wall' && wallStart){ const a=toS(wallStart,v); c.beginPath(); c.arc(a.x,a.y,4,0,Math.PI*2); c.fillStyle=P.accent; c.fill(); }
  // measure draft
  if(tool==='dim' && dimDraft){
    const a=toS(dimDraft.a,v);
    if(!dimDraft.b && sp){
      const b=toS(sp,v); c.setLineDash([5,4]); c.strokeStyle=P.accent; c.lineWidth=1.2; c.beginPath(); c.moveTo(a.x,a.y); c.lineTo(b.x,b.y); c.stroke(); c.setLineDash([]);
      const L=dist(a,b); if(L>2) dimLine(c,a,b,{x:-(b.y-a.y)/L,y:(b.x-a.x)/L},3,14,fmt(dist(dimDraft.a,sp)),P.accent);
    } else if(dimDraft.b){
      const g=customDimGeom({a:dimDraft.a,b:dimDraft.b,off:dimOff(dimDraft.a,dimDraft.b,mouse.w)},v);
      if(g) dimLine(c,g.a,g.b,g.n,3,g.off,fmt(dist(dimDraft.a,dimDraft.b)),P.accent);
    }
    c.beginPath(); c.arc(a.x,a.y,4,0,Math.PI*2); c.fillStyle=P.accent; c.fill();
  }
  if(boxDraft){
    const a=toS(boxDraft.a,v), b=toS(boxDraft.b,v), x0=Math.min(a.x,b.x), y0=Math.min(a.y,b.y), x1=Math.max(a.x,b.x), y1=Math.max(a.y,b.y);
    c.save(); c.fillStyle='rgba(96,165,250,.15)'; c.fillRect(x0,y0,x1-x0,y1-y0); c.setLineDash([5,4]); c.strokeStyle=P.accent; c.lineWidth=1.5; c.strokeRect(x0,y0,x1-x0,y1-y0); c.restore();
    const wv=Math.abs(boxDraft.b.x-boxDraft.a.x), dv=Math.abs(boxDraft.b.y-boxDraft.a.y);
    if(x1-x0>2) dimLine(c,{x:x0,y:y0},{x:x1,y:y0},{x:0,y:-1},3,12,fmt(wv),P.accent);
    if(y1-y0>2) dimLine(c,{x:x0,y:y0},{x:x0,y:y1},{x:-1,y:0},3,12,fmt(dv),P.accent);
  }
  // snap marker
  if((tool==='wall'||tool==='box'||zoning()||(tool==='dim'&&!(dimDraft&&dimDraft.b))) && sp && (mouse.in||pointers.size)){
    const p=toS(snapInfo.at||sp,v);   // at: measuring in one direction, the line only goes until it is level with that spot
    if(snapInfo.guide){ const a=toS(snapInfo.guide.a,v), b=toS(snapInfo.guide.b,v); c.setLineDash([4,4]); c.strokeStyle=P.align; c.lineWidth=1; c.beginPath(); c.moveTo(a.x,a.y); c.lineTo(b.x,b.y); c.stroke(); c.setLineDash([]); }
    c.lineWidth=2;
    if(snapInfo.kind==='end'){ c.strokeStyle=P.end; c.beginPath(); c.arc(p.x,p.y,6,0,Math.PI*2); c.stroke(); }
    else if(snapInfo.kind==='wall'){ c.strokeStyle=P.onWall; c.beginPath(); c.moveTo(p.x,p.y-7); c.lineTo(p.x+7,p.y); c.lineTo(p.x,p.y+7); c.lineTo(p.x-7,p.y); c.closePath(); c.stroke(); }
    else if(snapInfo.kind==='align'){ c.strokeStyle=P.align; c.strokeRect(p.x-5,p.y-5,10,10); }
    else {
      c.fillStyle=P.accent; c.beginPath(); c.arc(p.x,p.y,3,0,Math.PI*2); c.fill();
      // small cross: the point is on a grid line
      if(snapInfo.kind==='grid'){ c.strokeStyle=P.accent; c.lineWidth=1.5; c.beginPath(); c.moveTo(p.x-8,p.y); c.lineTo(p.x+8,p.y); c.moveTo(p.x,p.y-8); c.lineTo(p.x,p.y+8); c.stroke(); }
    }
  }
}
export function drawOpeningsPlan(c,v,live){
  const ln=(a,b)=>{c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();};
  for(const o of S.openings){
    const sg=openingSegScreen(o,v); if(!sg || sg.w.invis) continue;
    const {A,B,n,w,tp}=sg, h=tp/2, selected=live&&isSel('open',o.id), col=selected?P.accent:P.wall;
    const off=(Q,k)=>({x:Q.x+n.x*k,y:Q.y+n.y*k});
    c.save(); c.lineCap='butt';
    c.strokeStyle=P.bg; c.lineWidth=tp+1.5; ln(A,B);
    c.strokeStyle=col; c.lineWidth=selected?2.5:1.5;
    ln(off(A,-h),off(A,h)); ln(off(B,-h),off(B,h));
    if(o.kind==='window'){
      c.lineWidth=selected?2:1.2; ln(off(A,-h),off(B,-h)); ln(off(A,h),off(B,h)); c.lineWidth=1; ln(A,B);
    } else {
      const sd=autoSides().get(w.id), side=sg.c!==0?Math.sign(sg.c):-(sd?sd.s:1);
      const Hh=off(A,side*h), r=dist(A,B), tip={x:Hh.x+n.x*side*r,y:Hh.y+n.y*side*r}, Bf=off(B,side*h);
      c.lineWidth=selected?2.5:1.8; ln(Hh,tip);
      const a1=Math.atan2(tip.y-Hh.y,tip.x-Hh.x), a2=Math.atan2(Bf.y-Hh.y,Bf.x-Hh.x);
      let d=a2-a1; while(d>Math.PI) d-=2*Math.PI; while(d<=-Math.PI) d+=2*Math.PI;
      c.lineWidth=1; c.setLineDash([4,3]); c.beginPath(); c.arc(Hh.x,Hh.y,r,a1,a2,d<0); c.stroke(); c.setLineDash([]);
    }
    c.restore();
  }
}
// Where a box's name goes in the plan: in an upper one near its back, in a lower one where no upper one covers it, and
// beside the measurements of other boxes when there is room.
function nameSpot(c,bx,name,v,up){
  const at=b=>({...toS({x:b.x,y:b.y},v),w:b.w*v.scale,h:b.d*v.scale}), R=at(bx), uppers=up?[]:S.boxes.filter(b=>b.z0>=CUT).map(at), r=up&&R.h*0.6>=20?{...R,h:R.h*0.6}:R;
  const lines=!S.settings.showDims?[]:S.boxes.filter(b=>b!==bx&&!b.hideDims).flatMap(b=>{ const q=at(b), far=!!b.flip!==(b.z0>=CUT); return [{x:q.x,y:far?q.y+q.h:q.y-17,w:q.w,h:17},{x:far?q.x+q.w:q.x-17,y:q.y,w:17,h:q.h}]; });
  const spot=nameRoom(c,r,name,uppers,lines); if(spot) return spot;
  const left=clearOf(R,uppers); return up?r:left.h>=15&&left.w>=40||left.w>=15&&left.h>=40?left:{...R,y:R.y+R.h*0.6,h:R.h*0.4};
}
export function drawBoxesPlan(c,v,live,uppers){
  for(const bx of S.boxes){
    const up=bx.z0>=CUT; if(up!==uppers) continue;
    const name=boxTag(bx), a=toS({x:bx.x,y:bx.y},v), wpx=bx.w*v.scale, dpx=bx.d*v.scale, sel=live&&isSel('box',bx.id), bad=live&&overlap(bx);
    c.save();
    if(up){
      if(boxColor(bx)&&!bad){ c.globalAlpha=.25; c.fillStyle=boxColor(bx); c.fillRect(a.x,a.y,wpx,dpx); c.globalAlpha=1; }
      c.setLineDash([6,4]); c.lineWidth=sel?2.2:1.4; c.strokeStyle=sel?P.accent:P.wall; c.strokeRect(a.x,a.y,wpx,dpx);
      c.setLineDash([3,4]); c.lineWidth=0.8; c.beginPath(); c.moveTo(a.x,a.y); c.lineTo(a.x+wpx,a.y+dpx); c.stroke();
    } else {
      const tall=bx.z1>CUT, plain=live?(tall?'#4a5263':'#353b47'):(tall?'#cbd2dc':'#e8ebf0');
      c.fillStyle=bad?plain:tint(bx,plain,live?.5:.4); c.fillRect(a.x,a.y,wpx,dpx);
      c.lineWidth=sel?2.2:1.4; c.strokeStyle=sel?P.accent:P.wall; c.strokeRect(a.x,a.y,wpx,dpx);
      if(tall){ c.lineWidth=0.8; c.beginPath(); c.moveTo(a.x,a.y); c.lineTo(a.x+wpx,a.y+dpx); c.moveTo(a.x+wpx,a.y); c.lineTo(a.x,a.y+dpx); c.stroke(); }
    }
    if(bad) drawOverlap(c,v,bad,a.x,a.y,wpx,dpx,sel);
    if(name) nameIn(c,nameSpot(c,bx,name,v,up),name,fmtZ(bx.z0)+' – '+fmtZ(bx.z1),sel&&P.accent);
    else if(wpx>70 && dpx>16) smallText(c,a.x+wpx/2,up?a.y+dpx*0.3:a.y+dpx/2,fmtZ(bx.z0)+' – '+fmtZ(bx.z1),sel?P.accent:P.dim,wpx);
    if(sel && tool==='select' && sel && selList().length===1){
      c.setLineDash([]);
      boxHandles(c,a,{x:a.x+wpx,y:a.y+dpx});
    }
    c.restore();
  }
}
