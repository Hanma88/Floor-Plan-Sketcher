// Copy, cut, paste and duplicate for the selected items. The same copy / cut / paste events come for the
// keys and for the Edit menu, so one handler covers both. What was copied is kept in this window, so
// it can also be pasted into another plan opened here.
import { arrOf, byId, drag, H, here, mode, mouse, S, uid, view, W } from '../state.js';
import { $ } from '../dom.js';
import { clamp, dist, proj } from '../geom.js';
import { after, snapshot } from '../history.js';
import { deleteSel, selList, setSel } from '../selection.js';
import { toS, toW } from '../viewport.js';
import { softMove } from '../snap.js';
import { splitWalls, wh } from '../model/walls.js';
import { computeWallOff, wallBodySeg } from '../model/topology.js';
import { snapPos } from '../model/openings.js';
import { ELEV, elevHit } from '../render/elevation.js';
import { endNudge, inPlanBy, lowOf, rise, span } from './move.js';
import { isLevel, overhead, SIDES, turn } from '../sides.js';
import { toast } from '../ui/feedback.js';
import { nextNumber } from '../elec/model.js';

let clip=null;
// Measurements made in 3D stay where they are: there is no pasting in 3D, and they show nowhere else.
const flat=i=>i.type!=='dim'||byId(S.dims,i.id)?.view!=='3d', STAYS='Measurements made in 3D can’t be copied';
// The selection as plain data. Doors and windows come along with their wall; on their own they are `loose`.
function collect(){
  const list=selList().filter(flat), get=t=>list.filter(i=>i.type===t).map(i=>byId(arrOf(t),i.id)).filter(Boolean);
  const walls=get('wall'), inWall=o=>walls.some(w=>w.id===o.wallId);
  return JSON.parse(JSON.stringify({walls,openings:S.openings.filter(inWall),loose:get('open').filter(o=>!inWall(o)),boxes:get('box'),dims:get('dim'),labels:get('label'),fills:get('fill'),devices:get('dev'),wires:get('wire'),pipes:get('pipe'),zones:get('zone')}));
}
// The part of it that can go into the open view: walls and fills only exist in the plan, "don't drill" areas there and in Bottom, and
// measurements and text stay in the view they were made in.
function usable(d){ const plan=mode==='plan'; return {...d,walls:plan?d.walls:[],openings:plan?d.openings:[],fills:plan?d.fills:[],zones:plan||mode==='bottom'?d.zones:[],dims:d.dims.filter(here),labels:d.labels.filter(here)}; }
const count=d=>['walls','boxes','dims','labels','fills','devices','wires','pipes','zones'].reduce((n,k)=>n+d[k].length,0);
// What it covers in the open view. Wiring and pipes only count when there is no box or wall, and text and fills when there is nothing else.
function extent(d){
  const plan=mode==='plan', p=[], add=(x,y)=>p.push({x,y});
  for(const b of d.boxes){ if(plan){ add(b.x,b.y); add(b.x+b.w,b.y+b.d); } else { const [a,c]=span(b), [lo,hi]=rise(b); add(a,-hi); add(c,-lo); } }
  for(const w of [...d.walls,...d.dims]){ add(w.a.x,w.a.y); add(w.b.x,w.b.y); }
  if(!p.length){ for(const z of d.zones) for(const q of [turn({x:z.x,y:z.y}),turn({x:z.x+z.w,y:z.y+z.d})]) add(q.x,q.y); for(const q of [...d.devices,...[...d.wires,...d.pipes].flatMap(w=>w.pts)]) plan?add(q.x,q.y):add(ELEV[mode].h(q),-ELEV[mode].up(q)); }
  if(!p.length){ for(const l of d.labels) add(l.x,l.y); for(const f of d.fills){ add(f.x,f.y); if(f.kind==='cell') add(f.x+f.w,f.y+f.w); } }
  const x=p.map(q=>q.x), y=p.map(q=>q.y); return {x0:Math.min(...x),x1:Math.max(...x),y0:Math.min(...y),y1:Math.max(...y)};
}
// Put a copy x to the right and y down (as seen in this view) from where the original was.
function put(d,x,y){
  const go=inPlanBy(x,y), ids=new Map(), out=[], pt=q=>({x:q.x+x,y:q.y+y}), by=q=>({x:q.x+go.x,y:q.y+go.y,z:q.z+go.z});   // pt: a point of the drawing, by: one of the plan
  const add=(type,arr,o)=>{ arr.push(o); out.push({type,id:o.id}); };
  snapshot();
  for(const w of d.walls){ const id=uid(); ids.set(w.id,id); add('wall',S.walls,{...w,id,a:pt(w.a),b:pt(w.b)}); }
  for(const o of d.openings) S.openings.push({...o,id:uid(),wallId:ids.get(o.wallId)});
  for(const b of d.boxes){
    const id=uid(), c={...b,id,x:b.x+go.x,y:b.y+go.y,z0:b.z0+go.z,z1:b.z1+go.z};
    delete c.name;   // a named box belongs to the imported model and moves with it; a copy is your own
    ids.set(b.id,id); add('box',S.boxes,c);
  }
  // A device goes on the copy of its box, and a wire or pipe onto the copies of what it was on. Without those it is loose.
  for(const q of d.pipes) ids.set(q.id,uid());
  const own=l=>l&&ids.has(l.id)?{...l,id:ids.get(l.id),...(l.p?{p:by(l.p)}:{})}:null, line=(type,arr,n,q)=>{ const c={...q,id:ids.get(q.id)||uid(),n,pts:q.pts.map(by)}; for(const k of ['a','b']){ const l=own(q[k]); if(l) c[k]=l; else delete c[k]; } add(type,arr,c); };
  for(const q of d.devices){ const D=S.devices=S.devices||[], c={...q,id:uid(),n:nextNumber(D.filter(o=>o.kind===q.kind)),...by(q)}; if(ids.has(q.on)) c.on=ids.get(q.on); else delete c.on; ids.set(q.id,c.id); add('dev',D,c); }
  for(const q of d.wires){ const W=S.wires=S.wires||[]; line('wire',W,nextNumber(W),q); }
  for(const q of d.pipes){ const W=S.pipes=S.pipes||[]; line('pipe',W,nextNumber(W.filter(o=>o.sys===q.sys)),q); }
  for(const q of d.zones) add('zone',S.zones=S.zones||[],{...q,id:uid(),x:q.x+go.x,y:q.y+go.y});
  for(const m of d.dims) add('dim',S.dims,{...m,id:uid(),a:pt(m.a),b:pt(m.b)});
  for(const l of d.labels) add('label',S.labels,{...l,id:uid(),...pt(l)});
  for(const f of d.fills) add('fill',S.fills,{...f,id:uid(),...pt(f)});
  if(d.walls.length) splitWalls();
  setSel(out); after();
}
// Would a copy land exactly on a box or wall that is already there, where nobody would notice it?
function hides(d,x,y){
  const go=inPlanBy(x,y), eq=(a,b)=>Math.abs(a-b)<0.01, at=(p,q)=>eq(p.x+go.x,q.x)&&eq(p.y+go.y,q.y);
  return d.boxes.some(b=>S.boxes.some(o=>eq(b.w,o.w)&&eq(b.d,o.d)&&at(b,o)&&eq(b.z0+go.z,o.z0)&&eq(b.z1+go.z,o.z1)))
    || d.devices.some(q=>(S.devices||[]).some(o=>at(q,o)&&eq(q.z+go.z,o.z)))
    || d.zones.some(q=>(S.zones||[]).some(o=>at(q,o)&&eq(q.w,o.w)&&eq(q.d,o.d)))
    || d.walls.some(w=>S.walls.some(o=>(at(w.a,o.a)&&at(w.b,o.b))||(at(w.a,o.b)&&at(w.b,o.a))));
}
// Slide the view just enough that the new items can be seen.
function reveal(r){
  const a=toS({x:r.x0,y:r.y0}), b=toS({x:r.x1,y:r.y1}), by=(lo,hi,max)=>lo>=20&&hi<=max-20?0:hi-lo>max-40?max/2-(lo+hi)/2:lo<20?20-lo:max-20-hi;
  view.ox+=by(a.x,b.x,W); view.oy+=by(a.y,b.y,H);
}
const moved=(r,x,y)=>({x0:r.x0+x,x1:r.x1+x,y0:r.y0+y,y1:r.y1+y});

