// Length formatting (fmt) and parsing (parseLen) in feet and inches.
import { S } from './state.js';

// The longest that can be typed, in inches (more than a mile and a half), and how far out anything in a plan can be. With numbers far beyond
// that, like from a key that got stuck, whatever adds one to them (the lines of the grid) never gets anywhere, and the app stands still.
export const LONGEST=1e5, FAR=1e6;

export const FR={'1/2':'½','1/4':'¼','3/4':'¾','1/8':'⅛','3/8':'⅜','5/8':'⅝','7/8':'⅞'};
export const gcd=(a,b)=>b?gcd(b,a%b):a;
export function fracIn(x){
  const whole=Math.floor(x+1e-6), f=x-whole;
  if(f<1e-6) return String(whole);
  for(const d of [2,4,8,16]){
    const n=Math.round(f*d);
    if(Math.abs(n/d-f)<1e-6){
      if(n===d) return String(whole+1);
      const g=gcd(n,d), key=(n/g)+'/'+(d/g);
      if(FR[key]) return (whole?whole:'')+FR[key];
      return whole?whole+' '+key:key;
    }
  }
  return (Math.round(x*100)/100).toString();
}
export const fmt=inches=>lengthText(inches,S.settings.prec);
// The same, rounded to p instead of the "Round to" setting.
export function lengthText(inches,p){
  const v=Math.round(Math.abs(inches)/p)*p;
  if(S.settings.fmt==='in') return fracIn(v)+'"';
  let ft=Math.floor(v/12+1e-9), inch=v-ft*12;
  if(inch>12-1e-6){ft++;inch=0;}
  if(inch<1e-6) inch=0;
  if(ft===0) return fracIn(inch)+'"';
  return ft+"'-"+fracIn(inch)+'"';
}
// Heights can be below the floor when a model goes lower than it: −1'-2".
export const fmtZ=v=>{ const t=fmt(v); return v<0 && t!==fmt(0)?'−'+t:t; };
export function parseZ(str){ const t=String(str).trim(), neg=/^[-−]/.test(t), v=parseLen(neg?t.slice(1):t); return neg?-v:v; }
export const UF={'½':' 1/2','¼':' 1/4','¾':' 3/4','⅛':' 1/8','⅜':' 3/8','⅝':' 5/8','⅞':' 7/8'};
export function parseNum(s){
  s=s.replace(/-/g,' ').trim();
  if(!s) return 0;
  let tot=0;
  for(const p of s.split(/\s+/)){
    if(/^\d+\/\d+$/.test(p)){const [n,d]=p.split('/').map(Number); if(!d) return NaN; tot+=n/d;}
    else if(/^\d*\.?\d+$/.test(p)) tot+=parseFloat(p);
    else return NaN;
  }
  return tot;
}
export function parseLen(str){ const v=readLen(str); return Math.abs(v)<=LONGEST?v:NaN; }
// What to say about something typed that parseLen or parseZ could not use: what the box usually says, or that it is too long.
export const TOO_LONG='That is too long. The most is 8,333 feet';
export const noLen=(str,usual)=>readLen(String(str).trim().replace(/^[-−]/,''))>LONGEST?TOO_LONG:usual;
function readLen(str){
  let s=String(str).toLowerCase().trim();
  for(const k in UF) s=s.split(k).join(UF[k]);
  s=s.replace(/[’′‘`]/g,"'").replace(/[”″“]/g,'"').replace(/''/g,'"');
  s=s.replace(/\s*(feet|foot|ft)\b/g,"'").replace(/\s*(inches|inch|in)\b/g,'"').trim();
  if(!s) return NaN;
  if(s.includes("'")){
    const i=s.indexOf("'");
    const f=parseNum(s.slice(0,i));
    const n=parseNum(s.slice(i+1).replace(/"/g,''));
    return f*12+n;
  }
  if(s.includes('"')) return parseNum(s.replace(/"/g,''));
  const n=parseNum(s);
  return S.settings.gridUnit==='ft'?n*12:n;
}
