/* 工具栏图标路径表，由 icon 按名称填入 SVG 容器。 */
const icons={
 shield:'M12 3 4 6v6q0 6 8 10 8-4 8-10V6ZM8 12l3 3 5-6',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.1 9a3 3 0 1 1 4.3 2.7Q12 12.5 12 14m0 3h.01',
 chip:'M7 4h10q3 0 3 3v10q0 3-3 3H7q-3 0-3-3V7q0-3 3-3ZM9 9h6v6H9ZM9 2v2m6-2v2M9 20v2m6-2v2M2 9h2m-2 6h2m16-6h2m-2 6h2',
 expand:'M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6',
 sync:'M21 5v6h-6M3 19v-6h6M4 8a9 9 0 0 1 16-1l1 4M3 13l1 4a9 9 0 0 0 16-1',
 upload:'M4 15v4q0 2 2 2h12q2 0 2-2v-4M7 8l5-5 5 5m-5-5v12',
 download:'M4 15v4q0 2 2 2h12q2 0 2-2v-4M7 10l5 5 5-5m-5 5V3',
 pause:'M7 5h2v14H7zM15 5h2v14h-2Z',play:'M6 4l14 8-14 8Z',
 forward:'M3 5l8 7-8 7ZM13 5l8 7-8 7Z',step:'M4 5l11 7-11 7ZM19 5v14',
 reset:'M3 4v6h6M4 9a8.6 8.6 0 1 1 .6 8',
 down:'M6 9l6 6 6-6',
 sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
 zoom:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6M7 10h6m-3-3v6',
 wifi:'M2 8q10-8.5 20 0M5 11.6q7-6 14 0M8.5 15q3.5-3 7 0M12 19h.01',
 thermo:'M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0Zm3-6v10m-1 0h2',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 terminal:'M4 6l6 6-6 6m8 0h8',trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
 phone:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2ZM10 18h4',
 signal:'M3 18v1m5-5v5m5-9v9m5-13v13',
 battery:'M3 6h15q2 0 2 2v8q0 2-2 2H3q-2 0-2-2V8q0-2 2-2Zm20 4v4M5 10h11m-11 2h11m-11 2h11',
 globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2q-8 10 0 20 8-10 0-20Z',
 lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Zm1 0V7a5 5 0 0 1 10 0v3M12 14v3',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 16v-5m0-4h.01',
 close:'M5 5l14 14m0-14L5 19',
 unlink:'M9 15l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 5.5 0m3.5 3 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-5.5 0M3 3l18 18'
};
function icon(el,name){
  el.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(name==='signal'?3:name==='wifi'?2.4:1.85)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[name]+'"/></svg>';
}
document.querySelectorAll('i[data-i]').forEach(el=>icon(el,el.dataset.i));
