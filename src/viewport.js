// Pan and zoom: world <-> screen transforms, zoom, fit, resize, and switching between Plan, side views and 3D.
import { arrOf, byId, DPR, gaps, H, here, lpTimer, mode, mouse, pile, S, set, tool, view, viewStore, W, wiring } from './state.js';
import { $, canvas, wrap } from './dom.js';
import { clamp } from './geom.js';
import { bounds } from './model/walls.js';
import { draw } from './render/draw.js';
import { elevBounds } from './render/elevation.js';
import { build3D, hide3D, render3D, show3D, T3 } from './render/view3d.js';
import { LEVEL_TOOLS, refreshHover, setTool, SIDE_TOOLS, TOOLS_3D } from './input/tools.js';
import { isLevel } from './sides.js';
import { selList, setSel } from './selection.js';
import { hideBox } from './input/floating.js';
import { closeGap } from './input/gaps.js';
import { dropParts } from './step/parts.js';
import { renderPanel } from './ui/panel.js';

export const G=()=>Math.max(0.01,S.settings.grid*(S.settings.gridUnit==='ft'?12:1));
export const toS=(p,v=view)=>({x:p.x*v.scale+v.ox,y:p.y*v.scale+v.oy});
export const toW=p=>({x:(p.x-view.ox)/view.scale,y:(p.y-view.oy)/view.scale});
export function zoomAt(sp,f){
  const w=toW(sp);
  view.scale=clamp(view.scale*f,0.05,80);
  view.ox=sp.x-w.x*view.scale; view.oy=sp.y-w.y*view.scale;
  mouse.w=toW({x:mouse.sx,y:mouse.sy}); refreshHover(); draw();
}
export function fit(){
  if(mode==='3d'){ if(T3){ build3D(true); render3D(); } return; }
  const b=mode==='plan'?bounds():elevBounds();
  if(!b){ view.scale=Math.min(W,H)/(40*12)||1.5; view.ox=W*0.12; view.oy=H*0.12; draw(); return; }
  const bw=Math.max(b.maxX-b.minX,24), bh=Math.max(b.maxY-b.minY,24), m=90;
  view.scale=clamp(Math.min((W-m*2)/bw,(H-m*2)/bh),0.05,80);
  view.ox=W/2-(b.minX+b.maxX)/2*view.scale; view.oy=H/2-(b.minY+b.maxY)/2*view.scale;
  draw();
}
// The model's height changed by dz (the floor moved, or that was undone): shift the side views with it, so
// the model stays where it is on screen. (Top and Bottom look along it, and show the same.)
export function followModel(dz){ if(!dz) return; for(const m of ['front','back','left','right']){ const v=m===mode?view:viewStore[m]; if(v) v.oy+=dz*v.scale; } }
export function setMode(m){
  if(m===mode) return;
  viewStore[mode]={...view};
  hideBox($('#lenBox')); hideBox($('#distBox')); hideBox($('#labelBox'),true); closeGap(); gaps.over=null;
  set.wallStart(null); set.dimDraft(null); set.boxDraft(null); set.drag(null); set.snapInfo(null); set.picking(null); set.placing(null); dropParts(); clearTimeout(lpTimer);
  wiring.over=wiring.sp=null;   // a wire or pipe being drawn goes on in the next view
  pile.ids=[]; pile.pick=null;
  set.mode(m);
  // Measurements and text of another view can't be seen here, so they don't stay selected.
  setSel(selList().filter(i=>(i.type!=='dim'&&i.type!=='label')||here(byId(arrOf(i.type),i.id))));
  document.querySelectorAll('#views button').forEach(b=>b.classList.toggle('active',b.dataset.mode===m));
  const allowed=m==='plan'?null:m==='3d'?TOOLS_3D:isLevel(m)?LEVEL_TOOLS:SIDE_TOOLS;
  document.querySelectorAll('#tools button').forEach(b=>b.disabled=!!allowed && !allowed.includes(b.dataset.tool));
  $('#tools button[data-tool="dim"] kbd').textContent=m==='3d'?'M':'D';   // in 3D the D key flies
  if(m==='3d'){ canvas.style.display='none'; show3D(); }
  else {
    canvas.style.display='block'; hide3D();
    if(allowed && !allowed.includes(tool)){ set.mode('plan'); setTool('select'); set.mode(m); }
    if(viewStore[m]) set.view({...viewStore[m]}); else fit();
  }
  renderPanel(); draw();
}
export function resize(){
  set.DPR(window.devicePixelRatio||1);
  const r=wrap.getBoundingClientRect(); set.W(Math.max(1,r.width)); set.H(Math.max(1,r.height));
  canvas.width=Math.round(W*DPR); canvas.height=Math.round(H*DPR);
  if(T3){ T3.renderer.setSize(W,H,false); T3.camera.aspect=W/H; T3.camera.updateProjectionMatrix(); }
  draw();
}
