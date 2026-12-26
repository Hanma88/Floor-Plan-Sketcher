// Toast messages, the modal dialog, vibration, HTML escaping.
import { $ } from '../dom.js';

export function buzz(){ try{ if(navigator.vibrate) navigator.vibrate(15); }catch(e){} }
export function esc(s){return String(s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));}
export function openModal(html){ $('#modalBox').innerHTML=html; $('#modal').style.display='flex'; }
export function closeModal(){ $('#modal').style.display='none'; }
export let toastT=null;
export function toast(msg){ const t=$('#toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(toastT); toastT=setTimeout(()=>t.classList.remove('show'),2200); }
export function initModal(){
  $('#modal').addEventListener('pointerdown',e=>{ if(e.target.id==='modal' && !e.target.classList.contains('busy')) closeModal(); });
}
