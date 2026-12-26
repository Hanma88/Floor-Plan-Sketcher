// Flying through the 3D view with the keys, like in a game: the arrow keys or W A S D, Space for straight up and Ctrl for straight
// down (also R and F, or Page Up and Page Down), Shift for faster. Also when something is selected: with Alt the arrow keys move
// that. While a key is down, a drag steers (view3d.js).
// Outside you fly freely: forward goes where you look, also through the ground and on below it, and left and right go around the
// plan, as a drag does, or steer when you are flying already. Inside (between the walls, or in the imported model) you walk:
// forward stays at the height you are at, and left and right turn your head.
// Coming down from above into the plan, forward lands: at eye height it levels out, however often the key is let go on the way.
// Inside that flight is over: a van is so narrow that a key still held would take you out through the other side.
// The keys are taken by their place on the keyboard (e.code); the number pad's arrows work too.
import { mode, shift } from '../state.js';
import { $ } from '../dom.js';
import { clamp } from '../geom.js';
import { close3D, eyeAt, inside3D, leads3D, move3D, render3D, T3, turn3D, view3D } from '../render/view3d.js';

const UP=['up',1], DOWN=['up',-1];
const KEYS={ArrowUp:['go',1],ArrowDown:['go',-1],ArrowLeft:['turn',-1],ArrowRight:['turn',1],KeyW:['go',1],KeyS:['go',-1],KeyA:['side',-1],KeyD:['side',1],
  Space:UP,' ':UP,KeyR:UP,PageUp:UP,ControlLeft:DOWN,ControlRight:DOWN,Control:DOWN,KeyF:DOWN,PageDown:DOWN};
const WALK=60, EYE=60, TURN=1.4;   // inches a second, inches above the floor, and how fast left and right turn (radians a second)
const IN=12;                       // a flight ends at least this far (inches) behind the wall it came through
const LEVEL=1.48, SOFT=0.09;       // looking almost straight ahead; how long it takes to get up to speed and to stop, in seconds
const NARROW=40, WIDE=62;          // how much the view takes in from top to bottom, outside and close by (degrees)
const WAIT=0.15, YOUNG=0.5;        // Ctrl alone starts to move after WAIT, and up to YOUNG another key makes it a shortcut (seconds)
const held=new Map(), v={go:0,side:0,up:0,turn:0};   // the keys that fly now (dir 0: that flight is over), and how fast it is moving
const mine=new Set();                                // the keys that went down to fly, until they are let go
let walk=false, look=false, flight=false, before=0, frame=0;   // walk: forward stays level. look: left and right turn your head. flight: forward started at eye height or higher, so it lands when it leads in

const wake=()=>{ if(!frame){ before=0; frame=requestAnimationFrame(tick); } };
// A key went down: true when it is one that flies now.
// Ctrl flies too, but with most other keys it is a shortcut (Ctrl+Z), and with S, A and D it can be either: soon after Ctrl went
// down on its own they save, select everything and duplicate, later they fly. h.alone: no other key was flying when it went down.
export function flyDown(e){
  const k=KEYS[e.code]||KEYS[e.key], ctrl=e.key==='Control', dive=[...held.values()].find(h=>h.ctrl);
  if(!e.repeat) mine.delete(e.code);
  else if(mine.has(e.code)&&(held.has(e.code)||mode!=='3d')){ e.preventDefault(); return true; }   // still down: it flies on, also when Alt is pressed meanwhile, and does nothing in another view
  if(!k||e.altKey||e.metaKey){ if(e.key!=='Shift') noDive(); return false; }
  if(mode!=='3d'||!T3||(ctrl?e.repeat:e.ctrlKey&&!dive)) return false;   // (Ctrl that was used for a shortcut stays one)
  if(dive&&!ctrl){ if(dive.alone&&dive.age<YOUNG&&/^Key[SAD]$/.test(e.code)){ noDive(); return false; } dive.alone=false; }
  e.preventDefault(); mine.add(e.code);
  if(k[0]==='go'){ const z=eyeAt()[2]-EYE; walk=inside3D()&&!(T3.coming&&z>0.01&&view3D().sight[2]<0); flight=!walk&&z>-0.01; } else if(k[0]==='turn') look=close3D()||T3.lost;
  const h={axis:k[0],dir:k[1]}, {theta,phi,dist,target}=T3.orb;
  if(ctrl) Object.assign(h,{ctrl,alone:!flying(),age:0,was:{theta,phi,dist,target:target.clone(),eye:eyeAt(),flown:T3.flown,coming:T3.coming}});
  held.set(e.code,h); wake(); return true;
}
// It is let go. A quick tap on Ctrl was over before it moved: then it goes down now, as far as a tap on Space goes up.
export function flyUp(e){
  const h=held.get(e.code); mine.delete(e.code);
  if(h&&h.ctrl&&h.alone&&h.age<WAIT){ h.alone=false; h.left=Math.max(h.age,1/60); } else held.delete(e.code);
}
// Ctrl was meant for something else, a shortcut or a click: it stops going down. When it had only just begun, and nothing else moved
// meanwhile, the view goes back to where it was.
export function noDive(){
  for(const [c,h] of held) if(h.ctrl){
    const o=T3.orb, w=h.was, E=eyeAt(); held.delete(c);
    if(h.alone&&h.age<YOUNG&&o.theta===w.theta&&o.phi===w.phi&&Math.hypot(E[0]-w.eye[0],E[1]-w.eye[1])<1e-6){ v.up=0; o.dist=w.dist; o.target.copy(w.target); T3.flown=w.flown; T3.coming=w.coming; wake(); }
  }
}
export const flying=()=>[...held.values()].some(h=>h.dir), gliding=()=>!!frame;   // gliding: the picture is still moving, also after the key was let go
export const flyStop=()=>held.clear();   // the window lost the keyboard: it coasts to a stop
const halt=()=>{ held.clear(); for(const a in v) v[a]=0; if(T3) T3.landing=false; };
// For Fit and another plan: it stands still, and sees as much as from outside.
export function flyReset(){ halt(); if(T3) T3.fov=NARROW; }
// The view went inside or outside some other way (the wheel, a drag): the picture gets wider or narrower.
export const settle3D=()=>{ if(T3&&T3.fov!==(close3D()?WIDE:NARROW)) wake(); };

