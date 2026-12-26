// Side-view edits: find wall tops, openings and box sides by scanning the cursor, then drag them.
btn('#views button[data-mode="plan"]'); btn('#exampleBtn');
btn('[data-tool="box"]'); dragp(cv,[[230,300],[260,310],[300,330]]);
key('v'); btn('#views button[data-mode="plan"]'); cp('plan with box');
for(const m of ['front','back','left']){
  // Fit first: after opening a plan the app resets each side view's zoom; the original keeps the old one.
  btn(`#views button[data-mode="${m}"]`); btn('#fitBtn'); cp(m);
  const f=scan(); log.push(m+' cursors '+JSON.stringify(f));
  if(f['ns-resize']){ const [x,y]=f['ns-resize']; dragp(cv,[[x,y],[x,y-15],[x,y-30]]); cp(m+' drag ns'); }
  const f2=scan();
  if(f2['move']){ const [x,y]=f2['move']; dragp(cv,[[x,y],[x+18,y-9],[x+30,y-12]]); cp(m+' drag opening'); }
  const f3=scan();
  if(f3['ew-resize']){ const [x,y]=f3['ew-resize']; dragp(cv,[[x,y],[x+15,y],[x+25,y]]); cp(m+' drag ew'); }
  const f4=scan();
  if(f4['pointer']){ const [x,y]=f4['pointer']; click(x,y); cp(m+' click wall');
    btn('[data-tool="window"]'); click(x,y+20); cp(m+' add window'); key('v'); }
}
for(let i=0;i<6;i++) key('z',{ctrlKey:true}); cp('undo x6');
btn('#views button[data-mode="plan"]'); cp('plan end');
