"use strict";
// Invoked only following a click on the extension action, or on its injected button.
// Monaco discovery adapted from cypma5/ptaf-pro-browser-plugin, Apache-2.0.
// See THIRD_PARTY_NOTICES.txt.
function monacoCommand(action,request){
const bad=error=>({ok:false,error});
const nodes=[...document.querySelectorAll('ptaf-ddf-monaco-editor-template[data-testid="code"] [data-mode-id="ptUserRules"] .monaco-editor')].filter(n=>n.getClientRects().length&&n.closest('ptaf-ddf-monaco-editor-template')?.getClientRects().length);
const node=nodes.find(n=>n.closest('ptaf-ddf-monaco-editor-template').getAttribute('data-rule-studio-target')===request.target);
if(!node||nodes.filter(n=>n.closest('ptaf-ddf-monaco-editor-template').getAttribute('data-rule-studio-target')===request.target).length!==1)return bad("Исходный редактор закрыт или изменился. Откройте правило заново.");
const uri=node.getAttribute("data-uri");
if(!uri)return bad("Не удалось определить модель Monaco.");
const host=node.closest("ptaf-monaco-editor");
const apis=new Set(),editors=new Set(),models=new Set();
let cacheCount=0,exportCount=0,chunkFound=false,requireFound=false,factoryCount=0,candidateCount=0;
const diag=()=>`[webpack=${Number(chunkFound)}, require=${Number(requireFound)}, modules=${cacheCount}, factories=${factoryCount}, candidates=${candidateCount}, api=${apis.size}, editors=${editors.size}, models=${models.size}]`;
function addApi(x){
if(!x||(typeof x!=="object"&&typeof x!=="function"))return;
try{if(typeof x.getEditors==="function"||typeof x.getModels==="function"||typeof x.getModel==="function")apis.add(x)}catch{}
}
function inspect(exp){
if(!exp)return;
addApi(exp);
for(const name of ["editor","default","monaco"]){
try{const x=exp[name];addApi(x);addApi(x?.editor)}catch{}
}
try{for(const name of Object.keys(exp)){if(++exportCount>30000)break;try{const x=exp[name];addApi(x);addApi(x?.editor)}catch{}}}catch{}
}
inspect(window.monaco);
const chunk=window.webpackChunkwaf_ui_ng;
if(chunk&&typeof chunk.push==="function"){
chunkFound=true;let req=window.__ruleStudioWebpackRequire;
if(!req){
try{chunk.push([["rule-studio-"+Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-")],{},r=>{req=r}]);if(req)window.__ruleStudioWebpackRequire=req}catch{}
}
requireFound=!!req;
const cache=req?.c||{};
cacheCount=Object.keys(cache).length;
for(const mod of Object.values(cache)){try{inspect(mod?.exports)}catch{}}
if(!cacheCount&&typeof req==="function"){
const factories=new Map();
for(const entry of chunk){
const table=entry?.[1];if(!table||typeof table!=="object")continue;
for(const [id,factory] of Object.entries(table))if(typeof factory==="function")factories.set(id,factory);
}
for(const [id,factory] of Object.entries(req.m||{}))if(typeof factory==="function")factories.set(id,factory);
factoryCount=factories.size;
const candidates=[];
for(const [id,factory] of factories){
const src=Function.prototype.toString.call(factory);
if(src.includes("getEditors")&&src.includes("getModels")&&src.includes("createModel")&&src.includes("defineTheme")&&src.includes("setModelLanguage"))candidates.push(id);
}
candidateCount=candidates.length;
if(candidates.length===1){try{inspect(req(candidates[0]))}catch{}}
}
}
addApi(window.__ptafRuleMonaco);
for(const api of apis){
try{for(const e of api.getEditors?.()||[])editors.add(e)}catch{}
try{for(const m of api.getModels?.()||[])models.add(m)}catch{}
}
const getDom=e=>{try{return e.getDomNode?.()}catch{return null}};
const getModel=e=>{try{return e.getModel?.()}catch{return null}};
const modelUri=m=>{try{return m.uri.toString()}catch{return ""}};
const sameUri=(a,b)=>{if(a===b)return true;try{return decodeURIComponent(a)===decodeURIComponent(b)}catch{return false}};
const eligible=m=>{try{return !!m&&typeof m.getValue==="function"&&m.getLanguageId?.()==="ptUserRules"&&!m.isDisposed?.()}catch{return false}};
const exact=[...editors].filter(e=>getDom(e)===node&&eligible(getModel(e)));
const wrapped=[...editors].filter(e=>{const dom=getDom(e);return dom&&host&&host.contains(dom)&&(dom.contains(node)||node.contains(dom))&&eligible(getModel(e))&&sameUri(modelUri(getModel(e)),uri)});
let ed=exact.length===1?exact[0]:exact.length===0&&wrapped.length===1?wrapped[0]:null;
let model=ed?getModel(ed):null;
if(!model){
const matches=[...models].filter(m=>eligible(m)&&sameUri(modelUri(m),uri));
if(matches.length===1)model=matches[0];
}
if(!model){
if(action==="read")return {ok:true,value:"",uri,version:null,access:"manual",diagnostic:diag()};
return bad("Не найден экземпляр Monaco для этого поля. "+diag());
}
const actualUri=modelUri(model);
if(!actualUri)return bad("Не удалось подтвердить URI модели.");
const value=model.getValue();
const identities=window.__ruleStudioIdentities||(window.__ruleStudioIdentities=new WeakMap());
function identity(obj){
let id=identities.get(obj);
if(!id){id=Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");identities.set(obj,id)}
return id
}
const nodeId=identity(node),modelId=identity(model);
if(action==="read")return {ok:true,value,uri:actualUri,version:model.getVersionId(),access:ed?"editor":"model",nodeId,modelId};
if(request.nodeId!==nodeId||request.modelId!==modelId)return bad("Исходный экземпляр редактора или модели был заменён. Откройте правило заново.");
if(action!=="write")return bad("Неизвестная операция.");
if(request.uri!==actualUri||request.version!==model.getVersionId()||request.original!==value)return bad("Исходное правило изменилось. Закройте конструктор и откройте его снова.");
if(!ed)return bad("Найдена модель, но не экземпляр редактора. Для безопасности автоматическая запись недоступна. Скопируйте результат и вставьте в Rule code вручную.");
if(typeof ed.executeEdits!=="function"||typeof model.getFullModelRange!=="function")return bad("Запись в Monaco недоступна.");
if(value===request.text)return {ok:true,unchanged:true};
try{
ed.pushUndoStop?.();
if(!ed.executeEdits("ptaf-rule-studio",[{range:model.getFullModelRange(),text:request.text,forceMoveMarkers:true}]))return bad("Monaco отказался изменять текст.");
ed.pushUndoStop?.();
if(ed.getValue().replace(/\r\n/g,"\n")!==request.text.replace(/\r\n/g,"\n"))return bad("Monaco не подтвердил полный текст. Проверьте поле правила.");
ed.focus?.();
return {ok:true};
}catch(e){return bad("Monaco: "+String(e?.message||e))}
}
function isPTAF(){
return !!document.querySelector("ptaf-private,ptaf-top-panel,ptaf-user-rule-base-form,ptaf-user-rule-form-card")&&document.title.includes("Application Firewall");
}
async function activate(tab){
if(!tab?.id||!/^https?:/.test(tab.url||""))return chrome.tabs.create({url:chrome.runtime.getURL("index.html")});
try{
const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:isPTAF});
if(!result)return chrome.tabs.create({url:chrome.runtime.getURL("index.html")});
await chrome.scripting.executeScript({target:{tabId:tab.id},files:["content.js"]});
await chrome.action.setBadgeText({tabId:tab.id,text:"ON"});
await chrome.action.setBadgeBackgroundColor({tabId:tab.id,color:"#28795c"});
}catch(e){console.warn("Rule Studio activation",e);await chrome.tabs.create({url:chrome.runtime.getURL("index.html")})}
}
chrome.action.onClicked.addListener(activate);
const prefix="rule-session:";
const key=id=>prefix+id;
async function getSession(id){return (await chrome.storage.session.get(key(id)))[key(id)]}
async function readWrite(tabId,action,request){
const target={tabId};
if(request.documentId)target.documentIds=[request.documentId];
if(action==="write"&&!request.documentId)throw Error("Исходный документ не подтверждён. Откройте правило заново.");
let injection;
try{[injection]=await chrome.scripting.executeScript({target,world:"MAIN",func:monacoCommand,args:[action,request]})}
catch(e){throw Error("Нет доступа к исходному документу PTAF. Скопируйте результат или откройте правило заново.")}
if(!injection||injection.frameId!==0||!injection.documentId)throw Error("Не удалось подтвердить исходный документ PTAF.");
if(request.documentId&&injection.documentId!==request.documentId)throw Error("Исходный документ PTAF изменился.");
const result=injection.result;
if(!result?.ok)throw Error(result?.error||"Нет ответа от Monaco");
return {...result,documentId:injection.documentId}
}
const busy=new Set();
async function handle(msg,sender){
if(sender.id!==chrome.runtime.id)return {ok:false,error:"Недоверенный отправитель"};
if(msg.type==="open-rule"){
if(!sender.tab?.id||sender.frameId!==0||!/^https?:/.test(sender.url||"")||typeof msg.target!=="string"||!/^[a-f0-9-]{36}$/.test(msg.target))throw Error("Некорректный источник");
const tabId=sender.tab.id;
if(busy.has(tabId))throw Error("Конструктор уже открывается");
busy.add(tabId);
try{
const current=await readWrite(tabId,"read",{target:msg.target,documentId:sender.documentId});
if(current.value.length>2_000_000)throw Error("Правило слишком большое");
const id=crypto.randomUUID(),session={tabId,target:msg.target,uri:current.uri,version:current.version,original:current.value,documentId:current.documentId,nodeId:current.nodeId,modelId:current.modelId,created:Date.now(),access:current.access,diagnostic:current.diagnostic||""};
await chrome.storage.session.set({[key(id)]:session});
try{
const w=await chrome.windows.create({url:chrome.runtime.getURL("index.html#session="+id),type:"popup",state:"maximized",focused:true});
if(await getSession(id))await chrome.storage.session.set({[key(id)]:{...session,windowId:w.id}});
return {ok:true}
}catch(e){await chrome.storage.session.remove(key(id));throw e}
}finally{busy.delete(tabId)}
}
if(!["load-session","apply-session","cancel-session"].includes(msg.type))throw Error("Неизвестная операция");
if(typeof msg.id!=="string"||!/^[a-f0-9-]{36}$/.test(msg.id))throw Error("Неверный идентификатор");
if(sender.url!==chrome.runtime.getURL("index.html#session="+msg.id))throw Error("Недоверенная страница");
const s=await getSession(msg.id);
if(!s)throw Error("Сессия закрыта. Откройте конструктор из PTAF заново.");
if(s.windowId!==undefined&&sender.tab?.windowId!==s.windowId)throw Error("Неверное окно конструктора");
if(msg.type==="load-session")return {ok:true,text:s.original,access:s.access,diagnostic:s.diagnostic};
if(msg.type==="cancel-session"){await chrome.storage.session.remove(key(msg.id));return {ok:true}}
if(s.access==="manual"||s.access==="model")throw Error("Автоматическая запись недоступна. Используйте ручную вставку.");
if(typeof msg.text!=="string"||!msg.text.trim()||msg.text.length>2_000_000)throw Error("Пустое или слишком большое правило");
if(busy.has(s.tabId))throw Error("Другая операция уже выполняется");
busy.add(s.tabId);
try{
await readWrite(s.tabId,"write",{target:s.target,documentId:s.documentId,nodeId:s.nodeId,modelId:s.modelId,uri:s.uri,version:s.version,original:s.original,text:msg.text});
await chrome.storage.session.remove(key(msg.id));
return {ok:true}
}finally{busy.delete(s.tabId)}
}
chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
if(!msg||typeof msg.type!=="string")return;
handle(msg,sender).then(sendResponse,e=>sendResponse({ok:false,error:String(e?.message||e)}));return true
});
async function cleanup(match){
const entries=await chrome.storage.session.get(null);
const keys=Object.keys(entries).filter(k=>k.startsWith(prefix)&&match(entries[k]));
if(keys.length)await chrome.storage.session.remove(keys)
}
chrome.windows.onRemoved.addListener(id=>cleanup(s=>s.windowId===id));
chrome.tabs.onRemoved.addListener(id=>cleanup(s=>s.tabId===id));
// Автоактивация бейджа при заходе на PTAF
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== "complete" || !tab.url) return;
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => !!document.querySelector("ptaf-private,ptaf-top-panel,ptaf-user-rule-base-form,ptaf-user-rule-form-card") && document.title.includes("Application Firewall")
    });
    if (result) {
      await chrome.action.setBadgeText({ tabId, text: "ON" });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#28795c" });
    }
  } catch {
    // нет доступа к вкладке — игнорируем
  }
});