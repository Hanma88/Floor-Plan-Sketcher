// Top-level draw, the plan / side-view dispatcher, the grid, and architectural dimension lines.
import { DPR, H, mode, P, view, W } from '../state.js';
import { ctx } from '../dom.js';
import { dist } from '../geom.js';
import { G } from '../viewport.js';
import { DFONT } from './palette.js';
import { renderPlan } from './plan.js';
import { renderElev } from './elevation.js';
import { render3D } from './view3d.js';
import { updateHint } from '../ui/hint.js';

export function draw(){
  ctx.setTransform(DPR,0,0,DPR,0,0);
  if(mode==='3d'){ render3D(); updateHint(); return; }
  render(ctx,W,H,view,true);
  updateHint();
}
const LINES=1e5;   // far more than fit on any screen or paper
export function drawGrid(c,w,h,v){
  const g=G();
  let M=(g<12 && Math.abs(12/g-Math.round(12/g))<1e-9)?Math.round(12/g):5;
  let k=1; while(g*k*v.scale<7) k*=2;
  const minor=g*k, major=g*M;
  const lines=(step,col)=>{
    c.strokeStyle=col; c.lineWidth=1; c.beginPath();
    const x0=Math.floor((-v.ox/v.scale)/step), x1=Math.ceil(((w-v.ox)/v.scale)/step);
    for(let k=0;k<=x1-x0&&k<LINES;k++){const sx=Math.round((x0+k)*step*v.scale+v.ox)+0.5; c.moveTo(sx,0); c.lineTo(sx,h);}
    const y0=Math.floor((-v.oy/v.scale)/step), y1=Math.ceil(((h-v.oy)/v.scale)/step);
    for(let k=0;k<=y1-y0&&k<LINES;k++){const sy=Math.round((y0+k)*step*v.scale+v.oy)+0.5; c.moveTo(0,sy); c.lineTo(w,sy);}
    c.stroke();
  };
  lines(minor,P.grid);
  if(major>minor && major*v.scale>=14) lines(major,P.gridMajor);
}
export function dimLine(c,a,b,n,ext0,off,txt,col){
  const L=dist(a,b); if(L<2) return;
  const u={x:(b.x-a.x)/L,y:(b.y-a.y)/L};
  const A={x:a.x+n.x*off,y:a.y+n.y*off}, B={x:b.x+n.x*off,y:b.y+n.y*off};
  c.save();
  c.strokeStyle=col; c.lineWidth=1; c.lineCap='butt';
  c.beginPath();
  if(off-ext0>1){
    c.moveTo(a.x+n.x*ext0,a.y+n.y*ext0); c.lineTo(A.x+n.x*4,A.y+n.y*4);
    c.moveTo(b.x+n.x*ext0,b.y+n.y*ext0); c.lineTo(B.x+n.x*4,B.y+n.y*4);
  }
  c.moveTo(A.x-u.x*4,A.y-u.y*4); c.lineTo(B.x+u.x*4,B.y+u.y*4);
  c.stroke();
  c.lineWidth=1.6;
  const d={x:(u.x+n.x)*0.7071,y:(u.y+n.y)*0.7071};
  c.beginPath();
  for(const P of [A,B]){c.moveTo(P.x-d.x*4.5,P.y-d.y*4.5); c.lineTo(P.x+d.x*4.5,P.y+d.y*4.5);}
  c.stroke();
  let ang=Math.atan2(u.y,u.x);
  if(ang>=Math.PI/2-1e-6) ang-=Math.PI;
  if(ang<-Math.PI/2-1e-6) ang+=Math.PI;
  c.translate((A.x+B.x)/2,(A.y+B.y)/2); c.rotate(ang);
  c.font=DFONT; const tw=c.measureText(txt).width;
  c.fillStyle=P.bg; c.fillRect(-tw/2-3,-8,tw+6,16);
  c.fillStyle=col; c.textAlign='center'; c.textBaseline='middle'; c.fillText(txt,0,0.5);
  c.restore();
}
export function render(c,w,h,v,live){ if(mode==='plan'||mode==='3d') renderPlan(c,w,h,v,live); else renderElev(c,w,h,v,live); }
