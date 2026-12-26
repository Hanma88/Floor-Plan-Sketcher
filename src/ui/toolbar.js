// Toolbar buttons.
import { H, mode, W } from '../state.js';
import { $ } from '../dom.js';
import { redo, undo } from '../history.js';
import { fit, setMode, zoomAt } from '../viewport.js';
import { T3, zoom3D } from '../render/view3d.js';
import { setTool } from '../input/tools.js';

export function initToolbar(){
  document.querySelectorAll('#tools button').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
  $('#undoBtn').onclick=undo; $('#redoBtn').onclick=redo;
  $('#zoomIn').onclick=()=>{ if(mode==='3d'){ if(T3) zoom3D(1/1.25); } else zoomAt({x:W/2,y:H/2},1.25); };
  $('#zoomOut').onclick=()=>{ if(mode==='3d'){ if(T3) zoom3D(1.25); } else zoomAt({x:W/2,y:H/2},0.8); };
  document.querySelectorAll('#views button').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
  $('#fitBtn').onclick=fit;
  $('#setBtn').onclick=()=>$('#side').classList.toggle('open');
}
