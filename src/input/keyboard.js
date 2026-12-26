// Keyboard shortcuts.
import { boxDraft, byId, dimDraft, here, lineTool, mode, picking, picks, placing, S, set, shift, space, tool, wallStart, wiring } from '../state.js';
import { $, canvas } from '../dom.js';
import { redo, undo } from '../history.js';
import { deleteSel, flipSel, selList, setSel, toggleVis } from '../selection.js';
import { draw } from '../render/draw.js';
import { endChain, nextBox, refreshHover, setTool } from './tools.js';
import { openLenBox } from './floating.js';
import { duplicate } from './clipboard.js';
import { nudge } from './move.js';
import { altUsed } from './edit3d.js';
import { dropMeasure } from './measure3d.js';
import { nextWay } from './ways.js';
import { flyDown, flyStop, flyUp } from './fly3d.js';
import { startPlace } from './place.js';
import { clearParts, dropParts, removeParts } from '../step/parts.js';
import { closeModal } from '../ui/feedback.js';
import { renderPanel } from '../ui/panel.js';
import { backWire, endWire, escWiring, nextHere } from '../elec/tool.js';
import { devicesShown, linesShown, typeOf, zonesHere } from '../elec/model.js';

export function initKeyboard(){
  window.addEventListener('keydown',e=>{
    if(e.key==='Shift' && !shift){ set.shift(true); refreshHover(); draw(); }
    const tag=(e.target.tagName||'').toLowerCase(), kind=e.target.type, tick=tag==='input'&&(kind==='checkbox'?e.key!==' ':kind==='range'&&/^(Key|Space|Control)/.test(e.code));   // these have no use for most of the keys that fly
    if((tag==='input'&&!tick)||tag==='textarea'||tag==='select') return;
    if($('#modal').style.display==='flex'){ if(e.key==='Escape'){ if($('#modal').classList.contains('busy')) $('#modalBox #mClose')?.click(); else closeModal(); } return; }   // busy: something waits for an answer
    if(flyDown(e)||tick) return;
    const mod=e.ctrlKey||e.metaKey, k=e.key.toLowerCase();
    if(mod && k==='z'){ e.preventDefault(); e.shiftKey?redo():undo(); return; }
    if(mod && k==='y'){ e.preventDefault(); redo(); return; }
    if(mod && k==='a'){ e.preventDefault(); if(tool!=='select') setTool('select'); const plan=mode==='plan'; setSel([...S.walls.filter(w=>plan||!w.invis).map(w=>({type:'wall',id:w.id})),...S.dims.filter(here).map(d=>({type:'dim',id:d.id})),...S.labels.filter(here).map(l=>({type:'label',id:l.id})),...(plan?S.fills:[]).map(f=>({type:'fill',id:f.id})),...S.boxes.map(b=>({type:'box',id:b.id})),...linesShown().map(w=>({type:typeOf(w),id:w.id})),...devicesShown().map(d=>({type:'dev',id:d.id})),...zonesHere().map(z=>({type:'zone',id:z.id}))]); renderPanel(); draw(); return; }
    if(mod && k==='d'){ e.preventDefault(); duplicate(); return; }
    // Arrow keys: 1", with Shift a grid square, with Ctrl the "Round to" step. In 3D they fly, and with Alt they move that step (Shift too: a grid square).
    const arrow={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(arrow){ if(selList().length){ e.preventDefault(); nudge(...arrow,e.shiftKey?'big':mod||mode==='3d'?'small':''); } return; }
    if(mod) return;
    if(e.key===' '){ e.preventDefault(); if(!space){set.space(true); canvas.style.cursor='grab';} return; }
    if(tool==='wall' && wallStart && /^[0-9.'"½¼¾]$/.test(e.key)){ e.preventDefault(); openLenBox(e.key); return; }
    switch(e.key){
      case 'Escape': if(picking) set.picking(null); else if(placing) set.placing(null); else if(boxDraft) set.boxDraft(null); else if(wallStart) endChain(); else if(dimDraft) mode==='3d'?dropMeasure():set.dimDraft(null); else if(lineTool()) escWiring(); else if(mode==='3d'&&tool==='dim') setTool('select'); else { dropParts(); setSel([]); renderPanel(); } refreshHover(); draw(); break;
      case 'Tab': if(nextHere()||nextWay(e.shiftKey?-1:1)||nextBox()) e.preventDefault(); break;
      case 'Enter': if(wallStart){ endChain(); draw(); } else if(wiring.draft) endWire(); break;
      case 'Delete': case 'Backspace': e.preventDefault(); if(picks.units.length) removeParts(); else if(mode==='3d'&&dimDraft) dropMeasure(); else if(!backWire()) deleteSel(); break;
      case 'v': case 'V': setTool('select'); break;
      case 'w': case 'W': setTool('wall'); break;
      case 'd': case 'D': setTool('dim'); break;
      case 't': case 'T': if(picks.units.length) clearParts(); else setTool('label'); break;
      case 'h': case 'H': setTool('pan'); break;
      case 'b': case 'B': setTool('fill'); break;
      case 'e': case 'E': setTool('wire'); break;
      case 'p': case 'P': setTool('pipe'); break;
      case 'm': case 'M': if(mode==='3d') setTool('dim'); else startPlace(); break;   // (in 3D the D key flies)
      case 'f': case 'F': flipSel(); break;
      case 'i': case 'I': { const ws=selList().filter(i=>i.type==='wall').map(i=>byId(S.walls,i.id)).filter(Boolean); toggleVis(ws); break; }
      case '+': case '=': $('#zoomIn').click(); break;
      case '-': case '_': $('#zoomOut').click(); break;
    }
  });
  window.addEventListener('keyup',e=>{
    flyUp(e);
    if(e.key==='Alt'&&mode==='3d'&&(altUsed()||selList().length||lineTool()||tool==='dim')) e.preventDefault();   // or the next key goes to the menu bar
    if(e.key==='Shift'){ set.shift(false); refreshHover(); draw(); }
    if(e.key===' '){ set.space(false); canvas.style.cursor=tool==='pan'?'grab':tool==='select'?'default':tool==='label'?'text':'crosshair'; }
  });
  window.addEventListener('blur',()=>{set.shift(false);set.space(false);flyStop();});
  // After a click with the mouse a tick box lets go of the keyboard, so that Space doesn't tick it again when you meant to fly or to move the view.
  window.addEventListener('click',e=>{ if(e.detail&&e.target.type==='checkbox') e.target.blur(); });
}
