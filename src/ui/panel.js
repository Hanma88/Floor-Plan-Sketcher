// "Selected" on the right side: the facts about what is selected, and binding of length text inputs. What can be done with it is in
// the menu of a right click (itemMenu.js), which also opens under the ⋯ next to "Selected".
import { arrOf, byId, multi, picks, pile, S, sel, set } from '../state.js';
import { $ } from '../dom.js';
import { clamp, dist } from '../geom.js';
import { fmt, fmtZ, LONGEST, noLen, parseLen, parseZ, TOO_LONG } from '../units.js';
import { fitHtml, misfits } from '../step/fit.js';
import { lowTank, lowZ, planBounds } from '../step/store.js';
import { pickedName } from '../step/parts.js';
import { after, save, snapshot } from '../history.js';
import { groupAt, splitWalls, wh } from '../model/walls.js';
import { computeWallOff, wallBodyWorld } from '../model/topology.js';
import { pairWords } from '../sides.js';
import { BOX_COLORS, boxColor, boxName } from '../render/boxLook.js';
import { draw } from '../render/draw.js';
import { esc, toast } from './feedback.js';
import { syncSettingsUI } from './settings.js';
import { renderStepPanel } from '../step/panel.js';
import { bindPower, bindSpots, plural, powerHtml, renamed, renderElecPanel, spots, wiringPanel } from '../elec/panel.js';
import { waterOf } from '../water/model.js';
import { bindWater, waterHtml } from '../water/panel.js';
import { linkName, wireName } from '../elec/model.js';
import { isLoad } from '../load/model.js';
import { bindLbsRow, bindLoad, bindManyLoad, lbsRow, loadHtml, manyLoadHtml } from '../load/panel.js';
import { pickBox } from '../input/tools.js';
import { inSpace, measureHtml, measuresHtml } from '../input/measure3d.js';
import { syncWays } from '../input/ways.js';

