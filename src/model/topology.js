// Derived wall geometry: which side is outside (autoSides), closed rooms (getFaces),
// where each wall's thickness sits, and measurement-line geometry.
import { S } from '../state.js';
import { clamp, dist, pip, polyArea, rayHit, segParams } from '../geom.js';
import { toS } from '../viewport.js';

export let sideCache={key:'',map:null}, faceCache={key:'',faces:[]};
export const wallsKey=()=>S.walls.map(w=>w.id+':'+w.a.x+','+w.a.y+','+w.b.x+','+w.b.y+','+w.t).join('|');
export function autoSides(){
  const key=wallsKey(); if(sideCache.map && sideCache.key===key) return sideCache.map;
  const C=wallCenter(), map=new Map(), dirs=[];
  for(let k=0;k<16;k++){ const a=k*Math.PI/8+0.013; dirs.push({x:Math.cos(a),y:Math.sin(a)}); }
  const escapes=p=>dirs.some(u=>!S.walls.some(w=>{const h=rayHit(p,u,w.a,w.b); return h&&h.L>1e-6;}));
  for(const w of S.walls){
    const L=dist(w.a,w.b); if(L<1e-6) continue;
    const n={x:-(w.b.y-w.a.y)/L,y:(w.b.x-w.a.x)/L}, mid={x:(w.a.x+w.b.x)/2,y:(w.a.y+w.b.y)/2}, o=Math.min(0.25,L*0.05);
    const eA=escapes({x:mid.x+n.x*o,y:mid.y+n.y*o}), eB=escapes({x:mid.x-n.x*o,y:mid.y-n.y*o});
    const fb=Math.sign(n.x*(mid.x-C.x)+n.y*(mid.y-C.y))||1;
    map.set(w.id, eA&&!eB?{s:1,kind:'ext'} : eB&&!eA?{s:-1,kind:'ext'} : {s:fb,kind:eA?'open':'int'});
  }
  sideCache={key,map}; return map;
}
export function getFaces(){
  const key=wallsKey(); if(faceCache.key===key) return faceCache.faces;
  const segs=S.walls.map(w=>[w.a,w.b]).filter(g=>dist(g[0],g[1])>1e-6), cuts=segs.map(()=>[0,1]);
  for(let i=0;i<segs.length;i++) for(let j=i+1;j<segs.length;j++){ const r=segParams(segs[i][0],segs[i][1],segs[j][0],segs[j][1]); if(r){cuts[i].push(r.t); cuts[j].push(r.u);} }
  const nodes=new Map();
  const nid=p=>{ const k=Math.round(p.x*1000)+','+Math.round(p.y*1000); if(!nodes.has(k)) nodes.set(k,{p:{x:p.x,y:p.y},nb:new Set()}); return k; };
  segs.forEach((g,i)=>{
    const ts=cuts[i].map(t=>clamp(t,0,1)).sort((a,b)=>a-b);
    for(let k=0;k+1<ts.length;k++){
      const lp=t=>({x:g[0].x+(g[1].x-g[0].x)*t,y:g[0].y+(g[1].y-g[0].y)*t});
      const a=nid(lp(ts[k])), b=nid(lp(ts[k+1]));
      if(a!==b){ nodes.get(a).nb.add(b); nodes.get(b).nb.add(a); }
    }
  });
  for(const n of nodes.values()) n.list=[...n.nb].sort((x,y)=>{const A=nodes.get(x).p,B=nodes.get(y).p; return Math.atan2(A.y-n.p.y,A.x-n.p.x)-Math.atan2(B.y-n.p.y,B.x-n.p.x);});
  const used=new Set(), faces=[];
  for(const [k,n] of nodes) for(const m of n.list){
    if(used.has(k+'>'+m)) continue;
    const poly=[]; let a=k,b=m,guard=0;
    while(!used.has(a+'>'+b) && guard++<20000){
      used.add(a+'>'+b); poly.push(nodes.get(a).p);
      const lst=nodes.get(b).list, idx=lst.indexOf(a), c=lst[(idx-1+lst.length)%lst.length];
      a=b; b=c;
    }
    if(poly.length>=3) faces.push({poly,area:Math.abs(polyArea(poly))});
  }
  faceCache={key,faces}; return faces;
}
export function faceAt(p){ let best=null; for(const f of getFaces()){ if(f.area<1e-6) continue; if(pip(p,f.poly) && (!best||f.area<best.area)) best=f; } return best; }
// How far each wall's body is shifted off its line (world inches, along the wall's left normal).
// "Inside" mode: the drawn line is the wall's outer face and the thickness goes inward,
// so outer corners land exactly on the grid points. Walls between two rooms stay centered.
export let wallOff=new Map();
export function computeWallOff(){
  const sides=autoSides(), inside=S.settings.wallAlign!=='center', m=new Map();
  for(const w of S.walls){
    const sd=sides.get(w.id); let c=0;
    if(inside && sd && sd.kind!=='int'){ c=-sd.s*(w.t||0)/2; if(w.tflip) c=-c; }
    m.set(w.id,c);
  }
  wallOff=m; return m;
}
export function buildNodeT(){
  const m=new Map(), nk=q=>Math.round(q.x*1000)+','+Math.round(q.y*1000);
  for(const wl of S.walls) for(const q of [wl.a,wl.b]){ const k=nk(q); const e=m.get(k)||[]; e.push(wl); m.set(k,e); }
  return m;
}
export function wallBodyWorld(w,nodeT){
  const L=dist(w.a,w.b)||1, u={x:(w.b.x-w.a.x)/L,y:(w.b.y-w.a.y)/L}, n={x:-u.y,y:u.x}, c=wallOff.get(w.id)||0;
  let ea=0, eb=0;
  if(c===0 && nodeT){
    const nk=q=>Math.round(q.x*1000)+','+Math.round(q.y*1000);
    const ext=q=>{ let mx=0; for(const o of nodeT.get(nk(q))||[]) if(o!==w && (wallOff.get(o.id)||0)===0) mx=Math.max(mx,o.t||0); return mx/2; };
    ea=ext(w.a); eb=ext(w.b);
  }
  return {L,u,n,c,t:w.t||0,ea,eb,p0:{x:w.a.x-u.x*ea+n.x*c,y:w.a.y-u.y*ea+n.y*c},p1:{x:w.b.x+u.x*eb+n.x*c,y:w.b.y+u.y*eb+n.y*c}};
}
export function wallBodySeg(w,v,nodeT){
  const B=wallBodyWorld(w,nodeT);
  return [toS(B.p0,v),toS(B.p1,v)];
}
export function wallCenter(){
  let b=null;
  for(const w of S.walls) for(const p of [w.a,w.b]){ if(!b) b={x0:p.x,x1:p.x,y0:p.y,y1:p.y}; else {b.x0=Math.min(b.x0,p.x);b.x1=Math.max(b.x1,p.x);b.y0=Math.min(b.y0,p.y);b.y1=Math.max(b.y1,p.y);} }
  return b?{x:(b.x0+b.x1)/2,y:(b.y0+b.y1)/2}:{x:0,y:0};
}
export function dimWorld(d){
  const L=dist(d.a,d.b)||1, u={x:(d.b.x-d.a.x)/L,y:(d.b.y-d.a.y)/L}, n={x:-u.y,y:u.x};
  return {u,n,A:{x:d.a.x+n.x*d.off,y:d.a.y+n.y*d.off},B:{x:d.b.x+n.x*d.off,y:d.b.y+n.y*d.off}};
}
export function dimOff(a,b,p){
  const L=dist(a,b)||1, n={x:-(b.y-a.y)/L,y:(b.x-a.x)/L};
  return (p.x-a.x)*n.x+(p.y-a.y)*n.y;
}
