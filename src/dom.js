// DOM shortcuts: $, the plan canvas and its 2D context, and the canvas wrapper.

export const $=s=>document.querySelector(s);
export const canvas=$('#cv'), ctx=canvas.getContext('2d'), wrap=$('#wrap');
