(() => {
"use strict";
if(globalThis.__ruleStudioContent===chrome.runtime.id)return;
globalThis.__ruleStudioContent=chrome.runtime.id;
document.querySelectorAll("[data-rule-studio-button]").forEach(b=>b.remove());
const selector='ptaf-ddf-monaco-editor-template[data-testid="code"]';
const validRoot=root=>!!root.querySelector('[data-mode-id="ptUserRules"] .monaco-editor')&&root.getClientRects().length>0;
function uuid(){
 const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
 const h=Array.from(b,v=>v.toString(16).padStart(2,"0")).join("");
 return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join("-");
}
function notify(button,text){
 const old=button.parentElement?.querySelector(".rule-studio-error");old?.remove();
 const e=document.createElement("div");e.className="rule-studio-error";e.setAttribute("role","alert");e.textContent=text;
 Object.assign(e.style,{position:"fixed",zIndex:"2147483647",top:"12px",right:"12px",maxWidth:"380px",padding:"12px 16px",borderRadius:"6px",background:"#49272a",color:"#fff",font:"13px/1.5 sans-serif",boxShadow:"0 4px 16px #0008"});
 document.body.append(e);setTimeout(()=>e.remove(),6500)
}
async function launch(root,button){
 if(!validRoot(root)||button.disabled)return;
 const target=root.getAttribute("data-rule-studio-target")||uuid();
 root.setAttribute("data-rule-studio-target",target);
 button.disabled=true;
 try{
  const r=await chrome.runtime.sendMessage({type:"open-rule",target});
  if(!r?.ok)throw Error(r?.error||"Не удалось открыть Rule Studio.");
 }catch(e){const message=e.message||String(e);notify(button,message.includes("Extension context invalidated")?"Расширение обновлено. Сохраните несохранённые изменения, обновите страницу PTAF и повторно активируйте Rule Studio.":message)}
 finally{button.disabled=false}
}
function scan(){
 try{if(!chrome.runtime.id)return}catch{return}
 for(const root of document.querySelectorAll(selector)){
  if(!validRoot(root))continue;
  const bar=root.querySelector(".buttons");
  if(!bar||bar.querySelector("[data-rule-studio-button]"))continue;
  const b=document.createElement("button");
  b.type="button";b.setAttribute("data-rule-studio-button","1");
  b.title="Визуальный редактор · PTAF Rule Studio";b.setAttribute("aria-label",b.title);
  b.className="kbq-contrast kbq-button_transparent kbq-button-icon";
  Object.assign(b.style,{display:"inline-flex",alignItems:"center",justifyContent:"center",width:"28px",height:"28px",minWidth:"24px",border:"0",borderRadius:"4px",cursor:"pointer",color:"var(--kbq-foreground-theme, #6ea8ff)",background:"transparent",padding:"3px"});
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("width","18");svg.setAttribute("height","18");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.7");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
  for(const [x,y] of [[8,2],[2,16],[14,16]]){
   const rect=document.createElementNS(svg.namespaceURI,"rect");for(const [k,v] of Object.entries({x,y,width:8,height:6,rx:1.3}))rect.setAttribute(k,v);svg.append(rect)
  }
  const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d","M12 8v4M6 16v-4h12v4");svg.append(path);b.append(svg);
  b.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();launch(root,b)});
  bar.append(b)
 }
}
let queued=false;
const obs=new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;scan()})}});
obs.observe(document.documentElement,{childList:true,subtree:true});
scan();
})();
