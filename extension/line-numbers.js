"use strict";
(()=>{
 const entries=new Map();
 function sync(el){
  const e=entries.get(el);if(!e)return;
  const st=getComputedStyle(el);
  if(e.value!==el.value){e.value=el.value;e.count=el.value.split('\n').length}
  const font=parseFloat(st.fontSize)||15,lh=parseFloat(st.lineHeight)||font*1.55;
  const pad=parseFloat(st.paddingTop)||0;
  const width=Math.max(38,Math.ceil(String(e.count).length*font*.66+18));
  if(e.width!==width){e.width=width;el.parentElement.style.setProperty('--gutter-width',width+'px')}
  const first=Math.max(1,Math.floor(Math.max(0,el.scrollTop-pad)/lh)+1);
  const last=Math.min(e.count,first+Math.ceil(el.clientHeight/lh)+2);
  const key=first+':'+last;
  if(key!==e.key){e.key=key;e.lines.textContent=Array.from({length:Math.max(0,last-first+1)},(_,i)=>first+i).join('\n')}
  e.lines.style.fontFamily=st.fontFamily;
  e.lines.style.fontSize=st.fontSize;
  e.lines.style.lineHeight=lh+'px';
  e.lines.style.transform='translateY('+(pad+(first-1)*lh-el.scrollTop)+'px)';
 }
 function attach(el){
  if(!el||entries.has(el))return;
  const gutter=document.createElement('div'),lines=document.createElement('div');
  gutter.className='line-gutter';gutter.setAttribute('aria-hidden','true');
  lines.className='line-gutter-lines';gutter.append(lines);el.parentElement.prepend(gutter);
  entries.set(el,{lines,count:1,value:null,key:'',width:0});
  el.addEventListener('input',()=>sync(el));el.addEventListener('scroll',()=>sync(el));
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>sync(el)).observe(el);
  sync(el);
 }
 const syncAll=()=>entries.forEach((_,el)=>sync(el));
 globalThis.PTAFLineNumbers={attach,sync,syncAll};
 for(const id of ['code','converter-source','converter-result'])attach(document.getElementById(id));
 document.getElementById('font-size')?.addEventListener('change',()=>requestAnimationFrame(syncAll));
 new MutationObserver(syncAll).observe(document.documentElement,{attributes:true,attributeFilter:['style']});
 window.addEventListener('resize',syncAll);
})();
