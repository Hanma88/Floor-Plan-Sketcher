// 3D preview: loads three.js on first use, hand-written orbit/pan/zoom controls, scene building.
import { DPR, drag, H, lineTool, LP_MS, mode, S, tool, W } from '../state.js';
import { $, wrap } from '../dom.js';
import { clamp, dist } from '../geom.js';
import { isSel, selList } from '../selection.js';
import { G } from '../viewport.js';
import { wh } from '../model/walls.js';
import { buildNodeT, computeWallOff, faceAt, wallBodyWorld } from '../model/topology.js';
import { toast } from '../ui/feedback.js';
import { updateHint } from '../ui/hint.js';
import { overlap } from '../step/fit.js';
import { dropParts, syncParts } from '../step/parts.js';
import { onLine } from '../step/solids.js';
import { allParts, looks, world } from '../step/store.js';
import { cancel3D, drag3D, endClick3D, hover3D, press3D, release3D } from '../input/edit3d.js';
import { drawMeasures, measures3D } from '../input/measure3d.js';
import { flying, flyReset, settle3D } from '../input/fly3d.js';
import { boxCut, clearCuts, cutPlanes, syncCutaway, topCut, uncut, wallCut } from '../ui/cutaway.js';
import { drawNames, drawOver } from './over3d.js';
import { boxColor, boxName, tint } from './boxLook.js';
import { DARK } from './palette.js';
import { drawWiringOver, wires3D } from '../elec/draw.js';
import { wiringSpots, zonesShown } from '../elec/model.js';