// Far away it goes faster, or getting there would take forever.
function pace(E){ const r=T3.room; if(!r) return WALK*4; return Math.min(4000,WALK+1.2*Math.hypot(...[0,1,2].map(i=>Math.max(r[i]-E[i],0,E[i]-r[i+3])))); }

function tick(t){
  frame=0; if(mode!=='3d'||!T3){ halt(); return; }
  if($('#modal').style.display==='flex') held.clear();
  const dt=before?clamp((t-before)/1000,0.001,0.1):1/60, soft=1-Math.exp(-dt/SOFT), o=T3.orb, want={go:0,side:0,up:0,turn:0}; let on=flying(); before=t;
  for(const [c,h] of held){
    if(h.dir&&h.axis!=='turn') look=true;
    if(h.ctrl){ h.age+=dt; if(h.alone&&h.age<WAIT) continue; if('left' in h&&(h.left-=dt)<-dt/2){ held.delete(c); continue; } }
    want[h.axis]=clamp(want[h.axis]+h.dir,-1,1);
  }
  const speed=pace(eyeAt())*(shift?3:1), full={go:speed,side:speed,up:speed*0.6,turn:TURN};
  for(const a in v){ const to=want[a]*full[a]; v[a]+=(to-v[a])*soft; if(!to&&Math.abs(v[a])<full[a]*0.01) v[a]=0; if(v[a]) on=true; }
  if(v.turn) turn3D(v.turn*dt,0,look);
  if(v.go||v.side||v.up){
    const {ahead,right,sight}=view3D(), s=v.go*dt, d=[0,1].map(i=>(walk?ahead[i]:sight[i])*s+right[i]*v.side*dt), was=eyeAt(), z=was[2]; let up=v.up*dt;
    if(!walk&&s){
      const to=z+sight[2]*s, land=flight&&s>0&&z>EYE-0.01&&to<EYE&&leads3D(was,sight); up+=(land?EYE:to)-z;
      if(land&&z>EYE+0.01&&!T3.down) T3.landing=true;
    }
    move3D([...d,up]); if(v.up) T3.coming=false;
    const E=eyeAt(); if(flight&&s>0&&E[2]<=EYE+0.01&&inside3D(E)&&inside3D([E[0]-ahead[0]*IN,E[1]-ahead[1]*IN,E[2]])){ flight=false; walk=true; for(const h of held.values()) if(h.axis==='go') h.dir=0; }
  }
  if(T3.landing){ turn3D(0,(LEVEL-o.phi)*(1-Math.exp(-dt/0.35)),true); if(LEVEL-o.phi<0.003) T3.landing=false; else on=true; }   // and then it looks ahead
  const fov=close3D()?WIDE:NARROW, gap=fov-T3.fov; T3.fov=Math.abs(gap)<0.1?fov:T3.fov+gap*(1-Math.exp(-dt/0.15));
  if(on||T3.fov!==fov) frame=requestAnimationFrame(tick); render3D(); T3.hover();
}
