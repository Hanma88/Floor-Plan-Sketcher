// Floating text boxes: typed wall length while drawing, and the text label editor.
import { H, mouse, S, set, shift, snapInfo, uid, viewTag, W, wallStart } from '../state.js';
import { $ } from '../dom.js';
import { clamp } from '../geom.js';
import { noLen, parseLen } from '../units.js';
import { after, snapshot } from '../history.js';
import { setSel } from '../selection.js';
import { addWall } from '../model/walls.js';
import { draw } from '../render/draw.js';
import { refreshHover } from './tools.js';
import { toast } from '../ui/feedback.js';
import { textColor } from '../ui/toolBox.js';
import { renderPanel } from '../ui/panel.js';

export function placeBox(box,sp){
  box.style.display='block';
  box.style.left=clamp(sp.x+14,4,W-box.offsetWidth-4)+'px';
  box.style.top=clamp(sp.y+14,4,H-box.offsetHeight-4)+'px';
}
export function hideBox(box,commit){
  if(box.style.display!=='block') return;
  const fn=box._commit; box._commit=null; box.style.display='none'; box.blur();
  if(commit && fn) fn();
}
export function openLenBox(initial){
  const box=$('#lenBox'); box.value=initial||''; placeBox(box,{x:mouse.sx,y:mouse.sy});
  box.focus(); box.setSelectionRange(box.value.length,box.value.length);
}
export function openLabelBox(sp,wp,existing){
  const box=$('#labelBox'), tag=viewTag();
  hideBox(box,true);
  box.value=existing?existing.text:'';
  placeBox(box,{x:sp.x-80,y:sp.y-30});
  box._commit=()=>{
    const t=box.value.trim();
    if(existing){ if(t && t!==existing.text){snapshot(); existing.text=t; after();} }
    else if(t){ snapshot(); const st=S.settings, l={id:uid(),x:wp.x,y:wp.y,text:t,size:st.textSize,color:textColor(),...tag}; S.labels.push(l); setSel([{type:'label',id:l.id}]); after(); }
  };
  setTimeout(()=>box.focus(),0);
}
export function initFloating(){
  $('#lenBox').addEventListener('keydown',e=>{
    const box=e.target;
    if(e.key==='Escape'){ hideBox(box); return; }
    if(e.key!=='Enter') return;
    const L=parseLen(box.value);
    if(!(L>0) || !wallStart){ toast(noLen(box.value,'Could not read that length. Try 12\'6" or 150"')); return; }
    const target=snapInfo&&snapInfo.p?snapInfo.p:mouse.w;
    let dx=target.x-wallStart.x, dy=target.y-wallStart.y, d=Math.hypot(dx,dy);
    let u=d>1e-6?{x:dx/d,y:dy/d}:{x:1,y:0};
    if(S.settings.angle!=='free' && !shift){
      const step=S.settings.angle==='90'?Math.PI/2:Math.PI/4, ang=Math.round(Math.atan2(u.y,u.x)/step)*step;
      u={x:Math.round(Math.cos(ang)*1e9)/1e9,y:Math.round(Math.sin(ang)*1e9)/1e9};
    }
    const p={x:wallStart.x+u.x*L,y:wallStart.y+u.y*L};
    addWall(wallStart,p); set.wallStart(p);
    hideBox(box); refreshHover(); renderPanel(); draw();
  });
  $('#lenBox').addEventListener('blur',e=>hideBox(e.target));
  $('#labelBox').addEventListener('keydown',e=>{
    if(e.key==='Enter') hideBox(e.target,true);
    else if(e.key==='Escape') hideBox(e.target,false);
  });
  $('#labelBox').addEventListener('blur',e=>hideBox(e.target,true));
}