export function copySel(){
  endNudge(); const d=collect(); if(!count(d)&&!d.loose.length){ if(selList().length) toast(STAYS); return false; }
  clip=d; return true;
}
// Centered on the pointer. With the pointer elsewhere (the Edit menu): next to the original, or in the middle of the
// view when that can't be seen.
export function paste(){
  if(!clip||drag) return;
  if(mode==='3d'){ toast('Paste in Plan or a side view'); return; }
  endNudge();
  const d=usable(clip), wp=mouse.in?mouse.w:null;
  if(!count(d)){
    if(clip.loose.length) pasteOpenings(clip.loose,wp);
    else toast(clip.walls.length||clip.fills.length?'Switch to Plan to paste walls and fills':clip.zones.length?'Switch to Plan or Bottom to paste “Don’t drill” areas':'Measurements and text can only be pasted in the view they were copied from');
    return;
  }
  const r=extent(d), c={x:(r.x0+r.x1)/2,y:(r.y0+r.y1)/2}, cells=d.fills.length===count(d)&&d.fills.find(f=>f.kind==='cell'), step=cells?cells.w:6, up=overhead()?1:-1;   // in a side view up, or it would go through the floor
  let to=wp, x=step, y=step*up;
  if(!to){ const s=toS({x:c.x+x,y:c.y+y}); if(s.x<0||s.y<0||s.x>W||s.y>H) to=toW({x:W/2,y:H/2}); }
  if(to){ x=to.x-c.x; y=to.y-c.y; if(cells){ x=Math.round(x/step)*step; y=Math.round(y/step)*step; } else { x=softMove(x,[r.x0,r.x1]); y=softMove(y,[r.y0,r.y1]); } }
  if(SIDES.includes(mode)) for(const b of d.boxes) y=Math.min(y,b.z0-lowOf(b));   // not through the floor
  for(let i=0;i<50&&hides(d,x,y);i++){ x+=step; y+=step*up; }
  reveal(moved(r,x,y)); put(d,x,y);
}
// A copy right beside the original, touching it, so repeating it makes a row. Walls get 2 feet of room instead.
export function duplicate(){
  if(drag) return;
  if(mode==='3d'){ const l=selList(); toast(l.length&&!l.some(flat)?STAYS:'Duplicate in Plan or a side view'); return; }
  endNudge(); const all=collect(), d=usable(all);
  if(!count(d)){ if(all.loose.length) pasteOpenings(all.loose,null); else if(all.walls.length||all.fills.length) toast('Switch to Plan to duplicate walls and fills'); return; }
  const r=extent(d), solid=d.boxes.length||d.walls.length||d.zones.length, step=solid||d.fills.length?r.x1-r.x0+(d.walls.length?24:0)||12:0;
  let x=step||12, y=step?0:12;
  for(let i=0;i<50&&hides(d,x,y);i++) x+=step;
  reveal(moved(r,x,y)); put(d,x,y);
}
// Doors and windows: on the wall under the pointer, or else on their own wall beside the original.
function pasteOpenings(list,wp){
  if(isLevel(mode)){ toast('Doors and windows don’t show here. Switch to Plan or a side view'); return; }
  const plan=mode==='plan', first=Math.min(...list.map(o=>o.pos)), last=Math.max(...list.map(o=>o.pos+o.width)), wide=last-first;
  let w=null, pos=0;
  if(wp){
    const sp=toS(wp);
    if(plan){
      let bd=Infinity; computeWallOff();
      for(const q of S.walls){ const [a,b]=wallBodySeg(q,view,null), r=proj(sp,a,b); if(r.d<Math.max(10,q.t*view.scale/2+4)&&r.d<bd){ bd=r.d; w=q; pos=clamp(r.t,0,1)*dist(q.a,q.b)-wide/2; } }
    } else { const h=elevHit(sp); if(h&&h.it.w&&h.it.facing){ w=h.it.w; const E=span({x:w.a.x,y:w.a.y,w:0,d:0})[0]; pos=(wp.x-E)/h.it.hu-wide/2; } }
    if(w) pos=snapPos(w,pos,wide);
  }
  if(!w){
    w=byId(S.walls,list[0].wallId); if(!w){ toast('Point at a wall, then paste'); return; }
    const L=dist(w.a,w.b), taken=S.openings.filter(o=>o.wallId===w.id), gap=6;
    // The first free place to the right of the original, else to the left.
    let p=last+gap; for(const o of [...taken].sort((a,b)=>a.pos-b.pos)) if(o.pos<p+wide+gap-1e-6&&o.pos+o.width+gap>p+1e-6) p=o.pos+o.width+gap;
    if(p+wide>L+1e-6){ p=first-gap-wide; for(const o of [...taken].sort((a,b)=>b.pos-a.pos)) if(o.pos<p+wide+gap-1e-6&&o.pos+o.width+gap>p+1e-6) p=o.pos-gap-wide; if(p<-1e-6){ toast('There is no room beside it on that wall'); return; } }
    pos=p;
  }
  const L=dist(w.a,w.b), top=wh(w), out=[]; if(wide>L+1e-6){ toast('That wall is too short for it'); return; }
  snapshot(); pos=clamp(pos,0,L-wide);
  for(const o of list){ const head=Math.min(o.head,top), n={...o,id:uid(),wallId:w.id,pos:pos+o.pos-first,head,sill:clamp(o.sill,0,Math.max(0,head-0.5))}; S.openings.push(n); out.push({type:'open',id:n.id}); }
  setSel(out); after();
}
export function initClipboard(){
  // Text boxes, dialogs and selected page text keep the normal behavior.
  const text=e=>/^(input|textarea|select)$/i.test(e.target.tagName||'')||$('#modal').style.display==='flex';
  const n=()=>{ const k=selList().filter(flat).length; return k>1?`${k} items`:'1 item'; };
  window.addEventListener('copy',e=>{ if(!text(e)&&!String(getSelection())&&copySel()) toast(`Copied ${n()}. Paste puts it at the pointer`); });
  window.addEventListener('cut',e=>{ if(text(e)||String(getSelection())||drag) return; const k=n(); if(copySel()){ setSel(selList().filter(flat)); deleteSel(); toast(`Cut ${k}. Paste puts it at the pointer`); } });
  window.addEventListener('paste',e=>{ if(!text(e)) paste(); });
}
