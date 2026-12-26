// Autosave to localStorage, undo/redo snapshots, and after(), which refreshes everything after an edit.
import { byId, hist, mode, redoStack, S, set, wiring } from './state.js';
import { selList, setSel } from './selection.js';
import { draw } from './render/draw.js';
import { build3D } from './render/view3d.js';
import { renderPanel } from './ui/panel.js';
import { syncSides } from './sides.js';
import { followModel } from './viewport.js';
import { hideBox } from './input/floating.js';
import { closeGap } from './input/gaps.js';
import { settleWires } from './elec/model.js';
import { $ } from './dom.js';

// onSaved(json): how desktop/document.js knows about changes that aren't saved. null while a plan is being opened.
export let onSaved=null;
export function setOnSaved(f){onSaved=f;}
export function save(){const json=JSON.stringify(S); try{localStorage.setItem('floorplan-sketcher',json);}catch(e){ localStorage.removeItem('floorplan-sketcher'); /* too big: an older one would be taken for this one after a crash */ } if(onSaved) onSaved(json);}
export function snapshot(){hist.push(JSON.stringify(S)); if(hist.length>300) hist.shift(); redoStack.length=0;}
export function restore(json){const st=S.settings, z0=S.underlay?.dz; set.S(JSON.parse(json)); if(S.underlay && z0!==undefined) followModel(S.underlay.dz-z0); S.settings=st; if(!S.fills) S.fills=[]; if(!S.openings) S.openings=[]; if(!S.boxes) S.boxes=[]; settleWires();}
export function undo(){ if(!hist.length) return; redoStack.push(JSON.stringify(S)); restore(hist.pop()); cancelDrafts(); after(); }
export function redo(){ if(!redoStack.length) return; hist.push(JSON.stringify(S)); restore(redoStack.pop()); cancelDrafts(); after(); }
export function after(){ settleWires(); S.openings=S.openings.filter(o=>byId(S.walls,o.wallId)); setSel(selList()); syncSides(); renderPanel(); save(); if(mode==='3d') build3D(false); draw(); }
export function cancelDrafts(){set.picking(null);set.placing(null);hideBox($('#distBox'));closeGap();set.wallStart(null);set.dimDraft(null);set.boxDraft(null);wiring.draft=wiring.over=null;}
