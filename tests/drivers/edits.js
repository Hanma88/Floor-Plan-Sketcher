// About 50 scripted edits in the plan, side views and 3D. The runner opens the plan-text dialog at
// the marker line (the toolbar button in the original, File > Paste plan text in the app).
btn('#views button[data-mode="plan"]'); btn('#clearBtn'); btn('#fitBtn'); cp('cleared');
key('w'); for(const [x,y] of [[100,100],[300,100],[300,250],[100,250],[100,100]]) click(x,y); cp('room');
click(450,100); pe(cv,'pointermove',450,300); key('9'); $('#lenBox').value="9'6"; key('Enter',{},$('#lenBox')); key('Escape'); cp('typed length');
btn('[data-tool="door"]'); click(200,100); cp('door');
btn('[data-tool="window"]'); click(300,175); cp('window');
btn('[data-tool="box"]'); dragp(cv,[[130,130],[160,145],[200,160]]); cp('box');
key('b'); click(250,200); cp('fill room');
btn('[data-tool="fill"]'); fills('cell'); dragp(cv,[[500,400],[510,400],[520,400]]); fills('area'); cp('fill cells');
key('t'); click(180,220); await sleep(20); $('#labelBox').value='KITCHEN'; key('Enter',{},$('#labelBox')); cp('text');
key('d'); click(100,320); click(300,320); click(200,350); cp('measure');
key('v'); click(200,250); cp('select wall'); key('f'); cp('flip');
dragp(cv,[[200,250],[200,262],[200,282]]); cp('drag wall');
dragp(cv,[[80,80],[200,120],[320,140]],{shift:true}); cp('shift marquee');
key('Delete'); cp('delete');
key('z',{ctrlKey:true}); key('z',{ctrlKey:true}); cp('undo x2'); key('y',{ctrlKey:true}); cp('redo');
pe(cv,'pointermove',620,520); pe(cv,'pointerdown',620,520); if(old) await sleep(2000); pe(cv,'pointermove',700,600); cp('marquee open'); pe(cv,'pointerup',700,600); cp('marquee done');
click(300,175); cp('select window'); change('#oW',"3'"); cp('window width');
click(100,175); cp('select wall 2'); change('#pLen',"15'"); cp('wall length'); change('#pH',"9'"); cp('wall height');
key('a',{ctrlKey:true}); cp('select all'); btn('#imgBtn'); log.push('img '+h($('#expImg').src)); btn('#mClose');
key('Escape'); change('#sGridUnit','ft'); change('#sGrid','1'); cp('grid ft'); change('#sFmt','in'); cp('fmt in'); change('#sAlign','center'); cp('centered walls');
change('#sFmt','ftin'); change('#sAlign','inside'); change('#sGridUnit','in'); change('#sGrid','6');
key('+'); cp('zoom in'); cv.dispatchEvent(new WheelEvent('wheel',{deltaY:120,clientX:cv.getBoundingClientRect().left+300,clientY:cv.getBoundingClientRect().top+300,bubbles:true,cancelable:true})); cp('wheel');
dragp(cv,[[60,600],[90,620],[120,640]],{button:1}); cp('middle pan');
pe(cv,'pointermove',620,600); pe(cv,'pointerdown',620,600); if(!old) await sleep(2000); pe(cv,'pointermove',650,590); pe(cv,'pointermove',660,570); cp('hand pan'); pe(cv,'pointerup',660,570); cp('hand pan done');
btn('#fitBtn'); cp('fit');
for(const m of ['front','right']){
  btn(`#views button[data-mode="${m}"]`); cp(m);
  click(377,330); cp(m+' click');
  const ys=[]; for(let y=120;y<560;y+=8) ys.push(y);
  let found=null; for(const y of ys){ pe(cv,'pointermove',377,y); if(cv.style.cursor==='ns-resize'){found=y;break;} }
  log.push(m+' edge at '+found);
  if(found){ dragp(cv,[[377,found],[377,found-20],[377,found-40]]); cp(m+' drag height'); }
}
btn('#views button[data-mode="3d"]'); await wait3d(); cp('3d');
// The right button turns the view here and the middle one moves it; in the original it was the left and the right one.
const c3=$('#cv3'); dragp(c3,[[300,300],[340,310],[380,330]],{button:old?0:2}); cp('3d orbit');
dragp(c3,[[300,300],[320,320]],{button:old?2:1}); cp('3d pan');
c3.dispatchEvent(new WheelEvent('wheel',{deltaY:-200,bubbles:true,cancelable:true})); cp('3d wheel');
btn('#zoomIn'); cp('3d zoom btn'); btn('#fitBtn'); cp('3d fit');
btn('#views button[data-mode="plan"]'); cp('back to plan');
//--- open plan text ---
const txt=$('#projTxt').value; log.push('save text '+h(txt.replace(/"i[0-9a-z]{7,}"/g,'"id"'))); btn('#loadProj');
//--- wait for the plan to open ---
cp('open pasted');
btn('#clearBtn'); cp('clear'); key('z',{ctrlKey:true}); cp('undo clear');
btn('#exampleBtn'); cp('example');
