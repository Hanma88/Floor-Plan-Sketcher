// Selection (single and multi), box select, and actions on the selection: flip, delete, hide/show.
import { arrOf, byId, here, mode, multi, picks, pile, S, sel, set } from './state.js';
import { segSeg } from './geom.js';
import { after, snapshot } from './history.js';
import { mergeAt } from './model/walls.js';
import { dimWorld } from './model/topology.js';
import { openingMid } from './model/openings.js';
import { elevInRect } from './render/elevation.js';
import { toast } from './ui/feedback.js';
import { wiringInRect } from './elec/edit.js';
import { heal } from './water/edit.js';

export const selList=()=>sel?[sel]:multi.slice();
export const isSel=(t,id)=>(sel&&sel.type===t&&sel.id===id)||multi.some(i=>i.type===t&&i.id===id);
export const selBoxes=()=>selList().filter(i=>i.type==='box').map(i=>byId(S.boxes,i.id)).filter(Boolean);
export function setSel(list){
  const seen=new Set(), out=[];
  for(const i of list){ const k=i.type+i.id; if(!seen.has(k)&&byId(arrOf(i.type),i.id)){seen.add(k); out.push({type:i.type,id:i.id});} }
  if(out.length===1){set.sel(out[0]); set.multi([]);} else {set.sel(null); set.multi(out);}
  const id=sel&&sel.type==='box'?sel.id:null; if(!pile.ids.includes(id)) pile.ids=[]; if(pile.pick!==id) pile.pick=null;
  if(out.length) picks.units=[];   // parts of the model aren't selected together with things of the plan
}
export function toggleSel(item){
  const list=selList();
  setSel(isSel(item.type,item.id)?list.filter(i=>!(i.type===item.type&&i.id===item.id)):[...list,item]);
}
export function itemsInRect(a,b){
  const r={x0:Math.min(a.x,b.x),x1:Math.max(a.x,b.x),y0:Math.min(a.y,b.y),y1:Math.max(a.y,b.y)};
  const inR=p=>p.x>=r.x0&&p.x<=r.x1&&p.y>=r.y0&&p.y<=r.y1;
  const c=[{x:r.x0,y:r.y0},{x:r.x1,y:r.y0},{x:r.x1,y:r.y1},{x:r.x0,y:r.y1}];
  const hits=(p,q)=>inR(p)||inR(q)||[0,1,2,3].some(i=>segSeg(p,q,c[i],c[(i+1)%4]));
  const out=[], plan=mode==='plan';
  if(plan) for(const w of S.walls) if(hits(w.a,w.b)) out.push({type:'wall',id:w.id});
  for(const d of S.dims) if(here(d)){ const g=dimWorld(d); if(hits(g.A,g.B)) out.push({type:'dim',id:d.id}); }
  for(const l of S.labels) if(here(l)&&inR(l)) out.push({type:'label',id:l.id});
  out.push(...wiringInRect(hits,inR));
  if(!plan) return [...out,...elevInRect(r)];
  for(const f of S.fills) if(inR(f.kind==='cell'?{x:f.x+f.w/2,y:f.y+f.w/2}:f)) out.push({type:'fill',id:f.id});
  for(const o of S.openings){ const m=openingMid(o); if(m && inR(m)) out.push({type:'open',id:o.id}); }
  for(const bx of S.boxes) if(!(bx.x>r.x1||bx.x+bx.w<r.x0||bx.y>r.y1||bx.y+bx.d<r.y0)) out.push({type:'box',id:bx.id});
  return out;
}
export function toggleVis(ws){
  if(!ws.length) return;
  const hideAll=!ws.every(w=>w.invis);
  snapshot(); ws.forEach(w=>w.invis=hideAll); after();
  toast(hideAll?(ws.length>1?'Walls hidden':'Wall hidden')+'. It shows as a dashed outline so you can select it again.':(ws.length>1?'Walls shown':'Wall shown'));
}
// A measurement in the 3D view goes straight from point to point: it has no sides.
export const canFlip=id=>{ const d=byId(S.dims,id); return !!d&&d.view!=='3d'; };
export function flipSel(){
  const list=selList().filter(i=>i.type==='wall'||i.type==='box'||(i.type==='dim'&&canFlip(i.id))); if(!list.length) return;
  snapshot();
  for(const i of list){ const o=byId(arrOf(i.type),i.id); if(!o) continue; if(i.type==='wall'||i.type==='box') o.flip=!o.flip; else o.off=-o.off; }
  after();
}
export function deleteSel(){
  const list=selList(); if(!list.length) return;
  snapshot();
  const has=(t,id)=>list.some(i=>i.type===t&&i.id===id);
  const gone=S.walls.filter(w=>has('wall',w.id));
  S.walls=S.walls.filter(w=>!has('wall',w.id));
  S.dims=S.dims.filter(d=>!has('dim',d.id));
  S.labels=S.labels.filter(l=>!has('label',l.id));
  S.fills=S.fills.filter(f=>!has('fill',f.id));
  S.openings=S.openings.filter(o=>!has('open',o.id) && !gone.some(w=>w.id===o.wallId));
  S.boxes=S.boxes.filter(b=>!has('box',b.id));
  const devs=(S.devices||[]).filter(d=>has('dev',d.id));
  for(const [k,t] of [['wires','wire'],['pipes','pipe'],['devices','dev'],['zones','zone']]) if(S[k]) S[k]=S[k].filter(o=>!has(t,o.id));
  heal(devs);
  for(const w of gone){ mergeAt(w.a); mergeAt(w.b); }
  setSel([]); after();
}
