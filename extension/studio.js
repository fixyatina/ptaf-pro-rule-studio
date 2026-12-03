"use strict";
const $=id=>document.getElementById(id);
const E=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x};
const B=(text,fn,cls="",title="")=>{const x=E("button",cls,text);x.type="button";x.title=title||text;x.setAttribute("aria-label",title||text);x.onclick=fn;return x};
const clone=x=>JSON.parse(JSON.stringify(x));
const group=(op="AND",children=[])=>({kind:"group",op,children,neg:false});
const pred=()=>({kind:"condition",field:"REQUEST_BODY",funcs:[],op:"matches",arg:'""',neg:false});
const blank=()=>({variables:[],root:group()});
let doc=blank(),catalog=null,result=null,history=[],future=[],folded=new WeakSet(),variablesFold=false,dragNode=null,menu=null,revision=0,timer,toastTimer,dirty=false;
let grouping=null;
// Conversion diagnostics belong to the current rule, not to the PRO validator.
let conversionWarnings=[];
let sourceMode=false,sourcePending=false,sourceError="",lastValidText=null,parseTimer=null,blockBusy=false;
const desktop=false;
const key=p=>p.join("/");
const at=p=>p.reduce((n,i)=>n.children[i],doc.root);
const isPrefix=(p,q)=>p.length<=q.length&&p.every((v,i)=>q[i]===v);
const all=(n,p=[],out=[])=>{out.push([p,n]);if(n.kind==="group")n.children.forEach((c,i)=>all(c,[...p,i],out));return out};
async function api(path,data){return PTAF_ENGINE.request(path.split("/").pop(),data)}
function toast(s){$("toast").textContent=s;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),2200)}
function state(){return {doc:clone(doc),text:lastValidText,conversionWarnings:clone(conversionWarnings)}}
function snapshot(){history.push(state());if(history.length>100)history.shift();future=[];dirty=true}
function historyButtons(){$("undo").disabled=!history.length||sourcePending;$("redo").disabled=!future.length||sourcePending}
function cancelTasks(){clearTimeout(timer);clearTimeout(parseTimer);++revision}
function syncConversionWarnings(){
const b=$("conversion-warning-status");
b.hidden=!conversionWarnings.length;
b.textContent=conversionWarnings.length?"Конвертация: "+conversionWarnings.length+" замеч.":"";
b.title="Замечания исходной конвертации сохраняются при редактировании; пути относятся к исходному правилу.";
}
function syncUI(){
syncConversionWarnings();
const w=document.querySelector(".workspace");w.inert=sourcePending;w.classList.toggle("source-pending",sourcePending);
$("save").disabled=sourcePending;$("restore-code").hidden=!sourcePending;
$("code").readOnly=blockBusy;
$("code-error").hidden=!sourceError;$("code-error").textContent=sourceError;
const s=$("sync-status");s.className="auto"+(sourceError?" sync-error":sourcePending?" sync-wait":"");
s.textContent=sourceError?"Блоки не обновлены":sourcePending?"Разбор кода…":blockBusy?"Обновление кода…":"Код ↔ Блоки";
historyButtons();
}
function abandonDraft(){return !sourcePending||confirm("Есть неприменённый текст. Отбросить его?")}
function change(fn,rerender=true){snapshot();grouping=null;fn();result=null;sourceMode=false;lastValidText=null;historyButtons();if(rerender)render();schedule()}
function restoreState(s){cancelTasks();doc=s.doc;conversionWarnings=clone(s.conversionWarnings||[]);lastValidText=s.text;sourceMode=s.text!==null;sourcePending=false;sourceError="";blockBusy=false;dirty=true;result=null;grouping=null;folded=new WeakSet();if(sourceMode)setCode(s.text);render();schedule(sourceMode)}
function undo(){if(!history.length||sourcePending)return;future.push(state());restoreState(history.pop())}
function redo(){if(!future.length||sourcePending)return;history.push(state());restoreState(future.pop())}
function schedule(preserve=false){
cancelTasks();const rev=revision;result=null;sourcePending=false;sourceError="";sourceMode=preserve;blockBusy=!preserve;
if(!preserve)lastValidText=null;
$("status").className="";$("status").textContent="Проверка…";syncUI();timer=setTimeout(()=>analyze(rev),80)
}
async function analyze(rev){try{const a=await api("/api/analyze",doc);if(rev!==revision)return;result=a;blockBusy=false;applyAnalysis(a);syncUI()}catch(e){if(rev!==revision)return;blockBusy=false;$("status").className="bad";$("status").textContent=e.message;syncUI()}}
async function currentAnalysis(){if(sourcePending)throw Error("Сначала исправьте код или верните код блоков.");cancelTasks();const rev=revision;const a=await api("/api/analyze",doc);if(rev!==revision)throw Error("Правило изменилось во время проверки. Повторите действие.");result=a;blockBusy=false;applyAnalysis(a);syncUI();return a}
function setCode(s){const el=$("code");if(el.value!==s){const top=el.scrollTop,left=el.scrollLeft;el.value=s;el.scrollTop=top;el.scrollLeft=left}highlight(s)}
function codeScroll(){const el=$("code"),pre=$("code-highlight");pre.scrollTop=el.scrollTop;pre.scrollLeft=el.scrollLeft;globalThis.PTAFLineNumbers?.sync(el)}
function startSourceEdit(resetWarnings=false){
if(!catalog)return;
cancelTasks();dirty=true;sourceMode=true;sourcePending=true;sourceError="";blockBusy=false;closeMenu();syncUI();
const rev=revision,text=$("code").value;
highlight(text);$("status").className="";$("status").textContent="Разбор текста…";
parseTimer=setTimeout(()=>parseSource(rev,text,resetWarnings===true),280);
}
async function parseSource(rev,text,resetWarnings=false){
try{
const p=text.trim()?await api("/api/parse",{text}):{doc:blank(),analysis:await api("/api/analyze",blank())};
if(rev!==revision||$("code").value!==text)return;
const changed=JSON.stringify(doc)!==JSON.stringify(p.doc);
if(changed||lastValidText!==text||resetWarnings&&conversionWarnings.length)snapshot();
if(resetWarnings)conversionWarnings=[];
if(changed){doc=p.doc;grouping=null;folded=new WeakSet();result=null}
lastValidText=text;sourceMode=true;sourcePending=false;sourceError="";blockBusy=false;result=null;
if(changed)render();
result=p.analysis;applyAnalysis(p.analysis);syncUI()
}catch(e){if(rev!==revision)return;sourceError=e.message;sourcePending=true;blockBusy=false;$("status").className="bad";$("status").textContent="Ошибка разбора · показаны последние корректные блоки";syncUI()}
}
function importConvertedRule(text,issues){
// Validate before touching history or the current document. No RPC to PTAF.
const p=PTAF_ENGINE.request("parse",{text});
if(p.analysis.errors.length)throw Error("Результат содержит ошибки PRO. Передача в редактор отменена.");
const grouped=new Map();
for(const i of issues||[]){
 if(i.level!=="review")continue;
 const msg=String(i.msg),path=String(i.path||"");
 if(!grouped.has(msg))grouped.set(msg,{msg,paths:[]});
 if(path&&!grouped.get(msg).paths.includes(path))grouped.get(msg).paths.push(path);
}
cancelTasks();snapshot();doc=p.doc;conversionWarnings=[...grouped.values()];
lastValidText=text;sourceMode=true;sourcePending=false;sourceError="";blockBusy=false;
result=null;grouping=null;folded=new WeakSet();
setCode(text);render();result=p.analysis;applyAnalysis(p.analysis);syncUI();
}
function restoreCode(){cancelTasks();sourcePending=false;sourceError="";sourceMode=lastValidText!==null;blockBusy=false;if(sourceMode)setCode(lastValidText);schedule(sourceMode)}
function applyAnalysis(a){
if(!sourceMode){setCode(a.code);lastValidText=a.code}
const n=all(doc.root).filter(([,n])=>n.kind==="condition").length;
$("status").className=a.errors.length?"bad":a.warnings.length||conversionWarnings.length?"":"good";
$("status").textContent=n+" условий · "+a.errors.length+" ошибок · "+a.warnings.length+" предупреждений";
document.querySelectorAll(".pred").forEach(el=>{
const k=el.dataset.path,ctx=a.contexts[k],label=k.split("/").map(i=>+i+1).join(".");
const errors=a.errors.filter(s=>s.startsWith(label+": "));const warnings=a.warnings.filter(s=>s.startsWith(label+": "));
el.querySelector(".issue").textContent=[...errors,...warnings].join(" · ");
el.querySelector(".type-line").textContent=ctx?ctx.type:"";
const node=at(k.split("/").map(Number));
const op=el.querySelector(".op");if(ctx&&op&&document.activeElement!==op)fillSelect(op,ctx.operators,node.op);
el.querySelectorAll(".function-name").forEach((s,i)=>{if(ctx?.stages[i]&&document.activeElement!==s)fillSelect(s,ctx.stages[i].functions,node.funcs[i].name)});
});
document.querySelectorAll(".var-row").forEach((el,i)=>{el.querySelector(".var-type-info").textContent=a.variables[doc.variables[i]?.name]||""});
}
function highlight(s){const out=$("code-highlight");out.replaceChildren();const FNS=["select","extract","map","any","all","first","json_path","length","is_empty","is_set","exists","matches","between","contains","in","eq","ne","gt","lt","ge","le"];const re=/~?"(?:\\.|[^"\\])*"|@@?[A-Za-z_]\w*|\b[A-Za-z_][A-Za-z0-9_]*\b/g;let p=0;for(const m of s.matchAll(re)){out.append(document.createTextNode(s.slice(p,m.index)));const t=m[0];const cls=t.startsWith('"')||t.startsWith('~"')?"str":t[0]==="@"?"local":/^(with|if|and|or|not)$/i.test(t)?null:/^[A-Z][A-Z0-9_]*$/.test(t)||catalog?.fields[t.toUpperCase()]?"field-tok":FNS.includes(t.toLowerCase())?"fn-tok":null;out.append(E("span",cls,t));p=m.index+t.length}out.append(document.createTextNode(s.slice(p)+"\n"));codeScroll()}
function fillSelect(s,values,value){const options=[...new Set([...(values||[]),value])].filter(x=>x!==undefined);s.replaceChildren();for(const v of options){const o=E("option","",v);o.value=v;s.append(o)}s.value=value}
function select(values,value,fn,cls=""){const s=E("select",cls);fillSelect(s,values,value);s.onchange=()=>fn(s.value);return s}
function input(value,fn,cls="",placeholder=""){const x=E("input",cls);x.value=value;x.placeholder=placeholder;x.spellcheck=false;x.autocomplete="off";let started=false;x.addEventListener("input",()=>{if(!started){snapshot();started=true;historyButtons()}fn(x.value);schedule()});x.addEventListener("blur",()=>{started=false});return x}
function closeMenu(){if(menu){menu.remove();menu=null}}
document.addEventListener("pointerdown",e=>{if(menu&&!menu.contains(e.target)&&!e.target.closest(".picker,.menu-button,.add-func"))closeMenu()});
document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeMenu();if(grouping){grouping=null;paintGrouping()}}});
function popup(anchor,body){closeMenu();menu=E("div","menu");menu.append(body);document.body.append(menu);const r=anchor.getBoundingClientRect(),w=Math.max(180,menu.offsetWidth),h=menu.offsetHeight;menu.style.left=Math.max(4,Math.min(r.left,innerWidth-w-6))+"px";menu.style.top=Math.max(4,Math.min(r.bottom+3,innerHeight-h-6))+"px";return menu}
function pick(anchor,values,choose){const box=E("div");const search=E("input","picker-search");search.placeholder="Поиск…";box.append(search);const list=E("div","picker-list");box.append(list);function redraw(){list.replaceChildren();const q=search.value.toLowerCase();for(const item of values){const v=typeof item==="string"?{value:item}:item;if(!(v.value+"  "+(v.label||"")).toLowerCase().includes(q))continue;const b=B(v.value,()=>{closeMenu();choose(v.value)});if(v.label)b.append(E("small","",v.label));list.append(b)}}search.oninput=redraw;search.onkeydown=e=>{if(e.key==="Enter")list.querySelector("button")?.click()};redraw();popup(anchor,box);search.focus()}
function actionMenu(anchor,items){const box=E("div");for(const [name,fn,cls] of items){box.append(B(name,()=>{closeMenu();fn()},cls||""))}popup(anchor,box)}
function modeOf(v){if(/^@@/.test(v))return"Параметр @@";if(/^@/.test(v))return"Переменная @";if(/^~"/.test(v)&&v.endsWith('"'))return"Regex";if(/^"/.test(v)&&v.endsWith('"'))return"Строка";if(/^\d+$/.test(v))return"Число";if(v.startsWith("["))return"Список";if(catalog?.fields[v])return"Контекст";if(/^[0-9a-fA-F:./]+$/.test(v))return"IP";return"Синтаксис PTAF"}
function decodeString(v){try{return JSON.parse(v)}catch{return v.slice(1,-1).replace(/\\(["\\])/g,"$1")}}
function encodeString(v){return '"'+v.replace(/\\/g,"\\\\").replace(/"/g,'\\"')+'"'}
function defaultValue(mode){return {"Строка":'""',"Regex":'~""',"Число":"0","Список":'[""]',"IP":"192.0.2.1","Переменная @":doc.variables[0]?.name||"@var","Параметр @@":"@@parameter","Контекст":"REQUEST_BODY","Синтаксис PTAF":""}[mode]}
function valueEditor(value,set,replace,{local=false,range=false}={}){
const box=E("div","value-wrap");
if(range){const parts=value.split(/\s+and\s+/i);const a=input(parts[0]||"0",v=>{parts[0]=v;set(parts.join(" and "))},"range-val","От");const b=input(parts[1]||"0",v=>{parts[1]=v;set(parts.join(" and "))},"range-val","До");box.append(a,E("span","muted","and"),b);return box}
const mode=modeOf(value),modes=["Строка","Regex","Число","Список","IP","Переменная @","Параметр @@",...(local?["Контекст"]:[]),"Синтаксис PTAF"];
box.append(select(modes,mode,v=>replace(defaultValue(v)),"literal-kind"));
if(mode==="Переменная @"&&doc.variables.length){box.append(select(doc.variables.map(v=>v.name),value,v=>replace(v)));return box}
if(mode==="Контекст"){const b=B(value,()=>pick(b,Object.keys(catalog.fields),v=>replace(v)),"picker");box.append(b);return box}
const shown=mode==="Строка"?decodeString(value):mode==="Regex"?value.slice(2,-1):value;
const x=input(shown,v=>set(mode==="Строка"?encodeString(v):mode==="Regex"?'~"'+v+'"':v),"literal-value",mode==="Regex"?"Регулярное выражение":mode==="Список"?'["a", "b"]':"Значение");
if(mode==="Число")x.inputMode="numeric";
if(mode==="Regex")x.title="Экранирование регулярного выражения сохраняется как в PTAF";
box.append(x);return box
}
function renderVars(){const host=$("vars");host.replaceChildren();host.hidden=variablesFold;$("fold-vars").textContent=variablesFold?"›":"⌄";$("v-count").textContent=doc.variables.length;
if(!doc.variables.length){host.append(E("div","var-empty","Переменных нет. Секция WITH необязательна."));return}
doc.variables.forEach((v,i)=>{
const row=E("div","var-row");row.append(input(v.name,x=>v.name=x,"var-name","@name"),valueEditor(v.value,x=>v.value=x,x=>change(()=>v.value=x),{local:true}));
row.append(E("span","var-type-info muted",""),B("↑",()=>{if(i>0)change(()=>[doc.variables[i],doc.variables[i-1]]=[doc.variables[i-1],doc.variables[i]])},"icon","Переместить выше"),B("↓",()=>{if(i+1<doc.variables.length)change(()=>[doc.variables[i],doc.variables[i+1]]=[doc.variables[i+1],doc.variables[i]])},"icon","Переместить ниже"),B("×",()=>change(()=>doc.variables.splice(i,1)),"icon","Удалить переменную"));host.append(row);
})}
function addTo(p,n){change(()=>at(p).children.push(n))}
function movePath(src,parent,index){if(!src.length||isPrefix(src,parent))return;const from=at(src.slice(0,-1)),to=at(parent);if(to.kind!=="group")return;const i=src.at(-1);if(from===to&&i<index)index--;if(from===to&&i===index)return;change(()=>{const n=from.children.splice(i,1)[0];to.children.splice(index,0,n)})}
function dragHandle(p){const h=E("span","drag","⠿");h.draggable=!!p.length;h.title="Перетащить блок";h.ondragstart=e=>{dragNode=p;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",key(p));document.body.classList.add("dragging")};h.ondragend=endDrag;return h}
function endDrag(){dragNode=null;document.body.classList.remove("dragging");document.querySelectorAll(".over,.drop-target").forEach(x=>x.classList.remove("over","drop-target"))}
function dropzone(p,i){const z=E("div","dropzone");z.ondragover=e=>{if(dragNode&&!isPrefix(dragNode,p)){e.preventDefault();e.stopPropagation();z.classList.add("over")}};z.ondragleave=()=>z.classList.remove("over");z.ondrop=e=>{e.preventDefault();e.stopPropagation();const src=dragNode;endDrag();if(src)movePath(src,p,i)};return z}
function menuFor(p,anchor){const n=at(p),items=[];if(p.length){const pp=p.slice(0,-1),i=p.at(-1),siblings=at(pp).children;
items.push(["Выше",()=>movePath(p,pp,Math.max(0,i-1))],["Ниже",()=>movePath(p,pp,Math.min(siblings.length,i+2))],["Дублировать",()=>change(()=>siblings.splice(i+1,0,clone(n)))],["Объединить в AND",()=>change(()=>siblings[i]=group("AND",[n]))],["Объединить в OR",()=>change(()=>siblings[i]=group("OR",[n]))]);
if(pp.length)items.push(["Поднять на уровень",()=>movePath(p,pp.slice(0,-1),pp.at(-1)+1)]);
if(n.kind==="group"&&!n.neg&&n.op===at(pp).op)items.push(["Разгруппировать",()=>change(()=>siblings.splice(i,1,...n.children))]);
items.push(["Выбрать диапазон",()=>beginGrouping(p)]);
items.push(["Удалить",()=>change(()=>siblings.splice(i,1)),"danger"]);
}else items.push(["Очистить условия",()=>{if(confirm("Удалить все условия?"))change(()=>doc.root=group())},"danger"]);actionMenu(anchor,items)}
function menuButton(p){const b=B("⋯",()=>menuFor(p,b),"icon menu-button","Действия с блоком");return b}
function beginGrouping(p){
if(!p.length)return;
if(grouping&&key(grouping.parent)===key(p.slice(0,-1))){grouping.end=p.at(-1)}else grouping={parent:p.slice(0,-1),start:p.at(-1),end:p.at(-1)};
closeMenu();paintGrouping();
}
function groupingRange(){return grouping?[Math.min(grouping.start,grouping.end),Math.max(grouping.start,grouping.end)]:null}
function paintGrouping(){
const bar=$("group-selection");
bar.replaceChildren();bar.hidden=!grouping;
document.querySelectorAll(".range-selected,.range-candidate").forEach(e=>e.classList.remove("range-selected","range-candidate"));
if(!grouping)return;
const [a,b]=groupingRange(),parent=at(grouping.parent);
parent.children.forEach((_,i)=>{
const k=key([...grouping.parent,i]);
const el=[...document.querySelectorAll("#board [data-path]")].find(x=>x.dataset.path===k);
if(el)el.classList.add(i>=a&&i<=b?"range-selected":"range-candidate");
});
bar.append(E("span","","Выделено: "+(b-a+1)+". Кликните по крайнему условию на этом уровне."));
for(const op of ["AND","OR"]){const btn=B("Сгруппировать "+op,()=>finishGrouping(op),"primary");btn.disabled=b===a;bar.append(btn)}
bar.append(B("Отмена",()=>{grouping=null;paintGrouping()},"subtle"));
}
function finishGrouping(op){
if(!grouping)return;
const [a,b]=groupingRange();if(a===b)return;
const parent=at(grouping.parent);
change(()=>{const children=parent.children.splice(a,b-a+1);parent.children.splice(a,0,group(op,children))});
}
function rowActions(p,n){
const wrap=E("div","row-actions");
if(p.length){
const pp=p.slice(0,-1),i=p.at(-1),parent=at(pp);
wrap.append(B(n.neg?"NOT ✓":"NOT",()=>change(()=>n.neg=!n.neg),"icon row-not"+(n.neg?" on":""),"Инвертировать блок"),
B("↑",()=>movePath(p,pp,Math.max(0,i-1)),"icon","Выше"),
B("↓",()=>movePath(p,pp,Math.min(parent.children.length,i+2)),"icon","Ниже"),
B("▣",()=>beginGrouping(p),"icon group-range","Выделить диапазон для группировки"),
B("⧉",()=>change(()=>parent.children.splice(i+1,0,clone(n))),"icon","Дублировать"),
B("×",()=>change(()=>parent.children.splice(i,1)),"icon remove","Удалить"));
}
wrap.append(menuButton(p));return wrap
}
function rangeClick(el,p){
if(!p.length)return;
el.addEventListener("click",e=>{
if(e.target.closest("button,input,select,textarea,.drag"))return;
if(grouping||e.shiftKey){e.stopPropagation();beginGrouping(p)}
});
}
function drawGroup(n,p){const el=E("div","group "+n.op.toLowerCase()+(n.neg?" neg":"")+(p.length>=8?" deep":""));el.dataset.path=key(p);
const h=E("div","group-head");const fold=B(folded.has(n)?"›":"⌄",()=>{if(folded.has(n))folded.delete(n);else folded.add(n);render()},"fold","Свернуть/раскрыть группу");h.append(fold);if(p.length)h.append(dragHandle(p));
h.append(select(["AND","OR"],n.op,v=>change(()=>n.op=v),"logic"),B(n.neg?"NOT ✓":"NOT",()=>change(()=>n.neg=!n.neg),"not-toggle"+(n.neg?" on":""),"Инвертировать всю группу"),E("span","meaning",n.neg?(n.op==="AND"?"Не все условия":"Ни одно условие"):(n.op==="AND"?"Все условия":"Любое условие")),E("span","count",n.children.length));
const right=E("div","right");right.append(rowActions(p,n));h.append(right);el.append(h);rangeClick(h,p);
const body=E("div","group-body");body.hidden=folded.has(n);
n.children.forEach((c,i)=>{body.append(dropzone(p,i));if(i){const j=E("div","join");j.append(B(n.op,()=>change(()=>n.op=n.op==="AND"?"OR":"AND"),"join-toggle","Сменить оператор всей группы"));body.append(j)}body.append(c.kind==="group"?drawGroup(c,[...p,i]):drawPred(c,[...p,i]))});
body.append(dropzone(p,n.children.length));if(!n.children.length)body.append(E("div","empty","Добавьте условие или вложенную группу"));
const add=E("div","group-add");add.append(B("+ Условие",()=>addTo(p,pred())),B("+ Группа",()=>addTo(p,group(n.op))));body.append(add);el.append(body);
h.ondragover=e=>{if(dragNode&&!isPrefix(dragNode,p)){e.preventDefault();e.stopPropagation();el.classList.add("drop-target")}};h.ondragleave=()=>el.classList.remove("drop-target");h.ondrop=e=>{e.preventDefault();e.stopPropagation();const src=dragNode;endDrag();if(src){folded.delete(n);movePath(src,p,n.children.length)}};
return el
}
function defaultFunc(k){return {map:"url_decode",select:'"Host"',extract:"values",json_path:'"$"'}[k]||""}
function functionArg(f,rerender){const k=f.name;
if(catalog.noarg.includes(k))return null;
if(k==="map"||k==="extract"){
const vals=k==="map"?Object.keys(catalog.maps):["keys","values","filenames"];
const multiple="_studio_multiple_arguments";
const current=vals.includes(f.arg)?f.arg:multiple;
const count=f.arg.split(",").map(x=>x.trim()).filter(Boolean).length;
const s=select([...vals,multiple],current,v=>{
if(v===multiple){
s.value=current;
openArguments(s,f,vals);
}else change(()=>f.arg=v)
},"picker arg-picker arg-select");
const option=s.options[s.options.length-1];
option.textContent="Несколько аргументов…";
if(current===multiple){
const summary=E("option","",count?count+" арг. · "+f.arg:"Выбрать аргументы…");
summary.value="_studio_current_arguments";summary.title=f.arg;
s.insertBefore(summary,option);s.value=summary.value;
const selected=s.value;
s.onchange=()=>{
if(s.value===multiple){s.value=selected;openArguments(s,f,vals)}
else if(s.value!==selected)change(()=>f.arg=s.value)
}
}
s.title="Аргументы: "+f.arg;
s.setAttribute("aria-label","Аргументы "+k);
return s
}
return input(f.arg,v=>f.arg=v,"","Аргумент")
}
function openArguments(anchor,f,vals){
const args=f.arg.split(",").map(x=>x.trim()).filter(Boolean);
const body=E("div","arg-menu");
body.append(E("strong","arg-title",f.name==="map"?"Последовательность преобразований":"Извлекаемые поля"),
E("div","arg-hint",f.name==="map"?"Функции выполняются сверху вниз (слева направо в коде).":"Можно выбрать несколько полей."));
const list=E("div","arg-list"),choices=E("div","arg-choices");
const actions=E("div","arg-actions");
const apply=B("Применить",()=>{closeMenu();change(()=>f.arg=args.join(", "))},"primary arg-apply");
const cancel=B("Отмена",()=>closeMenu(),"arg-cancel");
function redraw(){
list.replaceChildren();choices.replaceChildren();
args.forEach((arg,i)=>{
const row=E("div","arg-row");
const name=E("span","arg-name",(i+1)+". "+arg);
const up=B("↑",()=>{[args[i-1],args[i]]=[args[i],args[i-1]];redraw()},"arg-up","Выше");
const down=B("↓",()=>{[args[i],args[i+1]]=[args[i+1],args[i]];redraw()},"arg-down","Ниже");
up.disabled=i===0;down.disabled=i===args.length-1;
const remove=B("×",()=>{args.splice(i,1);redraw()},"arg-remove","Удалить");
row.append(name,up,down,remove);list.append(row)
});
if(!args.length)list.append(E("div","arg-hint","Добавьте хотя бы один аргумент."));
for(const val of vals){
const b=B("+ "+val,()=>{args.push(val);redraw()},"arg-add");
b.dataset.arg=val;b.disabled=f.name==="extract"&&args.includes(val);choices.append(b)
}
apply.disabled=!args.length||args.some(v=>!vals.includes(v));
}
actions.append(cancel,apply);
body.append(list,E("div","arg-hint","Добавить:"),choices,actions);
redraw();popup(anchor,body)
}
function drawPred(n,p){const el=E("div","pred"+(n.neg?" neg":""));el.dataset.path=key(p);const line=E("div","pred-line");
line.append(dragHandle(p));if(n.neg)line.append(B("NOT",()=>change(()=>n.neg=false),"not-toggle on","Снять отрицание"));
const field=B(n.field,()=>pick(field,[...Object.entries(catalog.fields).map(([value,v])=>({value,label:v.type+" · "+v.help.split("\n")[0]})),...doc.variables.map(v=>v.name),"@@parameter"],v=>change(()=>{n.field=v})),"picker field","Выбрать операнд");line.append(field);
if(n.field.startsWith("@@"))line.append(input(n.field,v=>n.field=v,"","@@parameter"));
const ctx=result?.contexts[key(p)];
n.funcs.forEach((f,i)=>{
const fr=E("div","function");fr.append(E("span","arrow","→"));
fr.append(select(ctx?.stages[i]?.functions||Object.keys(catalog.functions),f.name,v=>change(()=>{f.name=v;f.arg=defaultFunc(v)}),"function-name"));
const arg=functionArg(f);if(arg)fr.append(arg);
const fm=B("⋯",()=>actionMenu(fm,[["Выше",()=>{if(i)change(()=>[n.funcs[i],n.funcs[i-1]]=[n.funcs[i-1],n.funcs[i]])}],["Ниже",()=>{if(i+1<n.funcs.length)change(()=>[n.funcs[i],n.funcs[i+1]]=[n.funcs[i+1],n.funcs[i]])}],["Удалить",()=>change(()=>n.funcs.splice(i,1)),"danger"]]),"icon menu-button","Действия с функцией");fr.append(fm);line.append(fr)
});
const add=B("＋ f(x)",()=>{const options=result?.contexts[key(p)]?.stages.at(-1)?.functions||Object.keys(catalog.functions);if(!options.length){toast("Дальнейшие преобразования недоступны");return}pick(add,options.map(value=>({value,label:catalog.functions[value].split("\n")[0]})),v=>change(()=>n.funcs.push({name:v,arg:defaultFunc(v)})))},"add-func","Добавить функцию");line.append(add);
line.append(select(ctx?.operators||catalog.operators,n.op,v=>change(()=>{n.op=v;if(catalog.unary.includes(v))n.arg="";else if(v==="between")n.arg="0 and 10";else if(!n.arg||n.arg.includes(" and "))n.arg='""'}),"op"));
if(!catalog.unary.includes(n.op))line.append(valueEditor(n.arg,v=>n.arg=v,v=>change(()=>n.arg=v),{range:n.op==="between"}));
line.append(rowActions(p,n));el.append(line,E("div","type-line",""),E("div","issue",""));rangeClick(line,p);return el
}
function render(){if(!catalog)return;closeMenu();renderVars();const b=$("board");b.replaceChildren(drawGroup(doc.root,[]));$("condition-count").textContent=all(doc.root).filter(([,n])=>n.kind==="condition").length;historyButtons();if(result)applyAnalysis(result);paintGrouping()}
function download(name,data,mime){const url=URL.createObjectURL(new Blob([data],{type:mime}));const a=E("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
async function saveFile(name,text,mime){download(name,text,mime);return true}
async function exportCode(copy){try{
let text=$("code").value;
if(sourcePending){if(!confirm("Текст ещё не разобран. Экспортировать его как черновик?"))return}
else{const a=await currentAnalysis();if(a.errors.length&&!confirm("Есть ошибки ("+a.errors.length+"). Продолжить экспорт черновика?"))return;text=$("code").value}
if(copy){await navigator.clipboard.writeText(text);toast("Правило скопировано")}
else if(await saveFile("rule.txt",text,"text/plain;charset=utf-8"))toast("Правило сохранено")
}catch(e){toast(e.message)}}
async function replaceDoc(newDoc){await api("/api/analyze",newDoc);change(()=>{doc=newDoc;conversionWarnings=[];folded=new WeakSet()})}
$("new").onclick=()=>{if(!abandonDraft())return;if(sourcePending||!dirty||confirm("Создать пустое правило? Текущее можно вернуть стрелкой отмены."))change(()=>{doc=blank();conversionWarnings=[];folded=new WeakSet()})};
async function loadFile(name,text){
if(name.toLowerCase().endsWith(".json"))await replaceDoc(JSON.parse(text));
else{if($("output").classList.contains("collapsed"))toggleCode();setCode(text);startSourceEdit(true);$("code").focus()}
}
$("open").onclick=()=>$("file").click();
$("file").onchange=async()=>{const f=$("file").files[0];if(!f)return;try{if(abandonDraft()){await loadFile(f.name,await f.text());toast("Правило открыто")}}catch(e){alert(e.message)}$("file").value=""};
$("save").onclick=async()=>{if(sourcePending)return;try{if(await saveFile("rule.json",JSON.stringify(doc,null,2),"application/json")){dirty=false;toast("Проект сохранён")}}catch(e){toast(e.message)}};
$("undo").onclick=undo;$("redo").onclick=redo;
$("copy").onclick=$("copy-small").onclick=()=>exportCode(true);$("export").onclick=()=>exportCode(false);
$("add-var").onclick=()=>{variablesFold=false;change(()=>{let i=1;while(doc.variables.some(v=>v.name==="@var"+i))i++;doc.variables.push({name:"@var"+i,value:'""'})});$("vars").lastElementChild?.querySelector("input")?.focus()};
$("fold-vars").onclick=()=>{variablesFold=!variablesFold;renderVars()};
$("expand").onclick=()=>{folded=new WeakSet();render()};
function toggleCode(){$("output").classList.toggle("collapsed");$("splitter").classList.toggle("collapsed",$("output").classList.contains("collapsed"));$("fold-code").textContent=$("output").classList.contains("collapsed")?"›":"⌄"}
$("fold-code").onclick=toggleCode;
$("code").addEventListener("input",startSourceEdit);$("code").addEventListener("scroll",codeScroll);
$("code").addEventListener("keydown",e=>{if(e.key==="Tab"&&!e.shiftKey&&!e.ctrlKey){e.preventDefault();document.execCommand("insertText",false,"    ")}});
$("restore-code").onclick=restoreCode;
const splitter=$("splitter");
function resizeCode(h){const max=Math.max(130,document.querySelector("main").clientHeight-92);const height=Math.max(120,Math.min(max,h));$("output").style.setProperty("--code-height",height+"px");splitter.setAttribute("aria-valuenow",Math.round(height))}
splitter.addEventListener("pointerdown",e=>{if(e.button!==0||$("output").classList.contains("collapsed"))return;e.preventDefault();splitter.setPointerCapture(e.pointerId);const start=e.clientY,h=$("output").getBoundingClientRect().height;const move=ev=>resizeCode(h+start-ev.clientY);const stop=()=>{splitter.removeEventListener("pointermove",move);splitter.removeEventListener("pointerup",stop);splitter.removeEventListener("pointercancel",stop);document.body.classList.remove("resizing")};document.body.classList.add("resizing");splitter.addEventListener("pointermove",move);splitter.addEventListener("pointerup",stop);splitter.addEventListener("pointercancel",stop)});
splitter.addEventListener("keydown",e=>{if(e.key==="ArrowUp"||e.key==="ArrowDown"){e.preventDefault();resizeCode($("output").getBoundingClientRect().height+(e.key==="ArrowUp"?30:-30))}});
window.addEventListener("resize",()=>{if(!$("output").classList.contains("collapsed"))resizeCode($("output").getBoundingClientRect().height)});
async function openIssues(){
const l=$("issue-list");let a=null,error="";
try{a=await currentAnalysis()}catch(e){error=e.message;if(!conversionWarnings.length){toast(error);return}}
l.replaceChildren();
if(error)l.append(E("div","issue-row",error));
if(a){for(const e of a.errors)l.append(E("div","issue-row",e));for(const e of a.warnings)l.append(E("div","issue-row warn",e));if(!a.errors.length&&!a.warnings.length)l.append(E("p","","Ошибок и предупреждений локальной проверки PRO нет."))}
if(conversionWarnings.length){
l.append(E("h3","conversion-issue-heading","Замечания конвертации ("+conversionWarnings.length+")"),E("p","muted","Сохраняются при редактировании. Пути относятся к исходному правилу 3.7.4, а не к текущим блокам. Проверьте эквивалентность на стенде."));
for(const w of conversionWarnings){const row=E("div","issue-row warn");row.append(E("div","",w.msg));if(w.paths.length)row.append(E("small","conversion-issue-path",w.paths.join("\n")));l.append(row)}
}
$("issue-dialog").showModal();
}
$("issues").onclick=openIssues;$("conversion-warning-status").onclick=openIssues;
$("close-issues").onclick=()=>$("issue-dialog").close();$("close-help").onclick=()=>$("help-dialog").close();
document.addEventListener("keydown",e=>{if($("converter-dialog")?.open)return;if(e.ctrlKey&&e.key.toLowerCase()==="s"){e.preventDefault();if(!$("save").hidden)$("save").click()}if(e.ctrlKey&&!["INPUT","TEXTAREA","SELECT"].includes(document.activeElement?.tagName)){if(e.key.toLowerCase()==="z"){e.preventDefault();e.shiftKey?redo():undo()}if(e.key.toLowerCase()==="y"){e.preventDefault();redo()}}});
window.addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue=""}});
let helpSection="";
function helpSections(){
if(!catalog)return[];
return[
["Операнды",Object.entries(catalog.fields).map(([k,v])=>[k,v.help])],
["Функции",Object.entries(catalog.functions)],
["Операторы",Object.entries(catalog.operatorHelp)],
["Типы данных",Object.entries(catalog.types)],
["Аргументы map()",Object.entries(catalog.maps)],
["Логика",Object.entries(catalog.logic)]
];
}
function helpShow(k,v){$("help-content").textContent=k+"\n\n"+v}
function helpRender(){
const q=$("help-search").value.trim().toLowerCase(),l=$("help-list");l.replaceChildren();
const secs=helpSections()
.filter(([name])=>!helpSection||name===helpSection)
.map(([name,items])=>[name,items.filter(([k,v])=>!q||k.toLowerCase().includes(q)||v.toLowerCase().includes(q))]);
for(const [name,items] of secs){
if(!items.length)continue;
if(!q)l.append(E("div","help-cat",name));
for(const [k,v] of items)l.append(B(k+" — "+v.split("\n")[0],()=>helpShow(k,v)));
}
if(!l.children.length)l.append(E("div","muted","Ничего не найдено."));
}
function helpTabs(active){
const tabs=$("help-tabs");tabs.replaceChildren();
const all=B("Все",()=>helpTab(""));
all.classList.toggle("active",active==="");tabs.append(all);
for(const [name] of helpSections()){
const b=B(name,()=>helpTab(name));
b.classList.toggle("active",active===name);tabs.append(b);
}
}
function helpTab(name){
helpSection=name;
$("help-search").value="";
const items=(helpSections().find(s=>s[0]===helpSection)||[])[1]||[];
if(items.length)helpShow(items[0][0],items[0][1]);
else $("help-content").textContent="Выберите элемент слева.";
helpTabs(helpSection);
helpRender();
}
$("help").onclick=()=>{helpTab("");$("help-dialog").showModal()};
$("help-search").oninput=helpRender;
const FONT_KEY="ptaf-rule-studio.font-size.v1";
function fontValue(value){const n=Number(value);return Number.isInteger(n)&&n>=11&&n<=20?n:15}
function setFont(value){const n=fontValue(value);document.documentElement.style.setProperty("--studio-font-size",n+"px");$("font-size").value=String(n);codeScroll()}
async function initFont(){
let value=15;
try{
if(desktop)value=(await native("get_font_size")).data;
else if(globalThis.chrome?.storage?.local)value=(await chrome.storage.local.get(FONT_KEY))[FONT_KEY];
else value=localStorage.getItem(FONT_KEY);
}catch{}
setFont(value);
$("font-size").addEventListener("change",async()=>{
const n=fontValue($("font-size").value);setFont(n);
try{
if(desktop)await native("set_font_size",n);
else if(globalThis.chrome?.storage?.local)await chrome.storage.local.set({[FONT_KEY]:n});
else localStorage.setItem(FONT_KEY,String(n));
}catch(e){toast("Не удалось сохранить размер шрифта: "+e.message)}
});
if(!desktop&&globalThis.chrome?.storage?.onChanged)chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&changes[FONT_KEY])setFont(changes[FONT_KEY].newValue)});
}
async function initialize(){
await initFont();
try{catalog=await api("/api/catalog");render();schedule()}catch(e){$("status").textContent=e.message}
}
window.studioReady=initialize();