'use strict';
const Converter=(()=>{
const scalar={REQUEST_METHOD:'REQUEST_METHOD',REQUEST_PATH:'REQUEST_PATH',REQUEST_URI:'REQUEST_URI',REQUEST_QUERY:'REQUEST_QUERY',REQUEST_RAW_BODY:'REQUEST_BODY',RESPONSE_BODY:'RESPONSE_BODY',RESPONSE_CODE:'RESPONSE_STATUS_CODE',CLIENT_CITY:'CLIENT_CITY',CLIENT_REGION:'CLIENT_REGION',CLIENT_COUNTRY_NAME:'CLIENT_COUNTRY',CLIENT_PROTO:'CLIENT_PROTO',CLIENT_IP:'CLIENT_IP'};
const vector={REQUEST_GET_ARGS:'REQUEST_GET',REQUEST_POST_ARGS:'REQUEST_POST',REQUEST_HEADERS:'REQUEST_HEADERS',RESPONSE_HEADERS:'RESPONSE_HEADERS',REQUEST_COOKIES:'REQUEST_COOKIES',REQUEST_FILES:'REQUEST_FILES'};
const aliases={REQUEST_HOST:['REQUEST_HEADERS','Host'],REQUEST_CONTENT_TYPE:['REQUEST_HEADERS','Content-Type'],RESPONSE_CONTENT_TYPE:['RESPONSE_HEADERS','Content-Type'],CLIENT_USERAGENT:['REQUEST_HEADERS','User-Agent']};
const maps=new Set(['lowercase','base64_decode','hex_decode','html_entity_decode','url_decode']);
const quote=s=>JSON.stringify(s); const regex=s=>'~'+quote(s);const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function parseInput(s){s=s.replace(/^\uFEFF/,'').trim();if(!s)throw Error('Нет данных');let a;try{a=JSON.parse(s)}catch(e){a=s.split(/\r?\n/).filter(x=>x.trim()).map((x,i)=>{try{return JSON.parse(x)}catch(e){throw Error('JSON Lines: строка '+(i+1)+': '+e.message)}})}if(Array.isArray(a)){return {records:a.filter(r=>typeof r?.name==='string'&&r.name.startsWith('_')),total:a.length,batch:true}}if(a&&typeof a.name==='string'&&!a.name.startsWith('_'))return {records:[],total:1,batch:true};return {records:[a],total:1,batch:false}}
function convert(r){const issues=[];const add=(level,path,msg)=>issues.push({level,path,msg});const warn=(p,m)=>add('review',p,m);const bad=(p,m)=>{add('blocked',p,m);return null};
const expr=r?.rule?.expr??r?.expr??r;
if(r?.rule){if(r.custom_filter)warn('custom_filter','Дополнительный исключающий фильтр не перенесён. Результат только для rule.expr.');if(r.filters?.length)warn('filters','Отдельные исключения не перенесены: '+r.filters.length);if(r.protector&&r.protector!=='rule-engine')warn('protector','Модуль '+r.protector+' требует отдельной проверки.');}
function leaf(n,p){
// The legacy REQUEST_ARGS combines request arguments. Distribute only positive, per-value predicates;
// aggregate counts and negative predicates are not distributive. Treat as a review-only approximation.
if(Array.isArray(n.variables)&&n.variables.length===1&&n.variables[0]?.name==='REQUEST_ARGS'){
 const v=n.variables[0],fs=v.preprocessors??[];
 if(!Array.isArray(fs)||fs.some(f=>!['get','iget','rget','extract_keys','extract_indices','lowercase','base64_decode','hex_decode','html_entity_decode','url_decode','length'].includes(f?.name))||!['=','ne','text','itext','regex','in','gt','lt','ge','le','call'].includes(n.operator)||n.operator==='call'&&!['cc.isset','cc.empty'].includes(n.value))return bad(p,'REQUEST_ARGS: недоказуемое объединение для данной цепочки/оператора.');
 add('info',p,'REQUEST_ARGS: подтверждено объединение GET и POST; распределяем по OR только поэлементные предикаты.');
 const parts=['REQUEST_GET_ARGS','REQUEST_POST_ARGS'].map(name=>leaf({...n,variables:[{...v,name}]},p+'.'+name));
 return parts.some(x=>x===null)?null:'('+parts.join(' OR ')+')';
}
if(!Array.isArray(n.variables)||n.variables.length!==1)return bad(p,'Несколько или ноль variables: логика объединения не подтверждена.');let v=n.variables[0],name=v?.name,base,kind,type='string';const knownIsset=n.operator==='call'&&n.value==='cc.isset'&&['REQUEST_GET_ARGS','REQUEST_POST_ARGS','REQUEST_HEADERS','RESPONSE_HEADERS','REQUEST_COOKIES'].includes(name)&&Array.isArray(v.preprocessors??[])&&(v.preprocessors??[]).length<=1&&(v.preprocessors??[]).every(f=>['get','iget','rget'].includes(f?.name));if(!v||typeof v!=='object'||Object.keys(v).some(k=>!['name','preprocessors'].includes(k)))return bad(p,'Неизвестная структура переменной.'); if(own(scalar,name)){base=scalar[name];kind='scalar';if(name==='RESPONSE_CODE')type='uint';if(name==='CLIENT_IP')type='ip';if(['REQUEST_RAW_BODY','CLIENT_COUNTRY_NAME','CLIENT_PROTO','CLIENT_CITY','CLIENT_REGION','REQUEST_PATH','REQUEST_URI','REQUEST_QUERY','RESPONSE_BODY'].includes(name))warn(p,'Проверить нормализацию и семантику '+name+'.');}else if(own(vector,name)){base=vector[name];kind='dict';const exactSelection=Array.isArray(v.preprocessors)&&v.preprocessors.length>0&&['get','iget'].includes(v.preprocessors[0]?.name)&&v.preprocessors.slice(1).every(f=>maps.has(f?.name)||f?.name==='length');
 const directPositive=['REQUEST_GET_ARGS','REQUEST_HEADERS','RESPONSE_HEADERS','REQUEST_COOKIES'].includes(name)&&exactSelection&&['=','text','itext','regex','in','gt','lt','ge','le'].includes(n.operator);
 if(knownIsset)add('info',p,'Подтверждённая проверка непустого значения коллекции '+name+'.');
 else if(directPositive)add('info',p,'Прямое соответствие коллекции с выборкой ключа и поэлементным сравнением: '+name+'. Проверка на стенде остаётся обязательной.');
 else warn(p,name==='REQUEST_POST_ARGS'?'REQUEST_POST_ARGS: сверить состав POST-параметров, в частности XML/JSON и multipart.':'Проверить кратность и квантор коллекции '+name+'.');}else if(own(aliases,name)){let [b,k]=aliases[name];base=b+'.select('+regex('(?i:^'+esc(k)+'$)')+').extract(values)';kind='list';warn(p,'Замена '+name+' выборкой заголовка: проверить отсутствующие и повторные значения.');}else return bad(p,(name==='REQUEST_JSON'?'REQUEST_JSON: точного аналога нет. Поиск regex в REQUEST_BODY возможен вручную, но не равнозначен разбору JSON (экранирование, вложенность, типы и регистр). Автоматическая замена отключена.':name==='RESPONSE_COOKIES'?'RESPONSE_COOKIES: перенос не поддерживается (нет аналога PRO).':'Нет проверенного аналога переменной '+name));
if(!Array.isArray(v.preprocessors??[]))return bad(p,'Неверный preprocessors');
for(let i=0;i<(v.preprocessors??[]).length;i++){const f=v.preprocessors[i],fp=p+'.preprocessors['+i+']';if(!f||typeof f!=='object'||Object.keys(f).some(k=>!['name','arguments'].includes(k)))return bad(fp,'Неизвестная структура функции.');const a=f.arguments??[];if(!Array.isArray(a))return bad(fp,'Неверные аргументы');if(['get','iget','rget'].includes(f.name)){if(kind!=='dict'||a.length!==1||typeof a[0]!=='string')return bad(fp,'Выборка требует словарь и один строковый аргумент');base+='.select('+(f.name==='get'?quote(a[0]):regex(f.name==='iget'?'(?i)^'+esc(a[0])+'$':a[0]))+(v.preprocessors[i+1]?.name==='extract_indices'?')':').extract(values)');kind=v.preprocessors[i+1]?.name==='extract_indices'?'selected_dict':'list';if(f.name==='rget')warn(fp,'rget → select(regex): проверить область совпадения и экранирование.');
 else if(f.name==='iget'&&/[^\x20-\x7e]/.test(a[0]))warn(fp,'iget: проверить регистронезависимое сравнение не-ASCII ключа.');
 else add('info',fp,'Точная выборка ключа: '+f.name+' → select'+(f.name==='iget'?' с якорями и (?i)':'')+'.');}else if(f.name==='extract_indices'){if(!['dict','selected_dict'].includes(kind)||a.length)return bad(fp,'extract_indices: требуется исходный или выбранный словарь.');base+='.extract(keys)';kind='list';warn(fp,'ТРЕБУЕТ ПРОВЕРКИ: extract_indices → extract(keys) — предполагаемый аналог, особенно после get/iget/rget. PRO может вернуть имена параметров вместо вложенных индексов. Не применять без сравнения результатов на стенде.');}else if(['extract_keys','get_filenames'].includes(f.name)){if(kind!=='dict'||a.length||f.name==='get_filenames'&&name!=='REQUEST_FILES')return bad(fp,'Недопустимая проекция');base+='.extract('+(f.name==='extract_keys'?'keys':'filenames')+')';kind='list';}else if(maps.has(f.name)){if(type!=='string'||a.length)return bad(fp,'Преобразование требует строки');if(kind==='dict'){base+='.extract(values)';kind='list';}base+='.map('+f.name+')';if(f.name==='lowercase')add('info',fp,'lowercase → map(lowercase): документированная операция.');else warn(fp,'Декодирование '+f.name+': проверить обработку ошибочного входа и повторное декодирование.');}else if(f.name==='count'){if(kind==='scalar'||a.length)return bad(fp,'count требует коллекцию');base+='.length()';kind='scalar';type='uint';}else if(f.name==='length'){if(type!=='string'||a.length)return bad(fp,'length требует строки');if(kind==='dict'){base+='.extract(values)';kind='list';}base+=kind==='scalar'?'.length()':'.map(length)';type='uint';}else return bad(fp,(f.name==='extract_indices'?'extract_indices: индексы структур 3.7.4 не равны ключам PRO; прямой аналог не установлен.':'Нет проверенного аналога функции '+f.name));}
let op=n.operator,val=n.value;if(kind==='dict'){base+='.extract(values)';kind='list';}let many=kind==='list';
if(op==='call'){
 if(!['cc.isset','cc.empty'].includes(val))return bad(p,'Модульный Call: '+String(val));
 if(type!=='string')return bad(p,'Call для нестрокового типа не подтверждён');
 if(val==='cc.empty')warn(p,'cc.empty: по новому пояснению TRUE означает присутствующее непустое значение, но это противоречит документации 3.7.4. Черновик по предоставленной трактовке; обязательно проверить на стенде. Не путать с PRO is_empty().');
 else if(many)add('info',p,'cc.isset: подтверждена проверка хотя бы одного непустого значения для коллекций с выборкой или без неё.');
 else warn(p,'Скалярный cc.isset → NOT is_empty(): проверить представление отсутствующего значения.');
 return many?base+'.map(length).any() > 0':'NOT ('+base+'.is_empty())';
}
if(many){base+='.any()';if(['nin','ntext'].includes(op))return bad(p,'Отрицание вхождения/подстроки в коллекции: уточнение касалось Does Not Equal; квантор пока не подтверждён.');if(op==='ne')warn(p,'Does Not Equal → any() !=: при отсутствии параметра FALSE; при смешанных значениях отличается от NOT(any() ==). Выбран поэлементный вариант, проверить на 3.7.4.');}
function literal(x){if(type==='uint'){if(x&&typeof x==='object'&&typeof x.$numberLong==='string'&&/^\d+$/.test(x.$numberLong))return x.$numberLong;if(typeof x==='number'&&Number.isSafeInteger(x)&&x>=0)return String(x);if(typeof x==='string'&&/^\d+$/.test(x)){warn(p,'Числовое значение было строкой.');return x;}return null;}if(type==='ip'){if(typeof x==='string'&&/^\d{1,3}(?:\.\d{1,3}){3}$/.test(x)&&x.split('.').every(y=>Number(y)<=255))return x;return null;}return typeof x==='string'?quote(x):null;}
if(['in','nin'].includes(op)){if(!Array.isArray(val)||!val.length)return bad(p,'Ожидался непустой список');let ls=val.map(literal);if(ls.some(x=>x===null))return bad(p,'Несовместимый тип элемента списка');return (op==='nin'?'NOT ':'')+base+' in ['+ls.join(', ')+']';}
if(type==='ip'){if(!['=','ne'].includes(op)||literal(val)===null)return bad(p,'IP: неподдерживаемый оператор или формат');add('info',p,'IP: сравнение с одноэлементным списком IPv4, согласно справочнику PRO.');return (op==='ne'?'NOT ':'')+base+' in ['+literal(val)+']';}
if(['text','itext','ntext','regex'].includes(op)){if(type!=='string'||typeof val!=='string')return bad(p,'Строковый оператор требует строки');if(op==='itext'){// Insert map before any()
base=base.replace(/\.any\(\)$/,'');base+='.map(lowercase)'+(many?'.any()':'');val=val.toLowerCase();if(/[^\x20-\x7e]/.test(val))warn(p,'Сравнение без регистра: проверить Unicode.');else add('info',p,'ASCII-подстрока без регистра: lowercase + matches; стандартная проверка на стенде.');}if(op==='regex'){
 if(/[\\"\x00-\x1f]/.test(val)||/\(\?(?:[=!]|<[=!]|>|R|[0-9]|\()/.test(val))warn(p,'Regex содержит экранирование, управляющие символы или специальные конструкции: проверить в PRO/Hyperscan.');
 else add('info',p,'Regex без сложного экранирования: обе версии используют Hyperscan. Компиляция на целевом стенде обязательна.');
}return (op==='ntext'?'NOT ':'')+base+' matches '+(op==='regex'?regex(val):quote(val));}
let syms={'=':'==',ne:'!=',gt:'>',lt:'<',ge:'>=',le:'<='};let sym=own(syms,op)?syms[op]:null;if(!sym)return bad(p,'Неизвестный или неподдерживаемый оператор '+op);if(!['=','ne'].includes(op)&&type!=='uint')return bad(p,'Реляционный оператор требует числовой контекст');let x=literal(val);if(x===null)return bad(p,'Несовместимый тип значения');return base+' '+sym+' '+x;}
function walk(n,p,depth=0){if(depth>100)return bad(p,'Слишком глубокое дерево');if(!n||typeof n!=='object'||Array.isArray(n))return bad(p,'Ожидался объект выражения');let keys=Object.keys(n);if(keys.length===1&&['and','or','not'].includes(keys[0])){let k=keys[0],a=n[k];if(!Array.isArray(a)||!a.length||k==='not'&&a.length!==1)return bad(p,'Неверная группа '+k);let out=a.map((x,i)=>walk(x,p+'.'+k+'['+i+']',depth+1));if(out.some(x=>x===null))return null;return k==='not'?'NOT ('+out[0]+')':'('+out.join('\n'+k.toUpperCase()+' ')+')';}if(keys.length===3&&['operator','variables','value'].every(k=>own(n,k)))return leaf(n,p);return bad(p,'Неизвестная структура выражения');}
const result=walk(expr,'rule.expr');return {name:r?.name??'Одиночное выражение',status:issues.some(x=>x.level==='blocked')?'blocked':issues.length?'review':'candidate',code:result===null?'':'if '+result,issues};}
function batch(s){let p=parseInput(s);return {...p,results:p.records.map(convert)};}
return {parseInput,convert,batch};})();
if(typeof module!=='undefined')module.exports=Converter;
// Strict first-pass reverse parser: unsupported constructs fail closed.
// v0.3: preserve filter expressions and distinguish coverage from review.
(()=>{
const old=Converter.convert;
function expand(n,notes,p){
 if(!n||typeof n!=='object'||Array.isArray(n))return n;
 const ks=Object.keys(n);
 if(ks.length===1&&['and','or','not'].includes(ks[0])&&Array.isArray(n[ks[0]]))return {[ks[0]]:n[ks[0]].map((x,i)=>expand(x,notes,p+'.'+ks[0]+'['+i+']'))};
 if(ks.length===3&&['operator','variables','value'].every(k=>Object.hasOwn(n,k))&&n.operator==='regex'&&Array.isArray(n.variables)&&n.variables.length>1&&n.variables.every(v=>v&&typeof v.name==='string'&&Object.keys(v).every(k=>['name','preprocessors'].includes(k))&&Array.isArray(v.preprocessors??[])&&(v.preprocessors??[]).every(f=>['get','iget','rget','extract_keys','get_filenames','lowercase','base64_decode','hex_decode','html_entity_decode','url_decode'].includes(f?.name)))){
 notes.push({level:'review',path:p,msg:'Несколько variables: разложение regex на OR предполагает проверку хотя бы одного значения объединённой коллекции. Подтвердить на 3.7.4.'});
 return {or:n.variables.map(v=>({...n,variables:[v]}))};
 }
 return n;
}
function part(expr,path){const notes=[];const r=old({expr:expand(expr,notes,path)});r.issues=r.issues.map(x=>({...x,path:x.path.replace(/^rule\.expr/,path)}));r.issues.push(...notes);
 // Routine platform validation remains visible, but does not count as an unresolved mapping.
 for(const x of r.issues)if(x.level==='review'&&/^Проверить нормализацию и семантику (REQUEST_PATH|REQUEST_URI|REQUEST_QUERY|RESPONSE_BODY)\.$/.test(x.msg))x.level='info';
 r.status=r.issues.some(x=>x.level==='blocked')?'blocked':r.issues.some(x=>x.level==='review')?'review':'candidate';
 return {path,status:r.status,code:r.code,issues:r.issues};}
Converter.convert=function(r){
 const main=part(r?.rule?.expr??r?.expr??r,'rule.expr');const issues=[...main.issues];
 const ignored={custom_filter:!!r?.custom_filter,filters:Array.isArray(r?.filters)?r.filters.length:0};
 if(r?.rule && (ignored.custom_filter||ignored.filters))issues.push({level:'info',path:'metadata',msg:'Внешние исключения вне rule.expr пропущены по согласованному требованию: '+(Number(ignored.custom_filter)+ignored.filters)+'. На статус кода не влияют.'});
 return {name:r?.name??'Одиночное выражение',status:main.status,code:main.code,issues,sections:[main],ignored};
};
Converter.batch=function(s){const p=Converter.parseInput(s);return {...p,results:p.records.map(Converter.convert)}};
})();

;(()=>{
const convert=Converter.convert;
Converter.convert=function(record){
 const r=convert(record);
 if(r.code&&globalThis.PTAF_ENGINE){
  try{
   const E=globalThis.PTAF_ENGINE, doc=E.checkSchema(E.parse(r.code)),[errors,warnings]=E.validate(doc);
   if(errors.length){
    r.issues.push(...errors.map(msg=>({level:'blocked',path:'PRO',msg:'Валидация синтаксиса/типов PRO: '+msg})));
    r.status='blocked';r.code='';
   }else{
    for(const msg of warnings)r.issues.push({level:'review',path:'PRO',msg:'Валидация PRO: '+msg});
    if(warnings.length)r.status='review';
   }
  }catch(e){
   r.issues.push({level:'blocked',path:'PRO',msg:'Парсер Rule Studio: '+e.message});
   r.status='blocked';r.code='';
  }
 }
 if(r.sections?.[0])r.sections[0]={...r.sections[0],status:r.status,code:r.code,issues:r.issues.filter(x=>x.path!=='metadata')};
 return r;
};
})();
