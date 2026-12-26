// How a box looks: the name and color given to it. On the box: `label` and `color`. (`name` is something else: it
// marks a box made from a part of an imported model.) Both come from plan files, so they are checked here.
import { P } from '../state.js';

// No red: that is how a box looks that goes into the model.
export const BOX_COLORS=['#3b82f6','#14b8a6','#22c55e','#eab308','#f97316','#a16207','#a855f7','#ec4899'];
export const boxName=b=>typeof b.label==='string'?b.label.trim():'';
export const boxColor=b=>typeof b.color==='string'&&/^#[0-9a-f]{6}$/i.test(b.color)?b.color.toLowerCase():null;
// The box's color laid over the color it would have had: k is how much of it.
export function tint(b,base,k){
  const col=boxColor(b); if(!col) return base;
  const at=(s,i)=>parseInt(s.slice(i,i+2),16); return '#'+[1,3,5].map(i=>Math.round(at(col,i)*k+at(base,i)*(1-k)).toString(16).padStart(2,'0')).join('');
}
// The biggest part of a rectangle {x, y, w, h} that is left when others lie over it.
export function clearOf(r,covers){
  for(const c of covers){
    const x1=r.x+r.w, y1=r.y+r.h, cx=c.x+c.w, cy=c.y+c.h; if(c.x>=x1||cx<=r.x||c.y>=y1||cy<=r.y) continue;
    r=[{...r,w:c.x-r.x},{...r,x:cx,w:x1-cx},{...r,h:c.y-r.y},{...r,y:cy,h:y1-cy}].reduce((a,b)=>Math.max(0,b.w)*Math.max(0,b.h)>Math.max(0,a.w)*Math.max(0,a.h)?b:a);
  }
  return r;
}
// A line of small text with something behind it, so it can be read on anything. room: left out when it is wider.
export function smallText(c,x,y,text,col,room=Infinity){
  c.setLineDash([]); c.font='600 10px system-ui,sans-serif'; c.textAlign='center'; c.textBaseline='middle';
  const w=c.measureText(text).width; if(w+8>=room) return;
  c.fillStyle=P.bg; c.globalAlpha=0.75; c.fillRect(x-w/2-3,y-7,w+6,14); c.globalAlpha=1; c.fillStyle=col; c.fillText(text,x,y+0.5);
}
const NAME='600 12px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', SMALL='600 10px system-ui,sans-serif';
// The longest beginning of a text that fits together with a … after it. A long one is halved first: taking off one letter at a time takes
// minutes when a text is as long as a book.
export function cutTo(text,fits){
  let n=text.length; if(n>200){ let ok=0; while(n-ok>1){ const m=(ok+n)>>1; if(fits(text.slice(0,m)+'…')) ok=m; else n=m; } }
  let t=text.slice(0,n); while(t&&!fits(t+'…')) t=t.slice(0,-1); return t;
}
// Shorten a text to a width, or '' when nothing readable is left.
export function shorten(c,text,w){
  if(c.measureText(text).width<=w) return text;
  const t=cutTo(text,s=>c.measureText(s).width<=w).trimEnd(); return t.length<2?'':t+'…';
}
// The part of a box (rectangle r) to write its name in: clear of what covers it, and of the measurements in `lines` too if
// the whole name still fits then. null when only a piece of the name would fit.
export function nameRoom(c,r,name,covers,lines){
  c.save(); c.font=NAME; const w=c.measureText(name).width+10; c.restore();
  return [clearOf(r,[...covers,...lines]),clearOf(r,covers)].find(q=>(q.w>=w&&q.h>=15)||(q.h>=w&&q.w>=15&&q.h>q.w))||null;
}
// The name in the middle of a rectangle, with a smaller line under it when there is room; sideways in a tall narrow one.
// Returns the space it took, or null when there was no room for it.
export function nameIn(c,r,name,sub,col){
  c.save(); c.setLineDash([]); c.font=NAME;
  const turn=r.h>r.w&&c.measureText(name).width>r.w-10, w=(turn?r.h:r.w)-10, h=turn?r.w:r.h, t=h<15||w<12?'':shorten(c,name,w); if(!t){ c.restore(); return null; }
  const tw=c.measureText(t).width; c.font=SMALL; const sw=sub&&h>=30?c.measureText(sub).width:Infinity, two=sw<=w, bw=Math.max(tw,two?sw:0)+8, bh=two?29:16;
  c.translate(r.x+r.w/2,r.y+r.h/2); if(turn) c.rotate(-Math.PI/2);
  c.fillStyle=P.bg; c.globalAlpha=.75; c.fillRect(-bw/2,-bh/2,bw,bh); c.globalAlpha=1; c.textAlign='center'; c.textBaseline='middle';
  c.font=NAME; c.fillStyle=col||P.label; c.fillText(t,0,(two?-6:0)+.5);
  if(two){ c.font=SMALL; c.fillStyle=col||P.dim; c.fillText(sub,0,8.5); }
  c.restore(); return turn?{x:r.x+r.w/2-bh/2,y:r.y+r.h/2-bw/2,w:bh,h:bw}:{x:r.x+r.w/2-bw/2,y:r.y+r.h/2-bh/2,w:bw,h:bh};
}