// The other boxes at the spot that was clicked, for when one of those was meant.
const pileHtml=bx=>{ const L=pile.ids.includes(bx.id)?pile.ids.filter(id=>id!==bx.id).map(id=>byId(S.boxes,id)).filter(Boolean):[]; return L.length?`<div class="extra pile"><span class="muted">Also here (Tab)</span>${L.map(b=>`<button class="plain" data-pile="${esc(b.id)}">${esc(boxName(b)||b.name?linkName({t:'box',id:b.id}):`Box ${fmt(b.w)} × ${fmt(b.d)}`)}</button>`).join('')}</div>`:''; };
// The name and color of one or more boxes. The name shows in the drawing as it is typed, without filling this panel again,
// so that a click on a color right after it isn't lost.
function lookHtml(bs){
  const one=f=>bs.every(b=>f(b)===f(bs[0])), n=one(boxName)?boxName(bs[0]):'', c=one(boxColor)?boxColor(bs[0])||'none':'', own=c&&c!=='none'&&!BOX_COLORS.includes(c);
  return `<div class="extra"><div class="row"><label>Name</label><input id="bName" type="text" maxlength="60" value="${esc(n)}" placeholder="${one(boxName)?'like Fridge':'mixed'}"></div>
    <div class="swatches boxCols" title="Color">${BOX_COLORS.map(k=>`<button class="sw${k===c?' on':''}" data-c="${k}" style="background:${k}" title="${k}"></button>`).join('')}<input type="color" class="sw${own?' on':''}" id="bColor" value="${own?esc(c):'#ffffff'}" title="Another color"><button class="sw none${c==='none'?' on':''}" data-c="" title="No color"></button></div></div>`;
}
function bindLook(bs){
  const each=f=>{ for(const {id} of bs){ const b=byId(S.boxes,id); if(b) f(b); } }, inp=$('#bName'); let typing=false;
  const paint=c=>{ snapshot(); each(b=>{ if(c) b.color=c; else delete b.color; }); after(); };
  inp.addEventListener('input',()=>{ if(!typing){ snapshot(); typing=true; } const v=inp.value.trim(); each(b=>{ if(v) b.label=v; else delete b.label; }); save(); draw(); renamed(bs.length===1&&byId(S.boxes,bs[0].id)); });
  inp.addEventListener('blur',()=>{ typing=false; });
  inp.addEventListener('keydown',e=>{ if(e.key==='Enter') inp.blur(); });
  document.querySelectorAll('.boxCols button').forEach(b=>b.onclick=()=>paint(b.dataset.c));
  $('#bColor').addEventListener('change',e=>paint(e.target.value));
}
// The two sides that positions are measured from, where the plan has its left and its top edge: of the imported model, or else of the
// walls. tip: which is which, in words.
export function planEdge(){
  const m=S.underlay&&planBounds(); if(m) return {x:m.minX,y:m.minY,tip:'From the outermost point of the imported model on that side'};
  if(!S.walls.length) return null;
  computeWallOff(); const p=S.walls.flatMap(w=>{ const B=wallBodyWorld(w), t=B.t/2; return [B.p0,B.p1].flatMap(q=>[t,-t].map(s=>({x:q.x+B.n.x*s,y:q.y+B.n.y*s}))); });
  return {x:Math.min(...p.map(q=>q.x)),y:Math.min(...p.map(q=>q.y)),tip:'From the outside of the walls on that side'};
}
// In a few words what is selected, for when this part is folded.
function selText(){
  if(multi.length) return `${multi.length} items`;
  if(!sel) return picks.units.length?pickedName():'';
  const o=byId(arrOf(sel.type)||[],sel.id); if(!o) return '';
  switch(sel.type){
    case 'wall': return `Wall, ${fmt(dist(o.a,o.b))}`;
    case 'dim': return 'Measurement';
    case 'label': return o.text;
    case 'fill': return 'Fill';
    case 'open': return o.kind==='door'?'Door':'Window';
    case 'wire': return wireName(o);
    case 'zone': return typeof o.label==='string'&&o.label.trim()||'Don’t drill';
    default: return linkName({t:sel.type,id:sel.id});   // a box, a pipe or a device
  }
}
export function renderPanel(){
  renderStepPanel(); renderElecPanel(); syncWays();
  const el=$('#selPanel'), spans=multi.map(i=>i.type==='dim'&&byId(S.dims,i.id));
  $('#selName').textContent=selText(); $('#selMore').hidden=!sel&&!multi.length&&!picks.units.length;
  if(spans.length&&spans.every(d=>d&&inSpace(d))){ el.innerHTML=measuresHtml(spans); return; }   // measurements in 3D, like a slanted one with its sides
  if(multi.length>1){
    const get=t=>multi.filter(i=>i.type===t).map(i=>byId(arrOf(t)||[],i.id)).filter(Boolean), [ws,bs,devs]=['wall','box','dev'].map(get), nk=devs.filter(isLoad).length;
    const parts=[[ws.length,'wall'],[get('dim').length,'measurement'],[get('label').length,'text'],[get('fill').length,'fill'],[get('open').length,'door/window'],[bs.length,'box','boxes'],[get('wire').length,'wire'],[get('pipe').length,'pipe'],[devs.length-nk,'device'],[nk,'weight'],[get('zone').length,'“Don’t drill” area']].filter(q=>q[0]).map(q=>plural(...q));
    const same=(arr,f)=>arr.length&&arr.every(x=>Math.abs(f(x)-f(arr[0]))<1e-6);
    const t0=ws.length&&ws.every(w=>w.t===ws[0].t)?ws[0].t:'';
    el.innerHTML=`<div class="row"><b>${multi.length} items selected</b></div>
      <p class="muted">${parts.join(', ')}.</p>
      ${bs.length?lookHtml(bs):''}
      ${bs.length?`<div class="row"><label>Box bottom height</label><input id="mBz0" type="text" value="${same(bs,b=>b.z0)?esc(fmtZ(bs[0].z0)):''}" placeholder="mixed"></div>
      <div class="row"><label>Box top height</label><input id="mBz1" type="text" value="${same(bs,b=>b.z1)?esc(fmtZ(bs[0].z1)):''}" placeholder="mixed"></div>${manyLoadHtml(bs)}`:''}
      ${ws.length?`<div class="row"><label>Wall bottom height</label><input id="mZ0" type="text" value="${same(ws,w=>w.z0||0)?esc(fmt(ws[0].z0||0)):''}" placeholder="mixed"></div>`:''}
      ${ws.length?`<div class="row"><label>Wall height</label><input id="mH" type="text" value="${ws.every(w=>wh(w)===wh(ws[0]))?esc(fmt(wh(ws[0]))):''}" placeholder="mixed"></div>`:''}
      ${ws.length?`<div class="row"><label>Wall thickness (in)</label><input id="mT" type="number" min="0.5" step="0.5" value="${esc(t0)}" placeholder="mixed"></div>`:''}
      ${misfits(bs).length?`<p class="muted bad extra">${misfits(bs).length} of these boxes go${misfits(bs).length===1?'es':''} into the model.</p>`:''}`;
    if(ws.length){
      $('#mT').addEventListener('change',e=>{const t=thickness(e.target); if(t){snapshot(); ws.forEach(w=>w.t=t); after();}});
      bindLenInput($('#mH'),()=>wh(ws[0]),v=>{ ws.forEach(w=>w.h=Math.max(v,(w.z0||0)+0.5)); });
      bindLenInput($('#mZ0'),()=>ws[0].z0||0,v=>{ ws.forEach(w=>w.z0=Math.min(v,wh(w)-0.5)); },true,true);
    }
    if(bs.length){
      bindLook(bs); bindManyLoad(bs);
      bindLenInput($('#mBz0'),()=>bs[0].z0,v=>{ bs.forEach(b=>{ b.z0=Math.min(v,b.z1-0.25); }); },true,true,lowZ);
      bindLenInput($('#mBz1'),()=>bs[0].z1,v=>{ bs.forEach(b=>{ b.z1=Math.max(v,b.z0+0.25); }); },true,false,lowZ);
    }
    return;
  }
  if(!sel&&picks.units.length){ el.innerHTML=`<p class="muted"><b>${esc(pickedName())}</b> of the imported model. More about it is in the corner of the 3D view.</p>`; return; }
  if(!sel){ el.innerHTML='<p class="muted">Nothing selected. With Select (V), click something in the drawing, or press and hold to select several. A right click on it shows what you can do with it.</p>'; return; }
  if(wiringPanel(el)) return;
  if(sel.type==='wall'){
    const w=byId(S.walls,sel.id); if(!w){set.sel(null);return renderPanel();}
    el.innerHTML=`
      <div class="row"><label>Length</label><input id="pLen" type="text" value="${esc(fmt(dist(w.a,w.b)))}"></div>
      <div class="row"><label>Top height${w.h?'':' (default)'}</label><input id="pH" type="text" value="${esc(fmt(wh(w)))}"></div>
      <div class="row"><label>Bottom height</label><input id="pZ0" type="text" value="${esc(fmt(w.z0||0))}"></div>
      <div class="row"><label>When resizing, keep</label><select id="pAnchor"><option value="a">start fixed</option><option value="b">end fixed</option></select></div>
      <div class="row"><label>Thickness (in)</label><input id="pT" type="number" min="0.5" step="0.5" value="${esc(w.t)}"></div>${lbsRow(w)}`;
    bindLbsRow(w);
    const len=$('#pLen');
    const apply=()=>{
      const L=parseLen(len.value);
      if(!(L>0)){ len.value=fmt(dist(w.a,w.b)); toast(noLen(len.value,'Could not read that length. Try 12\'6" or 150"')); return; }
      if(Math.abs(L-dist(w.a,w.b))<1e-6) return;
      snapshot();
      const cur=dist(w.a,w.b), u={x:(w.b.x-w.a.x)/cur,y:(w.b.y-w.a.y)/cur};
      const keepA=$('#pAnchor').value==='a', P=keepA?w.b:w.a;
      const np=keepA?{x:w.a.x+u.x*L,y:w.a.y+u.y*L}:{x:w.b.x-u.x*L,y:w.b.y-u.y*L};
      const dx=np.x-P.x, dy=np.y-P.y, move=new Set();
      for(const m of groupAt(P)){
        move.add(m.obj);
        if(m.w && m.w!==w){
          const other=m.obj===m.w.a?m.w.b:m.w.a, l2=dist(m.w.a,m.w.b)||1;
          const dot=Math.abs(((m.w.b.x-m.w.a.x)*u.x+(m.w.b.y-m.w.a.y)*u.y)/l2);
          if(dot<0.99) for(const o of groupAt(other)) move.add(o.obj);
        }
      }
      for(const o of move){o.x+=dx; o.y+=dy;}
      splitWalls(); after();
    };
    len.addEventListener('keydown',e=>{ if(e.key==='Enter'){apply(); len.blur();} });
    len.addEventListener('change',apply);
    $('#pT').addEventListener('change',e=>{const t=thickness(e.target); if(t){snapshot(); w.t=t; after();}});
    bindLenInput($('#pH'),()=>wh(w),v=>{ w.h=Math.max(v,(w.z0||0)+0.5); });
    bindLenInput($('#pZ0'),()=>w.z0||0,v=>{ w.z0=Math.min(v,wh(w)-0.5); },true,true);
  } else if(sel.type==='dim'){
    const d=byId(S.dims,sel.id); if(!d){set.sel(null);return renderPanel();}
    el.innerHTML=inSpace(d)?measureHtml(d):`<div class="row"><label>Measures</label><b>${esc(fmt(dist(d.a,d.b)))}</b></div>`;
  } else if(sel.type==='box'){
    const bx=byId(S.boxes,sel.id); if(!bx){set.sel(null);return renderPanel();}
    const edge=planEdge(), low=()=>waterOf(bx)==='none'?lowZ():lowTank(), under=low()<0?' title="Heights are from the floor. For below it, type a minus, like −6&quot;"':'';
    el.innerHTML=`${pileHtml(bx)}${bx.name?`<div class="row"><b class="stName" title="${esc(bx.name)}">${esc(bx.name)}</b></div>`:''}${lookHtml([bx])}<div class="row"><label>${pairWords('left')}</label><input id="bW" type="text" value="${esc(fmt(bx.w))}"></div>
      <div class="row"><label>${pairWords('front')}</label><input id="bD" type="text" value="${esc(fmt(bx.d))}"></div>
      <div class="row"${under}><label>Bottom height</label><input id="bZ0" type="text" value="${esc(fmtZ(bx.z0))}"></div>
      <div class="row"${under}><label>Top height</label><input id="bZ1" type="text" value="${esc(fmtZ(bx.z1))}"></div>
      <div class="row"><label>Height</label><input id="bH" type="text" value="${esc(fmt(bx.z1-bx.z0))}"></div>
      ${spots(bx,edge,'bX','bY')}${fitHtml(bx)}${powerHtml(bx)}${waterHtml(bx)}${loadHtml(bx)}`;
    el.querySelectorAll('[data-pile]').forEach(b=>b.onclick=()=>pickBox(b.dataset.pile));
    bindLook([bx]); bindPower(bx); bindWater(bx); bindLoad(bx); bindSpots(bx,edge,'bX','bY');
    bindLenInput($('#bW'),()=>bx.w,v=>{ bx.w=v; });
    bindLenInput($('#bD'),()=>bx.d,v=>{ bx.d=v; });
    bindLenInput($('#bZ0'),()=>bx.z0,v=>{ const h=bx.z1-bx.z0; bx.z0=v; if(bx.z1<=v) bx.z1=v+h; },true,true,low);
    bindLenInput($('#bZ1'),()=>bx.z1,v=>{ bx.z1=Math.max(v,bx.z0+0.25); },false,false,low);
    bindLenInput($('#bH'),()=>bx.z1-bx.z0,v=>{ bx.z1=bx.z0+v; });
  } else if(sel.type==='open'){
    const o=byId(S.openings,sel.id), w=o&&byId(S.walls,o.wallId); if(!o||!w){set.sel(null);return renderPanel();}
    el.innerHTML=`<div class="row"><label>Type</label><select id="oKind"><option value="door" ${o.kind==='door'?'selected':''}>Door</option><option value="window" ${o.kind==='window'?'selected':''}>Window</option></select></div>
      <div class="row"><label>Width</label><input id="oW" type="text" value="${esc(fmt(o.width))}"></div>
      <div class="row"><label>From wall start</label><input id="oPos" type="text" value="${esc(fmt(o.pos))}"></div>
      <div class="row extra"><label>From wall end</label><input id="oEnd" type="text" value="${esc(fmt(dist(w.a,w.b)-o.pos-o.width))}"></div>
      <div class="row"><label>Bottom (sill) height</label><input id="oSill" type="text" value="${esc(fmt(o.sill))}"></div>
      <div class="row"><label>Top height</label><input id="oHead" type="text" value="${esc(fmt(o.head))}"></div>${lbsRow(o)}
      <p class="muted">The wall is ${esc(fmt(dist(w.a,w.b)))} long and ${esc(fmt(wh(w)))} tall.</p>`;
    bindLbsRow(o); $('#oKind').addEventListener('change',e=>{snapshot(); o.kind=e.target.value; after();});
    const L=dist(w.a,w.b);
    bindLenInput($('#oW'),()=>o.width,v=>{ o.width=Math.min(v,L); o.pos=clamp(o.pos,0,L-o.width); },true);
    bindLenInput($('#oPos'),()=>o.pos,v=>{ o.pos=clamp(v,0,Math.max(0,L-o.width)); },true,true);
    bindLenInput($('#oEnd'),()=>L-o.pos-o.width,v=>{ o.pos=clamp(L-o.width-v,0,Math.max(0,L-o.width)); },true,true);
    bindLenInput($('#oSill'),()=>o.sill,v=>{ o.sill=clamp(v,0,o.head-0.5); },true,true);
    bindLenInput($('#oHead'),()=>o.head,v=>{ o.head=clamp(v,o.sill+0.5,wh(w)); },true);
  } else if(sel.type==='fill'){
    const f=byId(S.fills,sel.id); if(!f){set.sel(null);return renderPanel();}
    el.innerHTML=`<div class="row"><label>Fill color</label><input id="pFc" class="sw" type="color" value="${esc(f.color)}"></div>`;
    $('#pFc').addEventListener('change',e=>{snapshot(); f.color=e.target.value; after();});
  } else {
    const l=byId(S.labels,sel.id); if(!l){set.sel(null);return renderPanel();}
    const sz=l.size||14, auto=!l.color||l.color==='auto';
    el.innerHTML=`<div class="row"><label>Text</label><input id="pText" type="text" value="${esc(l.text)}"></div>
      <div class="row"><label>Size</label><select id="pSize">${[[11,'Small'],[14,'Medium'],[18,'Large'],[26,'Extra large']].map(([v,n])=>`<option value="${v}" ${v===sz?'selected':''}>${n}</option>`).join('')}</select></div>
      <div class="row"><label>Color</label><input id="pColor" class="sw" type="color" value="${auto?'#f1f3f5':esc(l.color)}"><button class="plain" id="pAuto" ${auto?'disabled':''}>Auto</button></div>`;
    $('#pText').addEventListener('change',e=>{ const t=e.target.value.trim().slice(0,2000); if(t){snapshot(); l.text=t; after();} });
    $('#pText').addEventListener('keydown',e=>{ if(e.key==='Enter') e.target.blur(); });
    $('#pSize').addEventListener('change',e=>{snapshot(); l.size=parseFloat(e.target.value); after();});
    $('#pColor').addEventListener('change',e=>{snapshot(); l.color=e.target.value; after();});
    $('#pAuto').onclick=()=>{snapshot(); l.color='auto'; after();};
  }
}
// A thickness that was typed, in inches. 0 when it can't be used (then it says so, or nothing was typed).
function thickness(el){ const t=parseFloat(el.value); if(t>0&&t<=LONGEST) return t; if(t>0){ toast(TOO_LONG); renderPanel(); } return 0; }
// A text box that reads a length (12'6", 150 …). allowZero for positions/sills. low: a function that gives
// the lowest height allowed, for heights that can be below the floor.
export function bindLenInput(el,get,set,noSnapshotFirst,allowZero,low){
  if(!el) return;
  const apply=()=>{
    const v=low?parseZ(el.value):parseLen(el.value), lo=low?low():0, show=low?fmtZ:fmt;
    if(v<0 && lo<0 && v<lo-0.01){ el.value=show(get()); toast(`That is below the model. Its lowest point is at ${fmtZ(lo)}`); return; }
    if(!(v>0 || ((allowZero||lo<0) && v===0) || (v<0 && lo<0))){ const t=el.value; el.value=show(get()); toast(noLen(t,'Could not read that. Try 8\' or 96"')); return; }
    if(Math.abs(v-get())<1e-6){ el.value=show(get()); return; }
    snapshot(); set(v); after(); syncSettingsUI();
  };
  el.addEventListener('keydown',e=>{ if(e.key==='Enter'){ apply(); el.blur(); } });
  el.addEventListener('change',apply);
}
