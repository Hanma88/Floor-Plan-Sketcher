// Door and window geometry along their wall.
import { byId, S } from '../state.js';
import { clamp } from '../geom.js';
import { toS } from '../viewport.js';
import { gridLine } from '../snap.js';
import { wallU } from './walls.js';
import { wallOff } from './topology.js';

export function openingMid(o){ const w=byId(S.walls,o.wallId); if(!w) return null; const {u}=wallU(w), m=o.pos+o.width/2; return {x:w.a.x+u.x*m,y:w.a.y+u.y*m}; }
export function openingSegScreen(o,v){
  const w=byId(S.walls,o.wallId); if(!w) return null;
  const {L,u}=wallU(w), n={x:-u.y,y:u.x}, c=wallOff.get(w.id)||0;
  const s0=clamp(o.pos,0,L), s1=clamp(o.pos+o.width,0,L); if(s1-s0<1e-6) return null;
  const A=toS({x:w.a.x+u.x*s0+n.x*c,y:w.a.y+u.y*s0+n.y*c},v), B=toS({x:w.a.x+u.x*s1+n.x*c,y:w.a.y+u.y*s1+n.y*c},v);
  return {A,B,n,w,c,tp:Math.max(1.5,(w.t||0)*v.scale)};
}
// Where an opening of this width starts along its wall, with either edge pulled lightly onto a grid line.
export function snapPos(w,pos,width){
  const {u}=wallU(w), ax=Math.abs(u.x)>=Math.abs(u.y)?'x':'y', at=s=>w.a[ax]+u[ax]*s;
  let best=pos, bd=Infinity;
  for(const s of [pos,pos+width]){ const n=gridLine(at(s)); if(n===null) continue; const d=(n-at(s))/u[ax]; if(Math.abs(d)<bd){ bd=Math.abs(d); best=pos+d; } }
  return best;
}
