// The settings in the Layout panel (ui/drops.js): the grid, the walls and how measurements show. The colors and sizes of the Fill and
// Text tools have a box of their own (toolBox.js).
import { mode, S } from '../state.js';
import { $ } from '../dom.js';
import { fmt, LONGEST, TOO_LONG } from '../units.js';
import { save } from '../history.js';
import { draw } from '../render/draw.js';
import { build3D } from '../render/view3d.js';
import { refreshHover } from '../input/tools.js';
import { bindLenInput, renderPanel } from './panel.js';
import { toast } from './feedback.js';
import { syncToolBox } from './toolBox.js';

export function syncSettingsUI(){
  const s=S.settings;
  $('#sGrid').value=s.grid; $('#sGridUnit').value=s.gridUnit; $('#sSnap').checked=s.snap; $('#sShowGrid').checked=s.showGrid;
  $('#sAngle').value=s.angle; $('#sThick').value=s.thick; $('#sFmt').value=s.fmt; $('#sPrec').value=String(s.prec); $('#sDims').checked=s.showDims;
  $('#sHeight').value=fmt(s.wallHeight||96); $('#sSee').checked=!!s.seeThrough;
  $('#sAlign').value=s.wallAlign||'inside'; syncToolBox();
}
export function bindSetting(id,key,conv){
  $(id).addEventListener('change',e=>{
    const el=e.target, val=el.type==='checkbox'?el.checked:conv?conv(el.value):el.value;
    if(val===null||val===undefined||(typeof val==='number'&&!(val>0&&val<=LONGEST))){ if(val>LONGEST) toast(TOO_LONG); syncSettingsUI(); return; }
    S.settings[key]=val; save(); renderPanel(); refreshHover(); if(mode==='3d') build3D(false); draw();
  });
}
export function initSettings(){
  bindSetting('#sGrid','grid',v=>parseFloat(v));
  bindSetting('#sGridUnit','gridUnit');
  bindSetting('#sSnap','snap');
  bindSetting('#sShowGrid','showGrid');
  bindSetting('#sAngle','angle');
  bindSetting('#sThick','thick',v=>parseFloat(v));
  bindSetting('#sFmt','fmt');
  bindSetting('#sPrec','prec',v=>parseFloat(v));
  bindSetting('#sDims','showDims');
  bindSetting('#sAlign','wallAlign');
  bindSetting('#sSee','seeThrough');
  bindLenInput($('#sHeight'),()=>S.settings.wallHeight||96,v=>{ S.settings.wallHeight=v; });
}
