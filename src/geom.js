// Pure 2D math (no state).

export const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export const same=(a,b)=>dist(a,b)<1e-3;
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function segSeg(p1,p2,p3,p4){
  const o=(a,b,c)=>Math.sign((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x));
  const on=(a,b,c)=>Math.min(a.x,b.x)-1e-9<=c.x&&c.x<=Math.max(a.x,b.x)+1e-9&&Math.min(a.y,b.y)-1e-9<=c.y&&c.y<=Math.max(a.y,b.y)+1e-9;
  const d1=o(p3,p4,p1),d2=o(p3,p4,p2),d3=o(p1,p2,p3),d4=o(p1,p2,p4);
  if(d1!==d2&&d3!==d4) return true;
  return (d1===0&&on(p3,p4,p1))||(d2===0&&on(p3,p4,p2))||(d3===0&&on(p1,p2,p3))||(d4===0&&on(p1,p2,p4));
}
export function proj(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,L2=dx*dx+dy*dy;
  if(!L2) return {t:0,d:dist(p,a),q:{x:a.x,y:a.y}};
  const t=((p.x-a.x)*dx+(p.y-a.y)*dy)/L2, tc=clamp(t,0,1);
  const q={x:a.x+dx*tc,y:a.y+dy*tc};
  return {t,d:dist(p,q),q};
}
export function rayHit(o,u,a,b){
  const ex=b.x-a.x,ey=b.y-a.y,den=u.x*ey-u.y*ex;
  if(Math.abs(den)<1e-12) return null;
  const wx=a.x-o.x,wy=a.y-o.y;
  const L=(wx*ey-wy*ex)/den, t=(wx*u.y-wy*u.x)/den;
  if(t<-1e-9||t>1+1e-9) return null;
  return {L,p:{x:o.x+u.x*L,y:o.y+u.y*L}};
}
export function segParams(p,q,r,s2){
  const ex=q.x-p.x,ey=q.y-p.y,fx=s2.x-r.x,fy=s2.y-r.y,den=ex*fy-ey*fx;
  if(Math.abs(den)<1e-12) return null;
  const wx=r.x-p.x,wy=r.y-p.y,t=(wx*fy-wy*fx)/den,u=(wx*ey-wy*ex)/den,e=1e-9;
  if(t<-e||t>1+e||u<-e||u>1+e) return null;
  return {t,u};
}
export function polyArea(poly){ let a=0; for(let i=0,j=poly.length-1;i<poly.length;j=i++) a+=(poly[j].x*poly[i].y-poly[i].x*poly[j].y); return a/2; }
export function pip(p,poly){ let ins=false; for(let i=0,j=poly.length-1;i<poly.length;j=i++){ const a=poly[i],b=poly[j]; if(((a.y>p.y)!==(b.y>p.y)) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) ins=!ins; } return ins; }
