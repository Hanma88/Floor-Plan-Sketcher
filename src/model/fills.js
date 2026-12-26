// Fill bucket: whole-room fills and single grid-square fills.
import { S, uid } from '../state.js';
import { G } from '../viewport.js';
import { faceAt } from './topology.js';

export function cellAt(wp){ const g=G(); return {x:Math.floor(wp.x/g)*g,y:Math.floor(wp.y/g)*g,w:g}; }
export function findCell(c){ return S.fills.find(f=>f.kind==='cell'&&Math.abs(f.x-c.x)<1e-6&&Math.abs(f.y-c.y)<1e-6&&Math.abs(f.w-c.w)<1e-6); }
export function paintCell(wp){
  const col=S.settings.fillColor, c=cellAt(wp), ex=findCell(c);
  if(col==='none'){
    const hit=S.fills.filter(f=>f.kind==='cell'&&wp.x>=f.x&&wp.x<f.x+f.w&&wp.y>=f.y&&wp.y<f.y+f.w);
    if(!hit.length) return false; S.fills=S.fills.filter(f=>!hit.includes(f)); return true;
  }
  if(ex){ if(ex.color===col) return false; ex.color=col; return true; }
  S.fills.push({id:uid(),kind:'cell',x:c.x,y:c.y,w:c.w,color:col}); return true;
}
export function paintAt(wp){
  const col=S.settings.fillColor, face=S.settings.fillMode==='area'?faceAt(wp):null;
  if(!face) return {changed:paintCell(wp),cell:true};
  const old=S.fills.find(f=>f.kind==='region'&&faceAt(f)===face);
  if(col==='none'){ let ch=false; if(old){S.fills=S.fills.filter(f=>f!==old); ch=true;} if(paintCell(wp)) ch=true; return {changed:ch,cell:false}; }
  if(old){ if(old.color===col) return {changed:false}; old.color=col; return {changed:true}; }
  S.fills.push({id:uid(),kind:'region',x:wp.x,y:wp.y,color:col}); return {changed:true,cell:false};
}
