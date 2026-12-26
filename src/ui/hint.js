// Bottom hint text and the scale tag.
import { boxDraft, dimDraft, lineTool, mode, multi, picking, picks, placing, S, snapInfo, tool, wallStart } from '../state.js';
import { $ } from '../dom.js';
import { dist } from '../geom.js';
import { fmt, fracIn } from '../units.js';
import { isLevel, SIDES, sideName } from '../sides.js';
import { newDepth } from '../input/elevInput.js';
import { wayName } from '../input/ways.js';
import { gapHint, gapsShown } from '../input/gaps.js';
import { wiringHint } from '../elec/panel.js';
import { selList } from '../selection.js';
import { close3D, inside3D, T3 } from '../render/view3d.js';
import { pickedName } from '../step/parts.js';
import { esc } from './feedback.js';
import { axleHint } from '../load/axles.js';

export function updateHint(){
  let h=''; const type=tool==='select'&&gapsShown()?'click a distance to type another · ':'';
  if(tool==='wall'){
    if(!wallStart) h='<b>Wall</b>: click to start a wall. Hold Shift for any angle.';
    else { const L=snapInfo&&snapInfo.p?fmt(dist(wallStart,snapInfo.p)):''; h=`<b>${L}</b> &nbsp;Click the next corner, or type a length + Enter. Esc / right-click / same point twice to finish.`; }
  } else if(tool==='dim'){
    const way=wayName(); h=!dimDraft?`<b>Measure${way&&' '+way}</b>: click the first point.`:dimDraft.b?'Move to set where the measurement line sits, then click.':way?`Click what it should reach. The line goes only ${way}.`:'Click the second point.';
  } else if(tool==='label') h='<b>Text</b>: click where the text should go, type, then press Enter.';
  else if(tool==='fill') h=S.settings.fillMode==='area'?'<b>Fill</b>: click inside a closed room to color it, or on open grid to color one square (drag to paint more).':'<b>Fill</b>: click or drag to color single squares.';
  else if(tool==='select') h=(multi.length>1?`<b>${multi.length} selected</b> · `:'')+'<b>Select</b>: click to pick, or drag a box around things · '+type+'right-click something for more · press &amp; hold an item to add it · press &amp; hold empty space, then drag, to move the view';
  else h='<b>Pan</b>: drag to move around. Wheel or +/− to zoom.';
  $('#hint').innerHTML=h;
  if(tool==='box') h=boxDraft&&boxDraft.click?'Click the opposite corner.':'<b>Box</b>: drag a rectangle (or click two corners). Then set its width, depth, bottom and top heights in the panel.';
  if(tool==='box' && mode!=='plan' && !(boxDraft&&boxDraft.click)) h=`<b>Box</b>: drag a rectangle (or click two corners). It will be ${{box:'as deep as the selected box, in the same place',section:'2 feet deep, where this view slices the model',middle:'2 feet deep, in the middle of the plan',
    same:'as high and as tall as the selected box',top:'on top of what is there',bottom:'under what is there',floor:'on the floor, 3 feet tall'}[newDepth().from]}${isLevel(mode)?'. Then set its heights in the panel':''}.`;
  if(tool==='door'||tool==='window') h=`<b>${tool==='door'?'Door':'Window'}</b>: click on a wall to add a ${tool}. Then drag it or type its sizes in the panel.`;
  const around='hold the right mouse button to look around', keys='W A S D or arrow keys to fly, Space up, Ctrl down';
  if(mode==='3d') h=(multi.length>1?`<b>${multi.length} selected</b> · `:'')+(picks.units.length?`<b>${esc(pickedName())}</b>: Del deletes, T makes transparent or solid again · click the same spot again for what is behind it · Shift+click adds more · Esc lets go`
    :'<b>3D view</b>: '+(selList().length?`drag a box to move it, its dots to resize it, or the arrow to raise it · ${type}right-click it for more · Alt+arrow keys move it a little · ${around} · ${keys}`
    :close3D()?`${around} · ${inside3D()?keys.replace('fly','walk'):keys}, Shift for faster · click to select · Fit to get back out`
    :T3&&T3.lost?`${around} until you see the plan again, or click Fit · ${keys}`
    :`${around} · ${keys} · wheel to zoom · click to select · drag a box to move it, or drag around things to select them`));
  else if(mode!=='plan' && tool==='select') h=(multi.length>1?`<b>${multi.length} selected</b> · `:'')+`<b>${sideName(mode)} view</b>: ${isLevel(mode)?'drag a box to move it, or its edges to resize':`drag a box, door or window to move it, or its edges to resize · drag a wall's top to change its height`} · ${type}right-click something for more · drag a box around things to select them · press &amp; hold empty space, then drag, to move the view`;
  const way=mode==='3d'&&tool==='dim'?wayName():'';
  if(mode==='3d' && tool==='dim') h=!dimDraft?`<b>Measure${way&&' '+way}</b>: click the first point. It catches on corners and edges, Alt+click puts it anywhere · hold the right mouse button to look around · Esc when you are done`
    :`${way?`Click what it should reach. The line goes only ${way}, so it can also end in the air`:'Click the second point, or the same spot again for the distance straight across'} · hold the right mouse button to look around · Esc to start over`;
  if(tool==='select') h=gapHint()||h;
  if(picking==='floor') h='<b>Set the floor</b>: click the floor you stand on in the model. All heights are then measured from it. Esc to cancel.';
  if(picking==='axles') h=axleHint();
  if(placing) h='<b>Place at a distance</b>: '+(placing.open?'type how far it should be from the pink line, then press Enter. Esc to cancel.':`click what to measure from: a wall, a box${S.underlay?', an edge of the model':''}${SIDES.includes(mode)?', the floor':''}. Esc to cancel.`);
  if(lineTool()) h=wiringHint();
  $('#hint').innerHTML=h;
  const g=S.settings, gs=g.showGrid?`1 square = ${fracIn(g.grid)} ${g.gridUnit}`:'Grid hidden';
  $('#scaleTag').textContent=mode==='plan'?gs:mode==='3d'?'3D view':`${sideName(mode)} view · ${gs}`;
}
