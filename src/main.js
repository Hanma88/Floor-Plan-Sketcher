// Entry point: wires up all event handlers in the original order, then starts the app.
import { wrap } from './dom.js';
import { fit, resize } from './viewport.js';
import { setTool } from './input/tools.js';
import { initPointer } from './input/pointer.js';
import { initFloating } from './input/floating.js';
import { initPlace } from './input/place.js';
import { initGaps } from './input/gaps.js';
import { initClipboard } from './input/clipboard.js';
import { initKeyboard } from './input/keyboard.js';
import { initModal } from './ui/feedback.js';
import { renderPanel } from './ui/panel.js';
import { initSettings, syncSettingsUI } from './ui/settings.js';
import { initSections } from './ui/sections.js';
import { initPopup } from './ui/popup.js';
import { initItemMenu } from './ui/itemMenu.js';
import { initDrops } from './ui/drops.js';
import { initFileMenu } from './ui/fileMenu.js';
import { initToolbar } from './ui/toolbar.js';
import { initDesktop } from './desktop/bridge.js';
import { startDesktop } from './desktop/document.js';
import { syncSides } from './sides.js';
import { settleWires } from './elec/model.js';

initSections();
initPopup(); initItemMenu();   // before everything that listens to the pointer and the keys: an open menu comes first
initDrops();
initPointer();
initFloating();
initPlace();
initGaps();
initClipboard();
initKeyboard();
initSettings();
initModal();
initFileMenu();
initToolbar();
initDesktop();
// Starts with an empty plan. What was open last time comes right after it (desktop/document.js).
startDesktop(()=>{
  settleWires(); syncSettingsUI(); syncSides(); renderPanel();
  new ResizeObserver(resize).observe(wrap);
  resize(); fit(); setTool('wall');
});
