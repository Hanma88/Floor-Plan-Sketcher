// What is drawn over the 3D view, on its own canvas: the outline and handles of the selection, the room around the
// selected box, and what a box being dragged catches on. On screen only: saved images show just the 3D picture.
import { byId, drag, H, P, S, sel, set, tool, W } from '../state.js';
import { fmt, fmtZ } from '../units.js';
import { selBoxes, selList } from '../selection.js';
import { wallU } from '../model/walls.js';
import { computeWallOff, wallBodyWorld } from '../model/topology.js';
import { drawGaps, room, solid, spanOf, tagGaps, TOUCH } from '../step/fit.js';
import { nameIn } from './boxLook.js';
import { boxTag } from '../load/model.js';
import { drawLoad } from '../load/draw.js';
import { DARK, DFONT } from './palette.js';
import { marquee } from './plan.js';
import { ahead3D, eye3D, hidden3D, pick3D, project3D, scale3D, T3 } from './view3d.js';
import { drawDraft, drawWireEnds, drawWiringOver } from '../elec/draw.js';
import { drawMeasures, drawMeasuring } from '../input/measure3d.js';

const R=6;   // a handle's dot
// The corners of side i of a box, in order around it.
const face=(B,i)=>{ const a=i%3, [p,q]=[0,1,2].filter(k=>k!==a); return [[0,0],[1,0],[1,1],[0,1]].map(([u,v])=>{ const c=[0,0,0]; c[a]=B[i]; c[p]=B[p+u*3]; c[q]=B[q+v*3]; return c; }); };
const middle=(B,i)=>{ const c=[0,1,2].map(k=>(B[k]+B[k+3])/2); c[i%3]=B[i]; return c; };
export const around=L=>L.length?[0,1,2,3,4,5].map(i=>Math[i<3?'min':'max'](...L.map(b=>b[i]))):null;
// How many pixels 1" along axis a is at p, next to how long it would be straight across the view (0 to 1).
function slant(p,a){ const q=[...p]; q[a]+=1; const A=project3D(p), B=project3D(q); return A&&B?Math.hypot(B.x-A.x,B.y-A.y)/scale3D(p):0; }
const faces=(B,i)=>{ const e=eye3D()[i%3]; return i<3?e<B[i]:e>B[i]; };   // does this side face the viewer?

// A closed line through points of the plan, without the part of it that is behind you.
function ring(c,L){
  const at=(p,q,t)=>project3D(p.map((v,k)=>v+(q[k]-v)*t)), P=L.map(project3D); c.beginPath();
  if(P.every(Boolean)){ P.forEach((p,k)=>k?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y)); c.closePath(); }
  else L.forEach((p,k)=>{ const q=L[(k+1)%L.length], r=ahead3D(p,q); if(!r) return; const [a,b]=r.map(t=>at(p,q,t)); c.moveTo(a.x,a.y); c.lineTo(b.x,b.y); });
  c.stroke();
}
// The handles of the selected boxes: { kind:'face', i, at, p } for the middle of each side that faces the viewer (one box
// only), and { kind:'lift', … } for the arrow that moves them up and down. at: on screen. Sides seen edge-on have none:
// they can't be dragged from there.
export function handles(){
  const B=selBoxes(), out=[]; if(!B.length || selList().length!==B.length) return out;
  const all=around(B.map(solid)), pts=[0,3].flatMap(i=>face(all,i)).map(project3D).filter(Boolean);   // fewer than 8: you stand right next to it
  const wide=pts.length<8?Infinity:Math.hypot(Math.max(...pts.map(p=>p.x))-Math.min(...pts.map(p=>p.x)),Math.max(...pts.map(p=>p.y))-Math.min(...pts.map(p=>p.y)));
  if(B.length===1 && wide>44) for(let i=0;i<6;i++){ const p=middle(all,i); if(faces(all,i) && slant(p,i%3)>0.2) out.push({kind:'face',i,p,at:project3D(p)}); }
  const top=middle(all,5); if(slant(top,2)>0.2){ const q=project3D(top); out.push({kind:'lift',p:top,at:{x:q.x,y:q.y-34}}); }
  return out;
}
export function handleAt(sp,r=12){ let best=null, d=r; for(const h of handles()){ const e=Math.hypot(h.at.x-sp.x,h.at.y-sp.y); if(e<=d){ d=e; best=h; } } return best; }

