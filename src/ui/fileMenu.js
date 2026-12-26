// The image and plan text dialogs, Clear, and the example.
import { mode, S, uid, view } from '../state.js';
import { $ } from '../dom.js';
import { fracIn } from '../units.js';
import { after, cancelDrafts, save, snapshot } from '../history.js';
import { setSel } from '../selection.js';
import { fit } from '../viewport.js';
import { bounds, splitWalls } from '../model/walls.js';
import { draw, render } from '../render/draw.js';
import { elevBounds } from '../render/elevation.js';
import { picture3D, T3 } from '../render/view3d.js';
import { closeModal, esc, openModal, toast } from './feedback.js';

export function makeImage(){
  const b=mode==='plan'?bounds():elevBounds(); if(!b) return null;
  const sc=view.scale, m=80;
  const w=(b.maxX-b.minX)*sc+m*2, h=(b.maxY-b.minY)*sc+m*2+(S.settings.showGrid?22:0);
  let k=2; while((w*k>9000||h*k>9000) && k>0.25) k/=2;
  const cv=document.createElement('canvas'); cv.width=Math.round(w*k); cv.height=Math.round(h*k);
  const c=cv.getContext('2d'); c.setTransform(k,0,0,k,0,0);
  render(c,w,h,{scale:sc,ox:m-b.minX*sc,oy:m-b.minY*sc},false);
  if(S.settings.showGrid){ c.font='12px system-ui,sans-serif'; c.fillStyle='#6b7280'; c.textAlign='left'; c.textBaseline='bottom'; c.fillText(`Grid: 1 square = ${fracIn(S.settings.grid)} ${S.settings.gridUnit}`,12,h-8); }
  return cv;
}
// The plan as text (File > Copy / Paste plan text). open(text): opens what was pasted.
export function openPlanTextModal(open){
  const json=JSON.stringify(S);
  openModal(`<h2>Plan text</h2>
    <p class="muted">A plan as text, to send it somewhere or to bring one over from this tool on claude.ai. <b>Copy plan text</b> copies the plan that is open now, but without the shapes of an imported model. To bring a plan in, paste its text here and press <b>Open pasted plan</b>: it opens as a new plan that is not saved yet.</p>
    <textarea id="projTxt" spellcheck="false">${esc(json)}</textarea>
    <div class="btnrow">
      <button class="primary" id="copyProj">Copy plan text</button>
      <button class="plain" id="loadProj">Open pasted plan</button>
      <button class="plain" id="mClose">Close</button>
    </div>`);
  $('#mClose').onclick=closeModal;
  $('#copyProj').onclick=async()=>{ try{ await navigator.clipboard.writeText(json); toast('Plan text copied'); }catch(e){ const t=$('#projTxt'); t.focus(); t.select(); toast('Press Ctrl+C to copy'); } };
  $('#loadProj').onclick=()=>open($('#projTxt').value);
}
// The image dialog. save(canvas): saves it as a file.
export function openImageModal(save){
  const cv=mode==='3d'?T3&&picture3D():makeImage();
  if(!cv){ toast('Draw something first'); return; }
  openModal(`<h2>Your floor plan as an image</h2>
    <p class="muted">Save it as a PNG picture, or copy it and paste it into another program.</p>
    <img id="expImg" src="${cv.toDataURL('image/png')}" alt="Floor plan">
    <div class="btnrow"><button class="primary" id="saveImg">Save image…</button><button class="plain" id="copyImg">Copy image</button><button class="plain" id="mClose">Close</button></div>`);
  $('#mClose').onclick=closeModal;
  $('#saveImg').onclick=()=>save(cv);
  $('#copyImg').onclick=()=>cv.toBlob(async blob=>{
    try{ await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]); toast('Image copied'); }
    catch(err){ toast('Could not copy it. Save image… works too.'); }
  });
}
export function initFileMenu(){
  $('#clearBtn').onclick=()=>{
    if(!S.walls.length && !S.dims.length && !S.labels.length && !S.fills.length && !S.boxes.length && !S.wires && !S.pipes && !S.devices && !S.zones) return;
    snapshot(); S.walls=[]; S.dims=[]; S.labels=[]; S.fills=[]; S.openings=[]; S.boxes=[]; S.wires=S.pipes=S.devices=S.zones=[]; setSel([]); cancelDrafts(); after(); toast('Cleared. Press Undo to bring it back.');
  };
  $('#exampleBtn').onclick=()=>{
    snapshot();
    const T=S.settings.thick, w=(ax,ay,bx,by)=>({id:uid(),a:{x:ax,y:ay},b:{x:bx,y:by},t:T,flip:false,hide:false});
    S.walls=[w(0,0,360,0),w(360,0,360,240),w(360,240,0,240),w(0,240,0,0),w(144,0,144,240),w(0,132,144,132)];
    S.openings=[{id:uid(),wallId:S.walls[2].id,kind:'door',pos:60,width:36,sill:0,head:80},
      {id:uid(),wallId:S.walls[0].id,kind:'window',pos:42,width:60,sill:36,head:80},
      {id:uid(),wallId:S.walls[1].id,kind:'window',pos:84,width:72,sill:30,head:80},
      {id:uid(),wallId:S.walls[2].id,kind:'window',pos:132,width:60,sill:36,head:80},
      {id:uid(),wallId:S.walls[4].id,kind:'door',pos:160,width:32,sill:0,head:80}];
    S.dims=[{id:uid(),a:{x:0,y:0},b:{x:360,y:0},off:-36}];
    S.labels=[{id:uid(),x:72,y:66,text:'BEDROOM'},{id:uid(),x:72,y:186,text:'OFFICE'},{id:uid(),x:252,y:120,text:'LIVING ROOM'}];
    S.fills=[{id:uid(),kind:'region',x:72,y:66,color:'#3b82f6'},{id:uid(),kind:'region',x:252,y:120,color:'#22c55e'}];
    splitWalls(); setSel([]); cancelDrafts(); after(); fit();
    S.dims[0].off=-44/view.scale; save(); draw();
  };
}