// three.js (pinned to r128 in package.json) is loaded from the app's own files the first time
// 3D opens. Vite puts it in a separate chunk, so it doesn't slow down startup.
let THREE=null;
const UNDER=0x2a2e36, CEILING=0x9aa1ac;   // the light on what faces down: seen from above, and from inside or from below
export let T3=null, loading3D=false;
export function show3D(){
  const go=()=>{ if(mode!=='3d') return; if(!T3) init3D(); T3.cv.style.display=T3.over.style.display='block'; build3D(!T3.fitted); render3D(); settle3D(); updateHint(); };
  if(THREE) return go();
  if(loading3D) return;
  loading3D=true; toast('Loading the 3D viewer…');
  import('three').then(m=>{ THREE=m; loading3D=false; go(); },
    ()=>{ loading3D=false; toast('Could not load the 3D viewer. Check your connection and try again.'); });
}
export function hide3D(){ if(T3) for(const e of [T3.cv,T3.over,...['#cutBox','#partBox','#partTip'].map(q=>$(q))]) if(e) e.style.display='none'; }
// Another plan was opened: look at all of it next time, with nothing cut away.
export function forget3D(){ clearCuts(); dropParts(); if(T3){ T3.fitted=false; if(T3.orb.phi>Math.PI/2) T3.flown=true; if(mode==='3d'){ build3D(true); render3D(); } } }
export function init3D(){
  const TH=THREE, cv=document.createElement('canvas'); cv.id='cv3';
  wrap.insertBefore(cv,$('#lenBox'));
  const over=document.createElement('canvas'); over.id='cv3over'; wrap.insertBefore(over,$('#lenBox'));
  const renderer=new TH.WebGLRenderer({canvas:cv,antialias:true,preserveDrawingBuffer:true});
  renderer.setPixelRatio(window.devicePixelRatio||1); renderer.setSize(W,H,false); renderer.localClippingEnabled=true;
  const scene=new TH.Scene(); scene.background=new TH.Color(0x16181d);
  const camera=new TH.PerspectiveCamera(40,W/H,1,500000);
  const sky=new TH.HemisphereLight(0xffffff,UNDER,0.8); scene.add(sky);
  const d1=new TH.DirectionalLight(0xffffff,0.6); d1.position.set(0.6,1.4,0.9); scene.add(d1);
  const d2=new TH.DirectionalLight(0xffffff,0.22); d2.position.set(-1,0.8,-0.7); scene.add(d2);
  const lamp=new TH.DirectionalLight(0xffffff,0); lamp.position.set(-0.5,-1,0.35); scene.add(lamp);   // from below, only for looking up
  T3={cv,over,renderer,scene,camera,sky,lamp,inside:false,close:false,low:false,lost:false,coming:true,landing:false,down:false,turning:false,group:null,grid:null,pick:[],boxes:new Map(),fitted:false,fov:camera.fov,room:null,orb:{theta:Math.PI*0.62,phi:0.95,dist:1000,target:new TH.Vector3()}};
  const ptrs=new Map(); let last=null, pinch0=null, at=null, menu=-Infinity;
  const point=e=>{ at={offsetX:e.offsetX,offsetY:e.offsetY,ctrlKey:e.ctrlKey,metaKey:e.metaKey,altKey:e.altKey}; cv.style.cursor=hover3D(at); }, stance=()=>{ const o=T3.orb, t=o.target; return [o.theta,o.phi,o.dist,t.x,t.y,t.z].join(); };
  T3.hover=()=>{ if(at&&!ptrs.size) cv.style.cursor=hover3D(at); };   // the view moved under a pointer that stays where it is
  cv.addEventListener('pointerleave',()=>{ at=null; hover3D(null); });
  // The right button is for looking around, also when it is let go outside the picture: the browser has no menu for it here.
  window.addEventListener('contextmenu',e=>{ if(e.target===cv||ptrs.size||performance.now()-menu<500) e.preventDefault(); });
  // The left button is for the tool (edit3d.js). The right one turns the view, as in a game; so does a finger, and with Alt the left button.
  // The middle one moves the view sideways, and so does the right one with Shift (while you fly, Shift only means faster).
  cv.addEventListener('pointerdown',e=>{
    cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
    const right=e.button===2, pan=e.button===1||(right&&e.shiftKey&&!flying()), turn=!pan&&(right||e.altKey||e.pointerType!=='mouse');
    last={x:e.offsetX,y:e.offsetY,pan,turn,look:close3D(),find:T3.lost,wait:right,from:right&&stance(),t:performance.now()};
    if(ptrs.size===2){ const [a,b]=[...ptrs.values()]; pinch0={d:Math.max(1,dist(a,b)),mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}}; }
    if(pan||turn){ T3.landing=false; T3.down=true; cv.style.cursor='grabbing'; }
    if(ptrs.size>1) cancel3D(); else if(e.button===0) press3D(e);
  });
  cv.addEventListener('pointermove',e=>{
    if(!ptrs.has(e.pointerId)){ point(e); return; }
    ptrs.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
    if(ptrs.size>=2 && pinch0){
      const [a,b]=[...ptrs.values()], mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2}, d=Math.max(1,dist(a,b));
      closer(pinch0.d/d); pan3D(mid.x-pinch0.mid.x,mid.y-pinch0.mid.y); pinch0={d,mid}; render3D(); settle3D(); return;
    }
    if(ptrs.size===1 && drag3D(e)) return;   // the tool has it, not the view
    if(!last.turn&&!last.pan){ if(!drag) point(e); return; }   // it has clicked already: what comes next follows the pointer
    const dx=e.offsetX-last.x, dy=e.offsetY-last.y; if(last.wait&&Math.hypot(dx,dy)<=3) return;   // it may still be a click
    last.wait=false; last.x=e.offsetX; last.y=e.offsetY; if(!T3.turning){ T3.turning=true; hover3D(null); }
    if(flying()) last.look=true;   // on the way somewhere a drag steers
    if(last.pan) pan3D(dx,dy);
    else if(!last.find||last.look){ const k=last.look?0.005:0.008; turn3D(dx*k,-dy*k,last.look); }
    else for(let n=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/8)||1, i=0; i<n; i++){   // in small steps, or a quick drag skips past the plan
      const was=off3D(), k=last.find?0.005:0.008; turn3D(dx/n*k,-dy/n*k,last.find); if(was<0.3&&off3D()>was+1e-6) last.find=false;
    }
    render3D(); settle3D();
  });
  const up=e=>{ ptrs.delete(e.pointerId); T3.down=ptrs.size>0; T3.turning=false; if(ptrs.size<2) pinch0=null; const r=[...ptrs.values()][0]; if(r&&last){last.x=r.x;last.y=r.y;} };
  cv.addEventListener('pointerup',e=>{
    const l=last, click=l&&l.wait&&performance.now()-l.t<LP_MS&&l.from===stance(); up(e); release3D(); if(e.button===2) menu=performance.now();
    if(click) endClick3D(e);   // the right button: neither held nor moved, and nothing flew meanwhile
    if(e.pointerType==='mouse'&&!ptrs.size) point(e);
  });
  cv.addEventListener('pointercancel',e=>{ up(e); cancel3D(); });
  cv.addEventListener('wheel',e=>{ e.preventDefault(); zoom3D(Math.exp(e.deltaY*(e.deltaMode?0.05:0.0015))); },{passive:false});
}
// ---- moving the camera ---- (points and directions are [x, y, height])
// T3.orb: what the view turns around (target), how far away the eye is, and the angles: phi from straight above, theta in the plan.
const back3D=()=>{ const {theta:a,phi:b}=T3.orb; return [Math.sin(b)*Math.cos(a),Math.sin(b)*Math.sin(a),Math.cos(b)]; };   // from the target to the eye
export const eyeAt=()=>{ const o=T3.orb, u=back3D(); return [o.target.x+o.dist*u[0],o.target.z+o.dist*u[1],o.target.y+o.dist*u[2]]; };
// Which way it looks (sight), the same along the floor (ahead), and to the right of that.
export function view3D(){ const a=T3.orb.theta; return {sight:back3D().map(q=>-q),ahead:[-Math.cos(a),-Math.sin(a)],right:[Math.sin(a),-Math.cos(a)]}; }
// Is the eye inside: between the walls or in the model, no higher than their top? (Six feet at least, or you would be over low
// cabinets that stand on their own.) T3.room: what the plan covers, [x, y, height] twice, null when there is nothing. The lower
// height is the ground, with the grid on it: the floor, or the model's lowest point. Nothing stops you there.
// T3.coming: it still looks the way it did outside, nobody looked around or went up or down in there yet. T3.landing: it came
// down to eye height with the keys (fly3d.js) and is turning to look ahead; a press of the mouse button stops that.
const top3D=r=>Math.max(r[5],72), ground=()=>T3.room?T3.room[2]:0;
const within=E=>{ const r=T3.room; return !!r&&E[0]>r[0]&&E[0]<r[3]&&E[1]>r[1]&&E[1]<r[4]&&E[2]>=r[2]&&E[2]<top3D(r); };
export const inside3D=E=>!!T3&&within(E||eyeAt());
// Right under it, up to DEEP below the ground, is like inside: you look at it from close by, so a drag looks around, the wheel
// moves you and the picture is wider. close: one of the two.
const DEEP=96, RIM=24, under=E=>{ const r=T3.room; return !!r&&E[2]<r[2]&&E[2]>r[2]-DEEP&&E[0]>r[0]-RIM&&E[0]<r[3]+RIM&&E[1]>r[1]-RIM&&E[1]<r[4]+RIM; };
export const close3D=E=>{ if(!T3) return false; const e=E||eyeAt(); return within(e)||under(e); };
// Does going on from E in direction d lead inside?
export function leads3D(E,d){
  const r=T3.room; if(!r) return false; let a=0, b=Infinity;
  for(const i of [0,1,2]){ const p=(r[i]-E[i])/d[i], q=((i<2?r[i+3]:top3D(r))-E[i])/d[i]; a=Math.max(a,Math.min(p,q)); b=Math.min(b,Math.max(p,q)); }
  return a<b;
}
// The eye there, looking the same way. After that the view turns around a spot close in front (inside and right under it), or around
// the spot in front that is nearest to the middle of everything.
const CLOSE=48, mid3D=()=>{ const r=T3.room; return r?[(r[0]+r[3])/2,(r[1]+r[4])/2,r[5]*0.35]:[0,0,34]; };
function stand3D(E){ const o=T3.orb, u=back3D(), C=mid3D(); o.dist=close3D(E)?CLOSE:Math.max(CLOSE,u.reduce((t,q,i)=>t+q*(E[i]-C[i]),0)); o.target.set(E[0]-o.dist*u[0],E[2]-o.dist*u[2],E[1]-o.dist*u[1]); T3.flown=true; }
export const move3D=d=>stand3D(eyeAt().map((q,i)=>q+d[i]));
// How far that middle is from the middle of the picture, as an angle. From outside, with nothing of the plan in the picture (T3.lost:
// you flew past it, or straight down), a drag first looks around. When the middle has come as near as it gets, the same drag goes on
// turning the view around it, so you can look at the plan from below or from above right away.
const off3D=()=>{ const E=eyeAt(), d=mid3D().map((c,i)=>c-E[i]), s=view3D().sight; return Math.acos(clamp(d.reduce((t,v,i)=>t+v*s[i],0)/(Math.hypot(...d)||1),-1,1)); };
const seen3D=()=>{ const r=T3.room, c=T3.camera, V=(...p)=>new THREE.Vector3(...p); return !r||new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse)).intersectsBox(new THREE.Box3(V(r[0],r[2],r[1]),V(r[3],r[5],r[4]))); };
// Turn the view, from looking straight down to looking straight up: around the target, or around the eye (look), as when you look
// around in a room. (T3.flown: it doesn't turn around the middle of everything any more, so Fit looks from above again.)
const STEEP=0.03;
export function turn3D(a,b,look){
  const o=T3.orb, E=look&&eyeAt(); o.theta+=a; o.phi=clamp(o.phi+b,STEEP,Math.PI-STEEP);
  if(look){ stand3D(E); T3.coming=false; }
}
// Closer (f under 1) or farther. Inside this moves you, so that it never gets stuck in front of what the view turns around.
function closer(f){ const o=T3.orb; if(close3D()) move3D(back3D().map(q=>q*CLOSE*2*(f-1))); else o.dist=clamp(o.dist*f,5,400000); }
export function zoom3D(f){ closer(f); render3D(); T3.hover(); settle3D(); }
export function pan3D(dx,dy){
  const TH=THREE, o=T3.orb, cam=T3.camera; cam.updateMatrix();
  const k=o.dist*Math.tan((cam.fov/2)*Math.PI/180)*2/Math.max(1,H);
  const right=new TH.Vector3().setFromMatrixColumn(cam.matrix,0), upv=new TH.Vector3().setFromMatrixColumn(cam.matrix,1);
  o.target.addScaledVector(right,-dx*k).addScaledVector(upv,dy*k);
}
const selKey=()=>JSON.stringify(selList());
export function render3D(){
  if(!T3) return;
  if(T3.group && T3.selKey!==selKey()) build3D(false);   // the selection has its own color
  const o=T3.orb, cam=T3.camera, E=eyeAt(), now=within(E), close=close3D(E);
  if(!now) T3.coming=true;
  T3.low=E[2]<ground();
  if(now!==T3.inside||close!==T3.close){ T3.inside=now; T3.close=close; updateHint(); }
  // The more you look up, or the lower you are, the more light there is on what faces down: from below it would all be black.
  const up=now?1:clamp(Math.max((o.phi-Math.PI/2)/0.35,(ground()-E[2])/24),0,1); T3.sky.groundColor.set(UNDER).lerp(new THREE.Color(CEILING),up); T3.lamp.intensity=now?0:up*0.4;
  if(T3.umesh) solid3D();
  if(T3.grid&&T3.grid.material.transparent!==T3.low){ const m=T3.grid.material; m.transparent=T3.low; m.opacity=T3.low?0.2:1; m.needsUpdate=true; }   // from below its lines lie over everything
  cam.position.set(o.target.x+o.dist*Math.sin(o.phi)*Math.cos(o.theta), o.target.y+o.dist*Math.cos(o.phi), o.target.z+o.dist*Math.sin(o.phi)*Math.sin(o.theta));
  cam.fov=T3.fov; cam.near=Math.max(0.5,o.dist/500); cam.far=o.dist*50+10000; cam.updateProjectionMatrix();
  cam.lookAt(o.target);
  T3.renderer.render(T3.scene,cam); over3D();
  const lost=!close&&!seen3D(); if(lost!==T3.lost){ T3.lost=lost; updateHint(); }
}
// Only what is drawn over the picture, for when nothing in the picture itself changed.
export function over3D(){
  if(!T3) return;
  const c=T3.over.getContext('2d'), w=Math.round(W*DPR), h=Math.round(H*DPR);
  if(T3.over.width!==w||T3.over.height!==h){ T3.over.width=w; T3.over.height=h; }
  c.setTransform(DPR,0,0,DPR,0,0); c.clearRect(0,0,W,H); drawOver(c);
}
// The 3D picture to save: what is drawn, with the names of the boxes and the measurements, but without the selection's handles and distances.
export function picture3D(){
  const marks=(T3.umarks||[]).filter(m=>m.visible); for(const m of marks) m.visible=false; render3D();   // without the color of the selected parts
  if(!marks.length&&!S.boxes.some(boxName)&&!wiringSpots().length&&!zonesShown().length&&!measures3D().length) return T3.cv;
  const cv=document.createElement('canvas'), c=cv.getContext('2d'); cv.width=T3.cv.width; cv.height=T3.cv.height;
  c.drawImage(T3.cv,0,0); c.scale(cv.width/W,cv.height/H); drawNames(c); drawWiringOver(c,false); drawMeasures(c,false);
  if(marks.length){ for(const m of marks) m.visible=true; render3D(); } return cv;
}
// ---- between the plan and the 3D picture: points are [x, y, height] ----
export const eye3D=()=>{ const p=T3.camera.position; return [p.x,p.z,p.y]; };
const depth3D=p=>{ const e=T3.camera.matrixWorldInverse.elements; return -(e[2]*p[0]+e[6]*p[2]+e[10]*p[1]+e[14]); };
// Where a point is on screen, or null when it is behind the viewer.
export function project3D(p){ if(depth3D(p)<T3.camera.near) return null; const v=new THREE.Vector3(p[0],p[2],p[1]).project(T3.camera); return {x:(v.x+1)/2*W,y:(1-v.y)/2*H}; }
// The part of the line from p to q that is in front of the viewer, as [from, to] (0 to 1), or null when all of it is behind.
export function ahead3D(p,q){ const n=T3.camera.near*1.01, a=depth3D(p)-n, b=depth3D(q)-n; return a<0&&b<0?null:a<0?[a/(a-b),1]:b<0?[0,a/(a-b)]:[0,1]; }
// And the spot on that line that is s of the way along it on screen (0 to 1): farther away, an inch is shorter.
export function wayOn3D(p,q,s){ const a=depth3D(p), b=depth3D(q); return s*a/((1-s)*b+s*a); }
// Pixels per inch at a point, for something straight across the view; focal3D: that times how far away it is.
export const focal3D=()=>H/2/Math.tan(T3.camera.fov/2*Math.PI/180), scale3D=p=>focal3D()/Math.max(1,depth3D(p));
const aim=sp=>{ const r=new THREE.Raycaster(); r.setFromCamera({x:sp.x/W*2-1,y:1-sp.y/H*2},T3.camera); return r; };
export function ray3D(sp){ const {origin:o,direction:d}=aim(sp).ray; return {o:[o.x,o.z,o.y],d:[d.x,d.z,d.y]}; }
// The box, wall, door or window at a screen point, and where on it: { item, p } or null. Whether the model is in front of it doesn't matter here.
export function pick3D(sp){ const h=aim(sp).intersectObjects(T3.pick,false)[0]; return h?{item:h.object.userData.item,p:[h.point.x,h.point.z,h.point.y]}:null; }
// The wires, pipes and ducts that are drawn, stretch by stretch: [from, to, radius].
export const bars3D=()=>T3.bars||[];
// Is that spot of the ground drawn? It ends somewhere, and beyond that there is nothing.
export const grid3D=(x,y)=>{ const g=T3.grid; return !!g&&Math.max(Math.abs(x-g.position.x),Math.abs(y-g.position.z))<=g.userData.half; };
// The first box, wall or window pane on a line from o in direction d (one inch long), as it is drawn (you see through the hole of a door):
// { item, p, n (the way that side faces), t (how far) }, or null.
export function hit3D(o,d,far=Infinity){
  const V=q=>new THREE.Vector3(q[0],q[2],q[1]), h=far>0&&new THREE.Raycaster(V(o),V(d),0,far).intersectObjects(T3.pick,false).find(q=>q.object.visible); if(!h) return null;
  const n=h.face.normal.clone().transformDirection(h.object.matrixWorld); return {item:h.object.userData.item,p:[h.point.x,h.point.z,h.point.y],n:[n.x,n.z,n.y],t:h.distance};
}
// Is all of the model see-through now?
export const ghost3D=()=>!!T3&&!!T3.umesh&&T3.umesh.material.transparent;
// Is a point hidden behind the model at that spot of the screen? Only by parts that are drawn solid.
export function hidden3D(sp,p){
  const L=ghost3D()?[]:looks().solid; if(!L.length) return false;
  const {o,d}=ray3D(sp), t=p.reduce((s,v,k)=>s+(v-o[k])*d[k],0)-0.1;
  return t>0&&onLine(L,o,d,uncut(),t,true).length>0;
}
// What can be seen in a rectangle of the picture (in screen pixels): the boxes and walls, as their items, and the parts of the model.
// The scene is drawn once more, with a number for each thing instead of its color, and read back. model: whether the model counts, also
// as something that hides what is behind it. Four pixels are enough, but not fewer: a CAD model has fine cracks between its parts.
export function visible3D(r,model){
  const TH=THREE, R=T3.renderer, x=Math.max(0,Math.floor(r.x0)), y=Math.max(0,Math.floor(r.y0)), w=Math.min(W,Math.ceil(r.x1))-x, h=Math.min(H,Math.ceil(r.y1))-y, out=new Set(); if(w<1||h<1) return out;
  const sc=new TH.Scene(), cam=T3.camera.clone(), all=[null], mats=[], um=model&&T3.umesh&&T3.umesh.visible?T3.umesh:null;
  const put=(m,own,clip)=>{
    const mat=new TH.ShaderMaterial({uniforms:{base:{value:own}},side:TH.DoubleSide,clipping:true,clippingPlanes:clip||null,blending:TH.NoBlending,
      vertexShader:'attribute float part; uniform float base; varying float id;\n#include <clipping_planes_pars_vertex>\nvoid main(){ id=base+part;\n#include <begin_vertex>\n#include <project_vertex>\n#include <clipping_planes_vertex>\n}',
      fragmentShader:'varying float id;\n#include <clipping_planes_pars_fragment>\nvoid main(){\n#include <clipping_planes_fragment>\nfloat n=floor(id+.5); gl_FragColor=vec4(mod(n,256.),mod(floor(n/256.),256.),floor(n/65536.),255.)/255.; }'});
    mat.defaultAttributeValues={part:[0]}; mats.push(mat); const q=new TH.Mesh(m.geometry,mat); q.matrixAutoUpdate=false; q.matrix.copy(m.matrixWorld); q.frustumCulled=false; sc.add(q);
  };
  for(const m of T3.pick) if(m.visible&&!m.material.transparent){ all.push(m.userData.item); put(m,all.length-1); }   // (you see through a window)
  if(um){
    const g=um.geometry; if(!g.attributes.part){ const a=new Float32Array(g.attributes.position.count); let k=0; for(const [it,v0] of T3.uat){ a.fill(k,v0,v0+it.pos.length/3); k++; } g.setAttribute('part',new TH.BufferAttribute(a,1)); }
    put(um,all.length,um.material.clippingPlanes); all.push(...T3.uat.keys());
  }
  cam.setViewOffset(W,H,x,y,w,h);
  const to=new TH.WebGLRenderTarget(w,h,{minFilter:TH.NearestFilter,magFilter:TH.NearestFilter}), px=new Uint8Array(w*h*4), n=new Uint32Array(all.length);
  R.setRenderTarget(to); R.clear(); R.render(sc,cam); R.readRenderTargetPixels(to,0,0,w,h,px); R.setRenderTarget(null); to.dispose(); for(const m of mats) m.dispose();
  for(let i=0;i<px.length;i+=4) n[px[i]+px[i+1]*256+px[i+2]*65536]++;
  n.forEach((c,k)=>{ if(k&&c>=4) out.add(all[k]); }); return out;
}
// Which way in the plan is right on screen, along the nearest axis.
export function right3D(){ const x=Math.sin(T3.orb.theta), y=-Math.cos(T3.orb.theta); return Math.abs(x)>=Math.abs(y)?{x:Math.sign(x),y:0}:{x:0,y:Math.sign(y)}; }
export function build3D(fitCam){
  if(!T3 || !THREE) return;
  const TH=THREE, g=new TH.Group();
  if(T3.group){ T3.scene.remove(T3.group); T3.group.traverse(x=>{ if(x.geometry) x.geometry.dispose(); }); }
  computeWallOff();
  const nodeT=buildNodeT(), cut=cutPlanes(), top=topCut(cut), pick=T3.pick=[];
  const wallMat=new TH.MeshStandardMaterial({color:0xd7dbe2,roughness:0.9,metalness:0});
  const selMat=new TH.MeshStandardMaterial({color:0x60a5fa,roughness:0.85,metalness:0});
  const edgeMat=new TH.LineBasicMaterial({color:0x5b6270});
  const glassMat=new TH.MeshStandardMaterial({color:0x7dd3fc,transparent:true,opacity:0.3,roughness:0.1,depthWrite:false});
  const box=(B,s0,s1,z0,z1,mat,thick,item,shown=true)=>{
    z1=Math.min(z1,top); const len=s1-s0, ht=z1-z0; if(len<0.01||ht<0.01) return;
    const geo=new TH.BoxGeometry(len,ht,Math.max(thick,0.25)), m=new TH.Mesh(geo,mat), mid=(s0+s1)/2;
    m.position.set(B.p0.x+B.u.x*mid, z0+ht/2, B.p0.y+B.u.y*mid);
    m.rotation.y=Math.atan2(-B.u.y,B.u.x);
    if(!shown) m.visible=false; else if(mat!==glassMat) m.add(new TH.LineSegments(new TH.EdgesGeometry(geo),edgeMat));
    m.userData.item=item; pick.push(m); g.add(m);
  };
  let maxH=0, b=null, gy=0;   // gy: the ground, under the model when it goes below the floor
  const addB=(x,y)=>{ if(!b) b={x0:x,x1:x,y0:y,y1:y}; else {b.x0=Math.min(b.x0,x);b.x1=Math.max(b.x1,x);b.y0=Math.min(b.y0,y);b.y1=Math.max(b.y1,y);} };
  for(const w of S.walls){
    if(w.invis) continue;
    const B=wallBodyWorld(w,nodeT), Hh=wh(w), Lb=B.L+B.ea+B.eb, mat=isSel('wall',w.id)?selMat:wallMat;
    maxH=Math.max(maxH,Hh); addB(w.a.x,w.a.y); addB(w.b.x,w.b.y);
    if(wallCut(w,cut)) continue;
    const Z0=Math.min(w.z0||0,Hh), me={type:'wall',id:w.id};
    const ops=S.openings.filter(o=>o.wallId===w.id).map(o=>{ const s0=clamp(o.pos,0,B.L)+B.ea, s1=clamp(o.pos+o.width,0,B.L)+B.ea, z0=clamp(o.sill,Z0,Hh), z1=clamp(o.head,z0,Hh); return {o,s0,s1,z0,z1}; }).filter(q=>q.s1-q.s0>0.01).sort((p,q)=>p.s0-q.s0);
    let cur=0;
    for(const q of ops){
      const s0=Math.max(q.s0,cur); if(q.s1<=cur) continue;
      const op={type:'open',id:q.o.id};
      if(s0>cur) box(B,cur,s0,Z0,Hh,mat,B.t,me);
      box(B,s0,q.s1,Z0,q.z0,mat,B.t,me); box(B,s0,q.s1,q.z1,Hh,mat,B.t,me);
      if(q.o.kind==='window') box(B,s0,q.s1,q.z0,q.z1,glassMat,0.4,op);
      box(B,s0,q.s1,q.z0,q.z1,glassMat,B.t+0.2,op,false);   // not drawn: the whole hole can be clicked
      cur=q.s1;
    }
    if(cur<Lb) box(B,cur,Lb,Z0,Hh,mat,B.t,me);
  }
  // boxes (cabinets, counters, shelves…)
  const boxMat=new TH.MeshStandardMaterial({color:0xa9b4c6,roughness:0.85,metalness:0}), badMat=new TH.MeshStandardMaterial({color:0xe05252,roughness:0.85,metalness:0});
  const tints=new Map(), own=bx=>{ const k=tint(bx,'#a9b4c6',.75); if(!tints.has(k)) tints.set(k,new TH.MeshStandardMaterial({color:new TH.Color(k),roughness:0.85,metalness:0})); return tints.get(k); };   // a box with a color keeps it while selected: the outline shows that
  T3.boxes.clear();
  T3.addBox=bx=>{
    const ht=bx.z1-bx.z0; if(ht<0.01||bx.w<0.01||bx.d<0.01||boxCut(bx,cut)) return false;
    const geo=new TH.BoxGeometry(bx.w,ht,bx.d), m=new TH.Mesh(geo,overlap(bx)?badMat:boxColor(bx)?own(bx):isSel('box',bx.id)?selMat:boxMat);
    m.position.set(bx.x+bx.w/2,bx.z0+ht/2,bx.y+bx.d/2);
    m.add(new TH.LineSegments(new TH.EdgesGeometry(geo),edgeMat)); g.add(m);
    m.userData.item={type:'box',id:bx.id}; pick.push(m); T3.boxes.set(bx.id,m); return true;
  };
  for(const bx of S.boxes){
    if(!T3.addBox(bx)) continue;
    maxH=Math.max(maxH,bx.z1); addB(bx.x,bx.y); addB(bx.x+bx.w,bx.y+bx.d);
  }
  // an imported STEP model: one mesh, made again only when there is other geometry or it moved
  if(S.underlay||T3.umesh){ const um=syncUnderlay3D(TH); if(T3.umesh){ const L=cut.length?cut.map(({a,dir,v})=>new TH.Plane(new TH.Vector3(...[0,2,1].map(k=>k===a?-dir:0)),dir*v)):null; for(const k of [T3.umesh,T3.uclear,...T3.umarks].flatMap(x=>x.material)) k.clippingPlanes=L; } if(um){ addB(um.bb[0],um.bb[1]); addB(um.bb[3],um.bb[4]); maxH=Math.max(maxH,um.bb[5]); gy=Math.min(0,um.bb[2]); } }
  // colored floors
  for(const f of S.fills){
    const col=new TH.Color(f.color), mat=new TH.MeshStandardMaterial({color:col,roughness:1,side:TH.DoubleSide,transparent:true,opacity:0.85});
    if(f.kind==='region'){
      const face=faceAt(f); if(!face) continue;
      const shape=new TH.Shape(face.poly.map(q=>new TH.Vector2(q.x,q.y)));
      const m=new TH.Mesh(new TH.ShapeGeometry(shape),mat); m.rotation.x=Math.PI/2; m.position.y=0.3; g.add(m);
    } else {
      const m=new TH.Mesh(new TH.PlaneGeometry(f.w,f.w),mat); m.rotation.x=Math.PI/2; m.position.set(f.x+f.w/2,0.35,f.y+f.w/2); g.add(m);
    }
  }
  for(const p of wiringSpots()){ addB(p.x,p.y); maxH=Math.max(maxH,p.z); }
  for(const z of zonesShown()){
    // where nobody may drill: a striped plate on the floor
    addB(z.x,z.y); addB(z.x+z.w,z.y+z.d);
    const m=new TH.Mesh(new TH.PlaneGeometry(z.w,z.d),new TH.MeshBasicMaterial({color:DARK.zone,transparent:true,opacity:0.22,side:TH.DoubleSide,depthWrite:false})), at=(x,y)=>new TH.Vector3(z.x+x,0.42,z.y+y), L=[[0,0],[z.w,0],[z.w,z.d],[0,z.d],[0,0]].flatMap((p,i,a)=>i?[at(...a[i-1]),at(...p)]:[]);
    for(let t=6,s=Math.max(6,(z.w+z.d)/60);t<z.w+z.d;t+=s) L.push(at(Math.max(0,t-z.d),Math.min(t,z.d)),at(Math.min(t,z.w),Math.max(0,t-z.w)));
    m.rotation.x=Math.PI/2; m.position.set(z.x+z.w/2,0.4,z.y+z.d/2); g.add(m,new TH.LineSegments(new TH.BufferGeometry().setFromPoints(L),new TH.LineBasicMaterial({color:DARK.zone,transparent:true,opacity:0.75})));
  }
  updateWires3D(); T3.room=b&&[b.x0,b.y0,gy,b.x1,b.y1,maxH||96];
  if(!b) b={x0:-120,x1:120,y0:-120,y1:120};
  const ext=Math.max(b.x1-b.x0,b.y1-b.y0,48), cx=(b.x0+b.x1)/2, cz=(b.y0+b.y1)/2;
  // ground + grid
  const gStep=(()=>{ let st=G(); while(ext*3/st>240) st*=2; return st; })();
  const gN=Math.ceil(ext*3/gStep/2)*2, gSize=gN*gStep;
  const grid=new TH.GridHelper(gSize,gN,0x353b46,0x262a31);
  grid.position.set(Math.round(cx/gStep)*gStep,gy+0.05,Math.round(cz/gStep)*gStep); g.add(T3.grid=grid); grid.userData.half=gSize/2;
  const ground=new TH.Mesh(new TH.PlaneGeometry(gSize,gSize),new TH.MeshStandardMaterial({color:0x1b1e24,roughness:1}));
  ground.rotation.x=-Math.PI/2; ground.position.set(grid.position.x,gy-0.05,grid.position.z); g.add(ground);
  T3.scene.add(g); T3.group=g; T3.selKey=selKey(); syncCutaway(); syncParts();
  if(fitCam){
    flyReset(); if(T3.flown){ T3.flown=false; T3.orb.phi=0.95; }
    T3.orb.target.set(cx,(maxH||96)*0.35,cz);
    T3.orb.dist=ext*1.25/Math.tan(20*Math.PI/180)*0.75+ (maxH||96);
    T3.fitted=true;
  }
}
// These boxes moved or changed size: rebuild just them (while dragging).
export function updateBoxes3D(list){
  for(const b of list){
    const m=T3.boxes.get(b.id); if(m){ T3.group.remove(m); T3.pick.splice(T3.pick.indexOf(m),1); m.traverse(x=>x.geometry.dispose()); T3.boxes.delete(b.id); }
    T3.addBox(b);
  }
}
// The wires and pipes, as tubes: one mesh per color, and the same again faintly through whatever is in front of them. Ducts are
// see-through. In the scene on their own, so that dragging one only makes these again.
export function updateWires3D(){
  const TH=THREE, by=new Map(); if(!T3) return;
  for(const m of T3.wires||[]){ T3.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
  T3.wires=[]; T3.bars=[];
  for(const {w,pts,bad,R} of wires3D()){
    pts.forEach((p,i)=>{ if(i) T3.bars.push([[pts[i-1].x,pts[i-1].y,pts[i-1].z],[p.x,p.y,p.z],R]); });
    const soft=w.sys==='duct', col=bad?DARK.bad:DARK.wire[w.sys], key=col+soft, N=R>0.6?14:6; if(!by.has(key)) by.set(key,{col,soft,pos:[],nor:[],idx:[]});
    const {pos,nor,idx}=by.get(key), v=pts.map(p=>new TH.Vector3(p.x,p.z,p.y)), past=(i,at)=>R<0.5||i!==at?R*0.8:0;   // a little longer, so that corners are closed
    for(let i=1;i<v.length;i++){
      const d=v[i].clone().sub(v[i-1]), L=d.length(); if(L<1e-6) continue; d.divideScalar(L);
      const a=new TH.Vector3(Math.abs(d.y)<0.9?0:1,Math.abs(d.y)<0.9?1:0,0).cross(d).normalize(), b=d.clone().cross(a), k=pos.length/3, ends=[v[i-1].clone().addScaledVector(d,-past(i,1)),v[i].clone().addScaledVector(d,past(i,v.length-1))];
      for(const e of ends) for(let n=0;n<N;n++){ const t=n/N*Math.PI*2, o=a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b,Math.sin(t)); nor.push(o.x,o.y,o.z); pos.push(e.x+o.x*R,e.y+o.y*R,e.z+o.z*R); }
      for(let n=0;n<N;n++){ const p=k+n, q=k+(n+1)%N; idx.push(p,q,p+N,q,q+N,p+N); }
      for(const s of [0,N]) for(let n=2;n<N;n++) idx.push(k+s,k+s+n-1,k+s+n);
    }
  }
  for(const {col,soft,pos,nor,idx} of by.values()) for(const faint of [false,true]){
    const geo=new TH.BufferGeometry(); geo.setAttribute('position',new TH.Float32BufferAttribute(pos,3)); geo.setAttribute('normal',new TH.Float32BufferAttribute(nor,3)); geo.setIndex(idx);
    const m=new TH.Mesh(geo,faint?new TH.MeshBasicMaterial({color:col,transparent:true,opacity:soft?0.16:0.45,depthTest:false,depthWrite:false}):new TH.MeshStandardMaterial({color:col,emissive:col,emissiveIntensity:0.35,roughness:0.7,metalness:0,side:TH.DoubleSide,...(soft?{transparent:true,opacity:0.4,depthWrite:false}:{})}));
    m.renderOrder=faint?2:0; T3.scene.add(m); T3.wires.push(m);
  }
}
// The STEP model in 3D. It lives in the scene, not in T3.group, so ordinary edits don't rebuild it. The mesh has every
// part, also hidden and removed ones; which are drawn is only a matter of which triangles its index lists: first the parts that show
// solid (T3.umesh draws those), then the ones that were made transparent (T3.uclear).
const CLEAR=0.16;   // how much of a transparent part shows
function syncUnderlay3D(TH){
  const all=allParts(), w=S.underlay?world():null, key=all?all.key:'';
  if(T3.ukey!==key){
    if(T3.umesh){ for(const m of [T3.umesh,T3.uclear,...T3.umarks]){ T3.scene.remove(m); m.geometry.dispose(); for(const k of [m.material].flat()) k.dispose(); } T3.umesh=null; }
    T3.ukey=key; T3.ushown=null; if(!all) return null;
    let nv=0, ni=0; T3.uat=new Map(); for(const it of all.items){ T3.uat.set(it,nv); nv+=it.pos.length/3; ni+=it.idx.length; }
    const pos=new Float32Array(nv*3), idx=new Uint32Array(ni); let i0=0;
    for(const [it,v0] of T3.uat){
      const p=it.pos; for(let i=0;i<p.length;i+=3){ const o=v0*3+i; pos[o]=p[i]; pos[o+1]=p[i+2]; pos[o+2]=p[i+1]; }   // plan x, height, plan y
      for(let i=0;i<it.idx.length;i++) idx[i0+i]=it.idx[i]+v0;
      i0+=it.idx.length;
    }
    const geo=new TH.BufferGeometry(); geo.setAttribute('position',new TH.BufferAttribute(pos,3)); geo.setIndex(new TH.BufferAttribute(idx,1)); geo.computeVertexNormals();
    const look=(color,o)=>new TH.MeshStandardMaterial({color,roughness:0.85,metalness:0,side:TH.DoubleSide,...o}), over={polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2};
    const again=(mat,order)=>{   // the same triangles, of which it draws others
      const g=new TH.BufferGeometry(); for(const a of ['position','normal']) g.setAttribute(a,geo.attributes[a]); g.setIndex(geo.index); g.boundingSphere=new TH.Sphere(new TH.Vector3(),Infinity);
      const m=new TH.Mesh(g,mat); m.visible=false; m.frustumCulled=false; m.renderOrder=order; T3.scene.add(m); return m;
    };
    T3.umesh=new TH.Mesh(geo,look(0x747e8d)); T3.umesh.renderOrder=-1; T3.scene.add(T3.umesh);
    T3.uclear=again(look(0xa3acb9,{transparent:true,opacity:CLEAR,depthWrite:false}),0);
    // Marked parts are the same triangles again in another color, over the model; selected ones also faintly through what is in front of
    // them. A transparent part gets a lighter one that you can see through.
    const thin={...over,transparent:true,opacity:0.3,depthWrite:false}, far={depthTest:false,depthWrite:false,transparent:true};
    T3.umarks=[[over,thin],[{...far,opacity:0.3},{...far,opacity:0.12}]].map((L,k)=>again(L.flatMap(o=>[look(0x60a5fa,o),look(0x8fbdf2,o)]),k));
  }
  if(!all) return null;
  const l=looks();
  if(T3.ushown!==l.key){
    const ix=T3.umesh.geometry.index; let n=0; T3.urange=new Map();
    for(const [L,m] of [[l.solid,T3.umesh],[l.clear,T3.uclear]]){
      const from=n; for(const it of L){ const v0=T3.uat.get(it), I=it.idx; T3.urange.set(it,[n,I.length]); for(let i=0;i<I.length;i++) ix.array[n+i]=I[i]+v0; n+=I.length; }
      m.geometry.setDrawRange(from,n-from); m.visible=n>from;
    }
    ix.needsUpdate=true; T3.ushown=l.key; markParts3D([],null);
  }
  return w;
}
// How the model looks: solid, so that what you see is what you click. Or all of it see-through, when that was chosen (ui/cutaway.js):
// only from outside, because inside it is a room, not a ghost of one, and not for the tools that land on what they click.
function solid3D(){
  const m=T3.umesh.material, solid=!(S.underlay&&S.underlay.ghost)||lineTool()||tool==='dim'||T3.inside||T3.low;
  if(m.transparent===solid){ m.transparent=!solid; m.opacity=solid?1:0.55; m.depthWrite=solid; m.color.set(solid?0x747e8d:0xa3acb9); m.needsUpdate=true; }
}
// Color these parts of the model (from world()): the selected ones, and the one under the pointer.
export function markParts3D(picked,over){
  if(!T3||!T3.umesh) return; const from=T3.uclear.geometry.drawRange.start;
  for(const [i,m] of T3.umarks.entries()){
    const g=m.geometry; g.clearGroups();
    for(const [L,k] of [[picked,0],[!i&&over&&!picked.includes(over)?[over]:[],1]]) for(const it of L){ const r=T3.urange.get(it); if(r) g.addGroup(r[0],r[1],k+(r[0]>=from&&T3.uclear.visible?2:0)); }
    m.visible=g.groups.length>0;
  }
}