function outline(c,B,col,only){   // the sides of a box that can be seen (or just side `only`)
  c.strokeStyle=col; c.lineWidth=only===undefined?1.6:3; c.lineJoin='round';
  for(let i=0;i<6;i++){
    if(only===undefined?!faces(B,i):i!==only) continue;
    ring(c,face(B,i));
  }
}
function openingOutline(c,o){
  const w=byId(S.walls,o.wallId); if(!w||w.invis) return;
  const B=wallBodyWorld(w), {u}=wallU(w), p=(s,z,t)=>[w.a.x+u.x*s,w.a.y+u.y*s,z].map((v,k)=>k<2?v+(k?B.n.y:B.n.x)*(t+((B.p0.x-w.a.x)*B.n.x+(B.p0.y-w.a.y)*B.n.y)):v);
  c.strokeStyle=P.accent; c.lineWidth=2;
  for(const t of [-B.t/2,B.t/2]) ring(c,[p(o.pos,o.sill,t),p(o.pos+o.width,o.sill,t),p(o.pos+o.width,o.head,t),p(o.pos,o.head,t)]);
}
// The distances around the selected box, as in gapsFlat of step/fit.js. None until the 3D view has loaded.
export function gaps3D(c){
  const b=T3&&sel&&sel.type==='box'&&S.settings.showDims&&byId(S.boxes,sel.id), r=b&&room(b), full=b&&solid(b), out=[]; if(!r) return out;
  r.sides.forEach((s,i)=>{
    if(!s || (!s.into && s.d<=TOUCH)) return;
    const a=i%3, dir=i<3?-1:1, p=s.into?[0,1,2].map(k=>{ const [l,h]=spanOf(r.parts,k); return (l+h)/2; }):[...s.p], q=[...p];
    p[a]=s.into?full[i]:r.B[i]; q[a]=s.into?full[i]-dir*s.into:r.B[i]+dir*s.d;
    if(slant(p,a)<0.25) return;   // it points at the viewer: only its label would show, on top of the others
    const A=project3D(p), B=project3D(q); if(A&&B) out.push({i,s,A,B});
  });
  return tagGaps(c,out,handles().flatMap(({kind,at:{x,y}})=>kind==='lift'?[{x,y,r:13},{x,y:y+19,r:6}]:[{x,y,r:8}]));
}
function tag(c,x,y,text){
  c.font=DFONT; const w=c.measureText(text).width+12; c.fillStyle=P.accent; c.beginPath(); c.rect(x-w/2,y-10,w,20); c.fill();
  c.fillStyle=P.handle; c.textAlign='center'; c.textBaseline='middle'; c.fillText(text,x,y+.5);
}
// The names of the boxes, on those big enough to hold one whose middle isn't behind something else.
export function drawNames(c){
  const list=[];
  for(const b of S.boxes){
    const name=boxTag(b); if(!name) continue;
    const B=solid(b), p=[0,3].flatMap(i=>face(B,i)).map(project3D), at=project3D([0,1,2].map(k=>(B[k]+B[k+3])/2)); if(!at||at.x<0||at.y<0||at.x>W||at.y>H) continue;
    const near=p.some(q=>!q), x=near?[0,W]:p.map(q=>q.x), y=near?[0,H]:p.map(q=>q.y), w=Math.max(...x)-Math.min(...x), h=Math.max(...y)-Math.min(...y);   // near: part of it is behind you
    if(w>=30&&h>=15) list.push({b,name,at,w,h});
  }
  for(const {b,name,at,w,h} of list.sort((p,q)=>q.w*q.h-p.w*p.h).slice(0,60)){
    const hit=pick3D(at); if(hit&&hit.item.type==='box'&&hit.item.id===b.id&&!hidden3D(at,hit.p)) nameIn(c,{x:at.x-w/2,y:at.y-h/2,w,h},name,'');
  }
}
export function drawOver(c){
  set.P(DARK); drawNames(c); drawLoad(c); drawWiringOver(c,true); drawMeasures(c,true);
  const list=selList(), boxes=selBoxes(), d=drag&&drag.type.startsWith('3d')&&drag.moved?drag:null;
  computeWallOff();
  for(const b of boxes) outline(c,solid(b),P.accent);
  for(const i of list) if(i.type==='open') openingOutline(c,byId(S.openings,i.id));
  if(d&&d.caught) for(const i of d.caught) outline(c,around(boxes.map(solid)),P.align,i);
  drawGaps(c,gaps3D(c));
  const H=handles();
  for(const h of H){
    const {x,y}=h.at; c.strokeStyle=P.accent; c.fillStyle=P.handle; c.lineWidth=2;
    if(h.kind==='face'){ c.beginPath(); c.arc(x,y,R,0,Math.PI*2); c.fill(); c.stroke(); continue; }
    c.beginPath(); c.moveTo(x,y+11); c.lineTo(x,y+27); c.globalAlpha=.6; c.stroke(); c.globalAlpha=1;
    c.beginPath(); c.arc(x,y,11,0,Math.PI*2); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(x,y-7); c.lineTo(x,y+7); c.moveTo(x-3.5,y-3.5); c.lineTo(x,y-7); c.lineTo(x+3.5,y-3.5); c.moveTo(x-3.5,y+3.5); c.lineTo(x,y+7); c.lineTo(x+3.5,y+3.5); c.stroke();
  }
  drawWireEnds(c); drawDraft(c); if(tool==='dim') drawMeasuring(c);
  if(drag&&drag.type==='3dRect') marquee(c,{x:drag.x0,y:drag.y0},drag);
  // While dragging a handle: the size or height it makes.
  if(d && d.type==='3dSide'){ const b=d.box, h=H.find(k=>k.i===d.i); if(h) tag(c,h.at.x,h.at.y-20,[`Width ${fmt(b.w)}`,`Depth ${fmt(b.d)}`,d.i===2?`Bottom ${fmtZ(b.z0)}`:`Top ${fmtZ(b.z1)}`][d.i%3]); }
  if(d && d.type==='3dLift' && boxes.length){ const h=H.find(k=>k.kind==='lift'); if(h) tag(c,h.at.x,h.at.y-24,`Bottom ${fmtZ(Math.min(...boxes.map(b=>b.z0)))}`); }
}
