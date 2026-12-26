// Helpers shared by the parity drivers. Runs inside the page. Each checkpoint (cp) records hashes of
// the canvas, the 3D canvas, the Selected panel, the hint, the saved plan (ids renumbered) and the toast.
const h=s=>{let a=2166136261>>>0; for(let i=0;i<s.length;i++){a^=s.charCodeAt(i); a=Math.imul(a,16777619)>>>0;} return a.toString(16);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const $=s=>document.querySelector(s), cv=$('#cv');
const norm=()=>{ const m=new Map(); return (localStorage.getItem('floorplan-sketcher')||'').replace(/"i[0-9a-z]{7,}"/g,s=>{ if(!m.has(s)) m.set(s,'#'+m.size); return '"'+m.get(s)+'"'; }); };
// Different from the original on purpose: Select's hints and the 3D view's (side views and 3D can do more, and dragging and press-and-hold on
// empty space are swapped), and rows and buttons added to the Selected panel, which are marked class="extra".
const hint=()=>{ const t=$('#hint').innerHTML, m=/^(<b>\d+ selected<\/b> · )?<b>(Select|\w+ view|3D preview)<\/b>: (click to pick|drag|hold the right mouse button)/.exec(t); return m?(m[1]||'')+(m[2]==='Select'?'select hint':m[2].startsWith('3D')?'3D hint':'side view hint'):t; };
// Its buttons, tick boxes and explanations are elsewhere now (the menu of a right click, the help), and a box's sizes have plainer names.
const PLAIN={'Width (left–right)':'Side to side','Depth (top–bottom)':'Front to back'};
const panel=()=>{ const c=$('#selPanel').cloneNode(true); c.querySelectorAll('.extra,.btnrow,p.muted').forEach(n=>n.remove()); c.querySelectorAll('.row').forEach(r=>{ const l=r.querySelector('label'); if(r.querySelector('[type=checkbox]')) r.remove(); else if(l&&PLAIN[l.textContent]) l.textContent=PLAIN[l.textContent]; }); return c.innerHTML.replace(/\s+/g,' ').replace(/> </g,'><').trim(); };
const old=!!window.__old;   // this is the original app
const fills=k=>{ if(old) change('#sFillMode',k); else btn('#toolBox [data-fills="'+k+'"]'); };   // what the Fill tool fills
const log=window.__log||(window.__log=[]);
const cp=name=>{ const c3=$('#cv3'); log.push(name+' | '+[cv.width+'x'+cv.height, h(cv.toDataURL()), c3&&c3.style.display==='block'?h(c3.toDataURL()):'-', h(panel()), h(hint()), h(norm()), $('#toast').textContent].join(' ')); };
const pe=(el,type,x,y,o={})=>{ const r=el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:1,pointerType:'mouse',isPrimary:true,button:o.button??0,buttons:type==='pointerup'?0:1,clientX:r.left+x,clientY:r.top+y,shiftKey:!!o.shift})); };
const click=(x,y,o)=>{ pe(cv,'pointermove',x,y,o); pe(cv,'pointerdown',x,y,o); pe(cv,'pointerup',x,y,o); };
const dragp=(el,pts,o)=>{ pe(el,'pointermove',pts[0][0],pts[0][1],o); pe(el,'pointerdown',pts[0][0],pts[0][1],o); for(const p of pts.slice(1)) pe(el,'pointermove',p[0],p[1],o); const l=pts[pts.length-1]; pe(el,'pointerup',l[0],l[1],o); };
const key=(k,o={},t=window)=>t.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true,...o}));
const btn=s=>$(s).click();
const change=(s,v)=>{ const el=$(s); el.value=v; el.dispatchEvent(new Event('change',{bubbles:true})); };
const scan=()=>{ const f={}; for(let x=40;x<=720;x+=12) for(let y=40;y<=640;y+=3){ pe(cv,'pointermove',x,y); const c=cv.style.cursor; if(!f[c]) f[c]=[x,y]; } return f; };
const wait3d=async()=>{ for(let i=0;i<100;i++){ const c3=$('#cv3'); if(c3&&c3.style.display==='block') break; await sleep(100); } await sleep(300); };
