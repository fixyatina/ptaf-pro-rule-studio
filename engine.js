/* PTAF PRO 4.5.1: pure JavaScript AST, parser, formatter and conservative validator.
   No network, runtime dependencies, eval, or regex execution on request data. */
(function(global){
"use strict";
const C=global.PTAF_CATALOG;
if(!C)throw Error("PTAF catalog not loaded");
const UNKNOWN=Object.freeze(["unknown","unknown",0]);
const OPS=C.operators,UNARY=new Set(C.unary),NOARG=new Set(C.noarg),FUNCTIONS=C.functions,MAPS=C.maps;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const fail=s=>{throw Error(s)};
const same=(a,b)=>a.every((v,i)=>v===b[i]);
const unknown=t=>same(t,UNKNOWN);
const scalar=k=>[k,"scalar",1];
const isObj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const group=(op="AND",children=[],neg=false)=>({kind:"group",op,children,neg});
const condition=(field="REQUEST_BODY",funcs=[],op="matches",arg='""',neg=false)=>({kind:"condition",field,funcs,op,arg,neg});
const func=(name,arg="")=>({name,arg});
const empty=()=>({variables:[],root:group()});
const expr=n=>n.field+n.funcs.map(f=>"."+f.name+"("+f.arg+")").join("")+(UNARY.has(n.op)?"."+n.op+"()":" "+n.op+" "+n.arg);
function renderNode(n,depth=0){
 const pad="    ".repeat(depth);
 if(n.kind==="condition")return pad+(n.neg?"NOT ("+expr(n)+")":expr(n));
 return pad+(n.neg?"NOT (":"(")+"\n"+n.children.map(c=>renderNode(c,depth+1)).join("\n"+pad+"    "+n.op+"\n")+"\n"+pad+")";
}
function render(doc){return (doc.variables.length?"with\n    "+doc.variables.map(v=>v.name+" = "+v.value).join(",\n    ")+"\n":"")+"IF\n"+renderNode(doc.root)}
function* walk(n,path=[]){yield [path,n];for(const [i,c] of (n.children||[]).entries())yield* walk(c,[...path,i])}
const TOKEN=/\s+|#[^\r\n]*|\/\*[\s\S]*?\*\/|~?"(?:\\[\s\S]|[^"\\])*"|@@?[A-Za-z_][A-Za-z_0-9]*|(?:>=|<=|==|!=)|[(),.\[\]=<>]|[^\s(),.\[\]=<>"#]+/y;
function tokens(text){
 const out=[];let pos=0;
 while(pos<text.length){
  TOKEN.lastIndex=pos;const m=TOKEN.exec(text);
  if(!m)fail("Нераспознанный символ возле: "+text.slice(pos,pos+40));
  const t=m[0];pos=TOKEN.lastIndex;
  if(t.startsWith("/*")&&!t.endsWith("*/"))fail("Незакрытый комментарий");
  if(/^\s+$/.test(t)||t.startsWith("#")||t.startsWith("/*"))continue;
  out.push(t)
 }return out;
}
function untok(ts){let s="";for(const t of ts){if(!s)s=t;else if([".",")","]",","].includes(t)||/[.(\[]$/.test(s))s+=t;else s+=" "+t}return s}
function splitTop(ts,sep){
 const stack=[],out=[];let start=0;
 for(const [i,t] of ts.entries()){
  if(t==="("||t==="[")stack.push(t);
  else if(t===")"||t==="]"){if(!stack.length||stack.pop()!==(t===")"?"(":"["))fail("Несогласованные скобки")}
  else if(!stack.length&&t.toUpperCase()===sep.toUpperCase()){out.push(ts.slice(start,i));start=i+1}
 }
 if(stack.length)fail("Незакрытые скобки");out.push(ts.slice(start));return out
}
function closing(ts,i){
 const stack=[];
 for(let j=i;j<ts.length;j++){
  const t=ts[j];
  if(t==="("||t==="[")stack.push(t);
  else if(t===")"||t==="]"){if(!stack.length||stack.pop()!==(t===")"?"(":"["))fail("Несогласованные скобки");if(!stack.length)return j}
 }fail("Незакрытые скобки")
}
const NAME=/^@[A-Za-z_][A-Za-z_0-9]*$/;
const REF=/^@@?[A-Za-z_][A-Za-z_0-9]*$/;
const PARAM=/^@@[A-Za-z_][A-Za-z_0-9]*$/;
const UINT=/^[0-9]+$/;
function parsePred(ts){
 if(!ts.length)fail("Пустой предикат");
 const rawField=ts[0],field=rawField.startsWith("@")?rawField:rawField.toUpperCase();if(!/^(?:@@?[A-Za-z_][A-Za-z_0-9]*|[A-Z][A-Z_0-9]*)$/.test(field))fail("Неизвестная форма операнда: "+field);
 let i=1;const fs=[];
 while(i<ts.length&&ts[i]==="."){
  if(i+2>=ts.length||ts[i+2]!=="(")fail("Ожидалась функция после точки");
  const name=ts[i+1],end=closing(ts,i+2),arg=untok(ts.slice(i+3,end));i=end+1;
  if(UNARY.has(name)){if(arg||i!==ts.length)fail("Оператор "+name+" должен быть последним без аргумента");return condition(field,fs,name,"")}
  fs.push(func(name,arg))
 }
 if(i>=ts.length)fail("Нет оператора сравнения: "+field);
 let op=ts[i].toLowerCase();if(op==="=")op="==";
 if(!OPS.includes(op)||UNARY.has(op))fail("Неизвестный оператор: "+op);
 if(i+1>=ts.length)fail("Нет аргумента: "+op);
 return condition(field,fs,op,untok(ts.slice(i+1)))
}
function parseExpr(ts,depth=0){
 if(depth>120)fail("Слишком глубокая вложенность");
 if(!ts.length)fail("Пустое выражение");
 const stack=[],starts=[0],ops=[];let between=false;
 for(const [i,t] of ts.entries()){
  if(t==="("||t==="[")stack.push(t);
  else if(t===")"||t==="]"){if(!stack.length||stack.pop()!==(t===")"?"(":"["))fail("Несогласованные скобки")}
  else if(!stack.length){
   const u=t.toUpperCase();
   if(u==="BETWEEN")between=true;
   else if(u==="AND"&&between)between=false;
   else if(u==="AND"||u==="OR"){ops.push(u);starts.push(i+1)}
  }
 }
 if(stack.length)fail("Незакрытые скобки");
 if(ops.length){
  if(new Set(ops).size>1)fail("AND и OR на одном уровне: расставьте явные скобки в коде");
  return group(ops[0],starts.map((a,i)=>parseExpr(ts.slice(a,i+1<starts.length?starts[i+1]-1:ts.length),depth+1)))
 }
 if(ts[0].toUpperCase()==="NOT"){const n=parseExpr(ts.slice(1),depth+1);n.neg=!n.neg;return n}
 if(ts[0]==="("&&closing(ts,0)===ts.length-1)return parseExpr(ts.slice(1,-1),depth+1);
 return parsePred(ts)
}
function parse(text){
 if(typeof text!=="string")fail("Неверный текст правила");
 let ts=tokens(text);if(!ts.length)fail("Пустое правило");const vs=[];
 if(ts[0].toLowerCase()==="with"){
  const parts=splitTop(ts.slice(1),"IF");
  if(parts.length!==2)fail("Ожидалась одна секция IF");
  for(const p of splitTop(parts[0],",")){
   if(p.length<3||p[1]!=="="||!NAME.test(p[0]))fail("Ошибка определения переменной");
   const value=untok(p.slice(2));vs.push({name:p[0],value:own(C.fields,value.toUpperCase())?value.toUpperCase():value})
  }ts=parts[1]
 }else if(ts[0].toLowerCase()==="if")ts=ts.slice(1);else fail("Правило должно начинаться с with или IF");
 const n=parseExpr(ts);return {variables:vs,root:n.kind==="group"?n:group("AND",[n])}
}
// Strict IPv4 and IPv6 including CIDR, scoped IPv6 and IPv4-mapped addresses, matching ipaddress.
function ipv4(s){const p=s.split(".");return p.length===4&&p.every(x=>/^(?:0|[1-9][0-9]{0,2})$/.test(x)&&Number(x)<=255)}
function ipv6(s){
 if(s.includes("%")){const p=s.split("%");if(p.length!==2||!p[1])return false;s=p[0]}
 if(!s.includes(":"))return false;
 if(s.includes(".")){const i=s.lastIndexOf(":");if(!ipv4(s.slice(i+1)))return false;s=s.slice(0,i+1)+"0:0"}
 const parts=s.split("::");if(parts.length>2)return false;
 const words=parts.flatMap(p=>p===""?[]:p.split(":"));
 return words.every(x=>/^[0-9a-fA-F]{1,4}$/.test(x))&&(parts.length===2?words.length<8:words.length===8)
}
function isIP(s){
 const p=s.split("/");if(p.length>2)return false;
 const a=p[0],v4=ipv4(a),v6=!v4&&ipv6(a);
 if(!v4&&!v6)return false;if(p.length===1)return true;
 const mask=p[1];if(UINT.test(mask))return Number(mask)<=(v4?32:128);
 if(!v4||!ipv4(mask))return false;
 const n=mask.split(".").reduce((acc,v)=>(acc*256+Number(v))>>>0,0),bits=n.toString(2).padStart(32,"0");
 return /^(?:1*0*|0*1*)$/.test(bits)
}
function literal(s,env){
 s=s.trim();
 if(own(env,s))return env[s];
 if(own(C.fields,s.toUpperCase()))return env[s.toUpperCase()];
 if(s.startsWith("@"))return UNKNOWN;
 if(/^~"(?:\\[\s\S]|[^"\\])*"$/.test(s))return scalar("regex");
 if(/^"(?:\\[\s\S]|[^"\\])*"$/.test(s))return scalar("string");
 if(UINT.test(s))return scalar("int");
 if(s.startsWith("[")&&s.endsWith("]")){
  const parts=splitTop(tokens(s.slice(1,-1)),",");
  if(parts.some(p=>!p.length))return UNKNOWN;
  const vals=parts.map(p=>literal(untok(p),env));
  if(vals.length&&new Set(vals.map(v=>v[0])).size===1&&vals.every(v=>v[1]==="scalar"&&["int","ip","string"].includes(v[0])))return [vals[0][0],"vector",1];
  return UNKNOWN
 }
 return isIP(s)?scalar("ip"):UNKNOWN
}
function typeLabel(t){return ({string:"строка",int:"целое",ip:"IP",regex:"regex",unknown:"?"}[t[0]]||t[0])+" / "+({scalar:"скаляр",vector:"вектор",unknown:"?"}[t[1]]||t[1])+(t[2]?" / R"+t[2]:"")}
function refs(s){try{return tokens(s).filter(t=>t.startsWith("@")&&!t.startsWith("@@"))}catch{return []}}
function initialEnv(){
 const env=Object.create(null);
 for(const [k,v] of Object.entries(C.fields)){
  const [kind,dim,r]=v.type.split(" / ");
  env[k]=[({строка:"string",целое:"int",IP:"ip",regex:"regex","?":"unknown"})[kind],({скаляр:"scalar",вектор:"vector","?":"unknown"})[dim],r?Number(r.slice(1)):0]
 }return env
}
function variableEnv(doc){const env=initialEnv();for(const v of doc.variables){try{env[v.name]=literal(v.value,env)}catch{env[v.name]=UNKNOWN}}return env}
function chain(n,env){
 let t=env[n.field]||UNKNOWN,quant=false;const rows=[],errs=[],warns=[];
 for(const f of n.funcs){
  const name=f.name,arg=f.arg.trim(),[kind,dim,rank]=t,known=kind!=="unknown",e=[],w=[];
  if(quant)e.push("any/all должна быть последней функцией");
  if(!own(FUNCTIONS,name)){e.push("Неизвестная функция "+name);t=UNKNOWN}
  else if(NOARG.has(name)){
   if(arg)e.push("Функция не принимает аргументы");
   if(["any","all","first"].includes(name)){
    if(known&&(dim!=="vector"||rank!==1))e.push("Нужен плоский список (вектор R1)");
    t=known?scalar(kind):UNKNOWN;if(name!=="first")quant=true
   }else if(name==="length"){if(known&&dim==="scalar"&&kind!=="string")e.push("length: нужна строка или список");t=scalar("int")}
  }else if(name==="json_path"){
   if(known&&(kind!=="string"||dim!=="scalar"))e.push("json_path: нужна скалярная строка");
   if(literal(arg,env)[0]!=="string")e.push("json_path: аргумент — строка JSONPath");
   if(arg.includes("[?(")&&/\]\./.test(arg))w.push("После фильтра JSONPath нужен отдельный вызов");
   t=scalar("string")
  }else if(name==="select"){
   if(known&&(dim!=="vector"||rank<2))e.push("select: нужен словарь R2/R3");
   if(!["string","regex","unknown"].includes(literal(arg,env)[0])||!arg)e.push("select: строка или regex");
   else if(unknown(literal(arg,env)))w.push("Тип аргумента select не определён")
  }else if(name==="extract"){
   if(known&&(dim!=="vector"||rank<2))e.push("extract: нужен словарь R2/R3");
   const args=arg.split(",").map(x=>x.trim());
   if(!args.every(x=>["keys","values","filenames"].includes(x)))e.push("extract: keys, values, filenames");
   if(rank===2&&args.includes("filenames"))e.push("filenames требует R3");
   t=["string","vector",1]
  }else if(name==="map"){
   for(const m of arg.split(",").map(x=>x.trim())){
    if(!own(MAPS,m))e.push("Неизвестный аргумент map: "+m);
    if(!["string","unknown"].includes(t[0]))e.push("map: нужны строковые данные");
    if(m==="length"){if(t[2]>1)w.push("map(length) на словаре: проверьте на PTAF");t=["int",t[1],t[2]]}
   }
  }
  rows.push([f,t,e,w]);errs.push(...e);warns.push(...w)
 }return [t,rows,errs,warns,quant]
}
function compatibleFunctions(t,quant=false){
 if(quant)return [];
 const [kind,dim,rank]=t;if(kind==="unknown")return Object.keys(FUNCTIONS);
 const r=[];
 if(dim==="vector"&&rank===1)r.push("all","any","first");
 if(dim==="vector"&&rank>1)r.push("select","extract");
 if(dim==="vector"||kind==="string")r.push("length");
 if(kind==="string"){r.push("map");if(dim==="scalar")r.push("json_path")}
 return r
}
function compatibleOperators(t,quant=false){
 const [kind,dim,rank]=t;
 if(kind==="unknown")return OPS.slice();
 if(dim==="vector"&&rank>1)return ["exists"];
 const r=[];
 if(dim==="vector")r.push("exists","contains");else{r.push("is_set");if(kind==="string")r.push("is_empty")}
 if(kind==="int")r.push("==","!=","eq","ne",">","<",">=","<=","gt","lt","ge","le","between","in");
 if(kind==="string")r.push("==","!=","eq","ne","matches","in");
 if(kind==="ip")r.push("==","!=","eq","ne","in");
 return r
}
function validate(doc){
 const errors=[],warnings=[],env=initialEnv();
 for(const v of doc.variables){
  const name=v.name,s=v.value;
  if(!NAME.test(name))errors.push("Некорректное имя "+name);
  if(own(env,name))errors.push("Повтор "+name);
  if(!s.trim())errors.push("Пустое значение "+name);
  for(const r of refs(s))if(!own(env,r))errors.push(name+": ссылка на ещё не определённую "+r);
  let t;
  try{t=literal(s,env)}catch(e){t=UNKNOWN;errors.push(name+": "+e.message)}
  if(unknown(t)){if(REF.test(s))warnings.push(name+": тип не определён");else errors.push(name+": некорректный или неподдерживаемый литерал/ссылка")}
  env[name]=t
 }
 for(const [p,n] of walk(doc.root)){
  const lab=p.map(i=>i+1).join(".")||"IF",err=s=>errors.push(lab+": "+s),warn=s=>warnings.push(lab+": "+s);
  if(n.kind==="group"){if(!n.children.length)err("Пустая группа");continue}
  if(!own(env,n.field)){if(PARAM.test(n.field))warn("Тип параметра правила неизвестен");else err("Неизвестная переменная "+n.field)}
  try{
   for(const r of refs(expr(n)))if(!own(env,r))err("Неизвестная локальная переменная "+r);
   const [t,,es,ws,quant]=chain(n,env);
   es.forEach(err);ws.forEach(warn);
   const [kind,dim,rank]=t,op=n.op,arg=n.arg.trim();
   if(!OPS.includes(op)){err("Неизвестный оператор "+op);continue}
   if(UNARY.has(op)){
    if(arg)err("Оператор не принимает аргумент");
    if(quant)warn("any/all с унарным оператором: документация неоднозначна, проверьте на PTAF");
    if(op==="exists"&&dim==="scalar"&&!quant)err("exists требует вектор");
    if(["is_empty","is_set"].includes(op)&&dim==="vector")err(op+" требует скаляр");
    if(op==="is_empty"&&!["string","unknown"].includes(kind))err("is_empty требует строку");
    continue
   }
   if(!arg){err("Нет аргумента");continue}
   const a=literal(arg,env);
   if(op==="between"){
    const bounds=splitTop(tokens(arg),"AND"),values=bounds.map(untok);
    if(bounds.length!==2||values.some(x=>literal(x,env)[0]!=="int"))err("between: два целых числа через and");
    else if(values.every(x=>UINT.test(x))&&BigInt(values[0])>BigInt(values[1]))err("Нижняя граница больше верхней")
   }else if(unknown(a)){
    if(REF.test(arg))warn("Тип аргумента не определён");else err("Некорректный или неподдерживаемый литерал: "+arg)
   }
   if([">","<",">=","<=","gt","lt","ge","le","between"].includes(op)){
    if(!["int","unknown"].includes(kind))err(op+" требует целое число");
    if(op!=="between"&&!["int","unknown"].includes(a[0]))err("Аргумент должен быть целым числом")
   }
   if(op==="matches"){
    if(!["string","unknown"].includes(kind))err("matches требует строку");
    if(!["string","regex","unknown"].includes(a[0])||a[1]==="vector")err("matches: аргумент строка или regex")
   }
   if(["in","contains"].includes(op)){
    if(!unknown(a)&&a[1]!=="vector")err(op+" требует список в аргументе");
    if(a[0]!=="unknown"&&kind!=="unknown"&&a[0]!==kind)err("Тип элементов списка не совпадает");
    if(op==="contains"&&(dim!=="vector"||rank!==1)&&kind!=="unknown")err("contains требует плоский список")
   }
   if(["==","!=","eq","ne"].includes(op)&&!unknown(a)&&kind!=="unknown"&&(kind!==a[0]||a[1]!=="scalar"))err("Несовместимые типы сравнения");
   if(op!=="contains"&&dim==="vector"){
    if(rank>1)err("Словарь: требуется extract или другая редукция");
    else warn("Вектор без any/all: в документации есть такие примеры; проверьте семантику")
   }
  }catch(e){err(e.message)}
 }return [errors,warnings]
}
function checkSchema(doc){
 if(!isObj(doc)||!Array.isArray(doc.variables))fail("Неверный проект");
 for(const v of doc.variables)if(!isObj(v)||!["name","value"].every(k=>typeof v[k]==="string"))fail("Неверная переменная");
 function check(n,depth=0){
  if(depth>60||!isObj(n)||typeof n.neg!=="boolean")fail("Неверный блок");
  if(n.kind==="group"){if(!["AND","OR"].includes(n.op)||!Array.isArray(n.children))fail("Неверная группа");for(const c of n.children)check(c,depth+1)}
  else if(n.kind==="condition"){
   if(!["field","op","arg"].every(k=>typeof n[k]==="string")||!Array.isArray(n.funcs))fail("Неверный предикат");
   for(const f of n.funcs)if(!isObj(f)||!["name","arg"].every(k=>typeof f[k]==="string"))fail("Неверная функция")
  }else fail("Неизвестный блок")
 }
 check(doc.root);if(doc.root.kind!=="group")fail("Корень должен быть группой");return doc
}
function analysis(doc){
 checkSchema(doc);const env=variableEnv(doc),contexts=Object.create(null),variables=Object.create(null);
 for(const [p,n] of walk(doc.root)){
  if(n.kind!=="condition")continue;
  const key=p.join("/");
  try{
   const [t,,errs,warns,q]=chain(n,env),stages=[];
   for(let i=0;i<=n.funcs.length;i++){
    let typ,quant;
    try{[typ,,,,quant]=chain({...n,funcs:n.funcs.slice(0,i)},env)}catch{typ=UNKNOWN;quant=false}
    stages.push({type:typeLabel(typ),functions:compatibleFunctions(typ,quant)})
   }
   contexts[key]={type:typeLabel(t),operators:compatibleOperators(t,q),stages,errors:errs,warnings:warns}
  }catch(e){contexts[key]={type:"?",operators:OPS.slice(),stages:[],errors:[e.message],warnings:[]}}
 }
 const [errors,warnings]=validate(doc);
 for(const v of doc.variables)variables[v.name]=typeLabel(env[v.name]||UNKNOWN);
 return {code:render(doc),errors,warnings,contexts,variables}
}
const catalog=()=>C;
function request(method,data){if(method==="catalog")return catalog();if(method==="analyze")return analysis(data);if(method==="parse"){const doc=checkSchema(parse(data.text));return {doc,analysis:analysis(doc)}}fail("Неизвестная операция")}
global.PTAF_ENGINE=Object.freeze({group,condition,func,empty,expr,render,tokens,untok,parse,literal,typeLabel,variableEnv,chain,compatibleFunctions,compatibleOperators,validate,checkSchema,analysis,catalog,request});
})(globalThis);
