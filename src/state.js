// Shared state: the document S, editor state, history stacks.
// Other modules read these directly. To assign a new value from another module, use set.x(value):
// ES modules cannot reassign a variable imported from another module.
import { DARK } from './render/palette.js';

export let W=0,H=0,DPR=1;
export const defaults=()=>({v:1,settings:{grid:6,gridUnit:'in',snap:true,showGrid:true,angle:'90',thick:6,fmt:'ftin',prec:0.5,showDims:true,wallAlign:'inside',fillColor:'#3b82f6',fillMode:'area',textSize:14,textColor:'auto',wallHeight:96,seeThrough:false},walls:[],dims:[],labels:[],fills:[],openings:[],boxes:[]});
export let S=defaults();
export let view={scale:1.5,ox:0,oy:0};
export let mode='plan', viewStore={};
export let tool='wall', sel=null, multi=[], lpTimer=null;
export const LP_MS=450;
export let hist=[], redoStack=[];
export let mouse={sx:0,sy:0,w:{x:0,y:0},in:false};
export let shift=false, space=false;
export let boxDraft=null; export const CUT=48;
export let picking=null;   // what waits for a click in a side view: 'floor' ("Set the floor…", step/floor.js) or 'axles' ("Set the axles…", load/axles.js)
export let placing=null;      // "Place at a distance…": { ref: the edge measured from, open: its text box is showing } (input/place.js)
// Parts of the imported model that are selected in 3D (step/parts.js). units: each a part or a whole assembly, the last one clicked at
// the end. over: the part under the pointer. last: the last click. When these are selected nothing of the plan is, and the other way round.
export const picks={units:[],over:null,last:null};
// The Wiring and Water tools (elec/tool.js): what they add (a wire or pipe, a device, or a "don't drill" area), the kind of power
// or of pipe, where lines run (along the ceiling, the floor, or `at` a height), the line being drawn, what the pointer is on, and
// where the pointer is. of: the tool these choices belong to. kept, runs, sizes: the choices of the other tool, where each group
// of lines ran the last time, and the size chosen for each kind of pipe.
export const wiring={kind:'wire',sys:'12',run:'ceiling',at:36,draft:null,over:null,sp:null,free:false,stack:'',nth:0,of:'wire',kept:{pipe:{kind:'pipe',sys:'cold'}},runs:{wire:'ceiling',pipe:'floor',duct:'ceiling'},sizes:{}};
export const lineTool=()=>tool==='wire'||tool==='pipe';
// Boxes at the same spot: those at the last click (ids, in the order clicks take them), and the one that was picked with Tab, in
// the panel or in the item list. As long as it is selected, that one is pressed and dragged there, also when another box covers it.
export const pile={ids:[],pick:null};
// The distances around the selected box can be clicked and typed (input/gaps.js). over: the side of the box (0–5, as in step/solids.js) whose
// number the pointer is on. open: the one being typed, as { id (of the box), i (side), was (what its number said) }.
export const gaps={over:null,open:null};
export const measuring={way:'any'};   // the direction the Measure tool keeps to: 'any', 'up', 'side' or 'front' (input/ways.js)
export let wallStart=null, dimDraft=null, snapInfo=null, drag=null, pinch=null, pendingTap=null;
export const pointers=new Map();
export let uidN=1; export const uid=()=>'i'+Date.now().toString(36)+(uidN++);

export let P=DARK;
export const byId=(arr,id)=>arr.find(x=>x.id===id);
// Measurements and text belong to one view: the plan (no view field), or the side view they were made in, where
// their points are (left-to-right position, -height).
export const inPlan=o=>!o.view;
export const here=o=>(o.view||'plan')===mode;
export const viewTag=()=>mode==='plan'?{}:{view:mode};
export const arrOf=t=>t==='wall'?S.walls:t==='dim'?S.dims:t==='fill'?S.fills:t==='open'?S.openings:t==='box'?S.boxes:t==='wire'?S.wires||[]:t==='pipe'?S.pipes||[]:t==='dev'?S.devices||[]:t==='zone'?S.zones||[]:S.labels;

// Setters for the variables above that other modules reassign.
export const set={
  boxDraft:v=>boxDraft=v,
  dimDraft:v=>dimDraft=v,
  DPR:v=>DPR=v,
  drag:v=>drag=v,
  picking:v=>picking=v,
  H:v=>H=v,
  lpTimer:v=>lpTimer=v,
  mode:v=>mode=v,
  multi:v=>multi=v,
  P:v=>P=v,
  placing:v=>placing=v,
  pendingTap:v=>pendingTap=v,
  pinch:v=>pinch=v,
  S:v=>S=v,
  sel:v=>sel=v,
  shift:v=>shift=v,
  snapInfo:v=>snapInfo=v,
  space:v=>space=v,
  tool:v=>tool=v,
  view:v=>view=v,
  W:v=>W=v,
  wallStart:v=>wallStart=v,
};
