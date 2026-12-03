"use strict";
(async()=>{
 const id=location.hash.match(/^#session=([a-f0-9-]{36})$/)?.[1];
 if(!id)return;
 document.body.classList.add("ptaf-integrated");
 document.querySelector(".toolbar .divider")?.setAttribute("hidden","");

 const apply=$("apply-ptaf"),cancel=$("cancel-ptaf"),info=$("mode-info");
 apply.hidden=false;apply.disabled=true;cancel.hidden=false;
 $("copy").classList.remove("primary");info.textContent="PTAF · Изменения не сохраняются на стенде автоматически";
 let original="",loaded=false,applying=false,manual=false;
 async function rpc(type,extra={}){
  const r=await chrome.runtime.sendMessage({type,id,...extra});if(!r?.ok)throw Error(r?.error||"Нет ответа от расширения");return r
 }
 function close(){dirty=false;window.close()}
 function update(){apply.disabled=!loaded||applying||sourcePending||blockBusy||!$("code").value.trim()}
 const observer=new MutationObserver(update);observer.observe($("sync-status"),{childList:true,subtree:true,attributes:true});
 $("code").addEventListener("input",update);
 cancel.onclick=async()=>{
  if(applying)return;
  if(loaded&&$("code").value!==original&&!confirm("Закрыть конструктор без применения изменений?"))return;
  try{await rpc("cancel-session")}catch{}
  close()
 };
 apply.onclick=async()=>{
  if(!loaded||applying)return;
  const text=$("code").value;
  if(!manual&&text===original){try{await rpc("cancel-session")}catch{}close();return}
  applying=true;cancel.disabled=true;update();
  try{
   const a=await currentAnalysis();
   if(a.errors.length)throw Error("Исправьте ошибки локальной проверки перед применением.");
   const comments=/#|\/\*/;
   if(comments.test(original)&&!comments.test(text)&&!confirm("В исходном тексте могли быть комментарии. При визуальном редактировании они могут быть удалены. Применить?"))return;
   if(a.warnings.length&&!confirm("Есть предупреждения ("+a.warnings.length+"). Передать текст в PTAF для штатной проверки?"))return;
   if(manual){
    await navigator.clipboard.writeText($("code").value);
    info.textContent="Код скопирован. Вставьте его в штатный Rule code вручную.";
    toast("Код скопирован");return
   }
   await rpc("apply-session",{text:$("code").value});
   close()
  }catch(e){info.textContent=e.message;info.title=e.message;toast(e.message)}
  finally{applying=false;cancel.disabled=false;update()}
 };
 try{
  await window.studioReady;
  const r=await rpc("load-session");original=r.text;manual=r.access==="model"||r.access==="manual";
  if(manual){apply.textContent="Копировать для вставки";info.textContent="Monaco: автоматическая запись отключена";}
  if(r.access==="manual"){
   info.textContent="Monaco недоступен. Скопируйте полный код Rule code (Ctrl+A, Ctrl+C) и вставьте сюда (Ctrl+V).";
   info.title=r.diagnostic||"";
   const banner=document.createElement("div");banner.className="manual-banner";
   banner.textContent="PTAF не предоставляет доступ к модели. Вернитесь в штатное окно, выделите весь текст в Rule code (Ctrl+A), скопируйте (Ctrl+C), затем вставьте в нижнее поле конструктора (Ctrl+V). После редактирования нажмите «Копировать для вставки» и вставьте результат в исходное поле. ";
   const details=document.createElement("small");details.textContent=r.diagnostic||"";banner.append(details);
   document.querySelector("main").prepend(banner);
   $("code").focus();dirty=false;loaded=true;update();return;
  }
  // The source text is authoritative. Unrecognized syntax remains visible and unmodified.
  setCode(original);startSourceEdit();
  for(let i=0;i<100&&sourcePending&&!sourceError;i++)await new Promise(resolve=>setTimeout(resolve,30));
  dirty=false;loaded=true;update();
  if(sourceError)info.textContent="Правило загружено. Исправьте синтаксис, чтобы построить блоки.";
  $("code").focus();
 }catch(e){info.textContent=e.message;toast(e.message);apply.disabled=true}
})();
