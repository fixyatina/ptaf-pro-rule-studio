/* Converter v0.5 — PRO AST adapter. Parser/validator from Rule Studio 0.6.9.
 * Unknown quantifiers, projections and runtime semantics are not silently approximated. */
(()=>{
'use strict';
const E=globalThis.PTAF_ENGINE;
const fields=Object.freeze({
 CLIENT_CITY:'CLIENT_CITY',CLIENT_COUNTRY:'CLIENT_COUNTRY_NAME',CLIENT_IP:'CLIENT_IP',CLIENT_PROTO:'CLIENT_PROTO',CLIENT_REGION:'CLIENT_REGION',
 REQUEST_BODY:'REQUEST_RAW_BODY',REQUEST_COOKIES:'REQUEST_COOKIES',REQUEST_FILES:'REQUEST_FILES',REQUEST_GET:'REQUEST_GET_ARGS',REQUEST_HEADERS:'REQUEST_HEADERS',
 REQUEST_METHOD:'REQUEST_METHOD',REQUEST_PATH:'REQUEST_PATH',REQUEST_POST:'REQUEST_POST_ARGS',REQUEST_QUERY:'REQUEST_QUERY',REQUEST_URI:'REQUEST_URI',
 RESPONSE_BODY:'RESPONSE_BODY',RESPONSE_HEADERS:'RESPONSE_HEADERS',RESPONSE_STATUS_CODE:'RESPONSE_CODE'
});
const maps=new Set(['lowercase','base64_decode','hex_decode','html_entity_decode','url_decode','length']);
const own=(o,k)=>Object.hasOwn(o,k);
const ref=/^@[A-Za-z_][A-Za-z_0-9]*$/;
const isuint=s=>/^\d+$/.test(s);
const ip4=s=>/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(s)&&s.split('.').every(x=>+x<=255);
const opposite={gt:'lt',lt:'gt'};
function decode(s,regex=false){
 const q=regex?s.slice(1):s;
 if(!/^"(?:\\[\s\S]|[^"\\])*"$/.test(q))throw Error('Ожидался строковый литерал');
 if(!regex){
  // Ordinary strings: only escapes whose meaning is explicit in the language reference.
  if(/\\(?!["\\])/.test(q.slice(1,-1).replace(/\\\\/g,'')))throw Error('Неоднозначное экранирование строкового литерала');
  return JSON.parse(q);
 }
 let result='';
 const body=q.slice(1,-1);
 for(let i=0;i<body.length;i++){
  const ch=body[i];
  if(ch!=='\\'){result+=ch;continue}
  if(i+1===body.length)throw Error('Незавершённое экранирование regex');
  const next=body[++i];
  result+=next==='\\'||next==='"'?next:'\\'+next;
 }
 return result;
}

function igetLiteral(pattern){
 let body;
 if(pattern.startsWith('(?i)^')&&pattern.endsWith('$'))body=pattern.slice(5,-1);
 else if(pattern.startsWith('(?i:^')&&pattern.endsWith('$)'))body=pattern.slice(5,-2);
 else return null;
 if(!body)return null;
 let out='';
 for(let i=0;i<body.length;i++){
  const c=body[i];
  if(c==='\\'){
   const next=body[++i];
   if(!next||!'.*+?^$[]{}()|\\'.includes(next))return null;
   out+=next;
  }else{
   if('.*+?^$[]{}()|'.includes(c))return null;
   out+=c;
  }
 }
 return out;
}

function list(s){const t=E.tokens(s);if(t[0]!=='['||t.at(-1)!==']')throw Error('Ожидался явный список');let a=[],p=[];for(const x of t.slice(1,-1)){if(x===','){if(!p.length)throw Error('Пустой элемент списка');a.push(E.untok(p));p=[]}else p.push(x)}if(!p.length)throw Error('Пустой список');a.push(E.untok(p));return a}
function reverse(source){
 const issues=[];let path='expr';const note=(level,msg,p=path)=>issues.push({level,path:p,msg});
 const fail=s=>{throw Error(s)};
 const review=s=>note('review',s);
 const info=s=>note('info',s);
 const wrap=(k,a)=>({[k]:a});
 const not=n=>wrap('not',[n]);
 try{
  if(!E)fail('Парсер PRO не загружен');
  if(typeof source!=='string'||source.length>500000)fail('Слишком большой или неверный исходный текст');
  const doc=E.checkSchema(E.parse(source));
  const [errors,warnings]=E.validate(doc);
  if(errors.length)fail('Проверка PRO: '+errors.join('; '));
  for(const w of warnings)note('review','Проверка PRO: '+w,'PRO');
  const vars=Object.create(null);
  for(const v of doc.variables)vars[v.name]=v.value;
  const used=new Set();
  function resolve(s,trail=[]){
   s=s.trim();
   if(s.startsWith('@@'))fail('Внешний параметр '+s+': требуется фактическое значение, автоматическая подстановка запрещена.');
   if(!ref.test(s))return s;
   if(!own(vars,s)||trail.includes(s))fail('Неизвестная или циклическая локальная переменная '+s);
   used.add(s);return resolve(vars[s],[...trail,s]);
  }
  function typed(s,type){
   s=resolve(s);
   if(type==='int'&&isuint(s)){const v=BigInt(s);if(v>9223372036854775807n)fail('Число выходит за диапазон MongoDB int64.');return {$numberLong:v.toString()};}
   if(type==='string'&&s.startsWith('"'))return decode(s);
   if(type==='ip'&&ip4(s))return s;
   fail('Неподдерживаемый литерал или тип: '+s);
  }
  const node=(v,operator,value)=>({operator,variables:[structuredClone(v)],value});
  function pred(n){
   const field=resolve(n.field).toUpperCase();
   if(!own(fields,field))fail('Нет подтверждённого соответствия переменной '+field);
   const v={name:fields[field]},fs=[];
   let [type,dim,rank]=E.variableEnv({variables:[]})[field];
   let projected=dim==='scalar',selected=false,quant=false,rawDict=dim==='vector'&&rank>1;
   if(['CLIENT_COUNTRY','CLIENT_PROTO','REQUEST_BODY'].includes(field))review('Проверить различие представления '+field+' и '+v.name+'.');
   function pp(name,args){fs.push(args?{name,arguments:args}:{name})}
   function save(){if(fs.length)v.preprocessors=fs;return v}
   for(const f of n.funcs){
    const name=f.name,a=resolve(f.arg);
    if(quant)fail('Квантор должен быть последним');
    if(name==='select'){
     if(!rawDict||selected||projected)fail('Последовательная/неоднозначная выборка select');
     if(a.startsWith('"'))pp('get',[decode(a)]);
     else if(a.startsWith('~"')){const pattern=decode(a,true),key=igetLiteral(pattern);if(key!==null)pp('iget',[key]);else{pp('rget',[pattern]);review('select(regex) → rget: проверить область совпадения, регистр и экранирование.')}}
     else fail('select: требуется строка или regex');
     selected=true;continue;
    }
    if(name==='extract'){
     if(!rawDict||projected)fail('extract требует исходный словарь');
     if(a==='values'){projected=true;rawDict=false;rank=1;continue}
     if(selected)fail('Проекция ключей/имён файлов после select: соответствие не подтверждено');
     if(a==='keys')pp('extract_keys');
     else if(a==='filenames'&&field==='REQUEST_FILES')pp('get_filenames');
     else fail('Нет подтверждённой единственной проекции: '+a);
     projected=true;rawDict=false;rank=1;continue;
    }
    if(name==='map'){
     if(rawDict||!projected)fail('map на словаре может изменять ключи и значения; требуется явная проекция.');
     for(const m of a.split(',').map(x=>x.trim())){
      if(type!=='string'||!maps.has(m))fail('Нет аналога map('+m+')');
      pp(m);if(m==='length')type='int';
     }
     if(dim==='vector')review('Поэлементные преобразования: проверить типы и кратность.');
     continue;
    }
    if(name==='length'){
     if(dim==='vector'){
      if(fs.some(x=>x.name==='length'))fail('Агрегирование после map(length) не подтверждено');
      pp('count');review('length коллекции → count: сверить кратность и набор элементов.');
     }else{if(type!=='string')fail('length требует строку');pp('length')}
     type='int';dim='scalar';rank=1;rawDict=false;projected=true;continue;
    }
    if(name==='any'){if(dim!=='vector'||!projected||rawDict)fail('any требует плоский список');quant=true;review('any(): проверить квантор сравнения в 3.7.4.');continue}
    if(name==='all')fail('all(): не подтверждена универсальная семантика для списков 3.7.4.');
    if(name==='first')fail('first(): порядок/единственность выбранного значения не гарантированы.');
    if(name==='json_path')fail('json_path: REQUEST_JSON в 3.7.4 не является эквивалентом JSONPath.');
    fail('Нет аналога функции '+name);
   }
   const op=n.op, arg=n.arg.trim();
   // The confirmed cc.isset pattern is a non-empty string value, not existence alone.
   if((op==='>'||op==='gt')&&/^0+$/.test(resolve(arg))&&dim==='vector'&&quant&&type==='int'&&n.funcs.length>=3&&
      n.funcs.at(-1).name==='any'&&n.funcs.at(-2).name==='map'&&resolve(n.funcs.at(-2).arg)==='length'&&
      n.funcs.at(-3).name==='extract'&&resolve(n.funcs.at(-3).arg)==='values'&&
      (n.funcs.length===3||n.funcs.length===4&&n.funcs[0].name==='select')&&
      fs.at(-1)?.name==='length'&&fs.slice(0,-1).every(x=>['get','iget','rget'].includes(x.name))){
    fs.pop();
    note('info','Подтверждённое соответствие проверки непустой коллекции → cc.isset. cc.empty не восстанавливается автоматически из-за противоречивой семантики.');
    return node(save(),'call','cc.isset');
   }

   if(op==='exists'){
    if(dim!=='vector'||quant)fail('exists: требуется коллекция без квантора');
    pp('count');review('exists() → count > 0: проверить отсутствие, пустой список и кратность.');
    return node(save(),'gt',{$numberLong:'0'});
   }
   if(op==='is_empty'){
    if(dim!=='scalar'||type!=='string'||quant)fail('is_empty для коллекции не подтверждено');
    fail('PRO is_empty() нельзя однозначно перенести в cc.empty: новое пояснение противоречит документации.');
   }
   if(op==='is_set')fail('is_set(): PRO допускает пустую строку, cc.isset 3.7.4 — непустое значение. Точного аналога нет.');
   if(op==='contains'){
    if(dim!=='vector'||rank!==1||!projected||quant)fail('contains требует явный плоский список');
    const values=list(resolve(arg)).map(x=>typed(x,type));
    review('contains (список) → AND отдельных Equals: черновик, проверить квантор и повторяющиеся элементы.');
    return wrap('and',values.map(x=>node(save(),'=',x)));
   }
   if(dim==='vector'&&!quant)fail('Для сравнения коллекции требуется явная any(); неявный квантор неоднозначен.');
   if(rawDict)fail('Требуется проекция словаря');
   if(op==='between'){
    if(dim!=='scalar'||type!=='int')fail('between: для коллекции границы могут совпасть с разными элементами.');
    const t=E.tokens(arg),i=t.findIndex(x=>x.toUpperCase()==='AND');
    if(i<1||i===t.length-1)fail('Некорректные границы between');
    const a=typed(E.untok(t.slice(0,i)),'int'),b=typed(E.untok(t.slice(i+1)),'int');
    if(BigInt(a.$numberLong)>BigInt(b.$numberLong))fail('Обратный диапазон');
    review('between → ge AND le. Коды ge/le в экспорте не наблюдались; подтвердить в UI/API.');
    return wrap('and',[node(save(),'ge',a),node(save(),'le',b)]);
   }
   if(op==='matches'){
    if(type!=='string')fail('matches требует строку');
    const s=resolve(arg),rx=s.startsWith('~"');
    if(rx)review('Regex: проверить экранирование и режим Hyperscan.');
    return node(save(),rx?'regex':'text',decode(s,rx));
   }
   if(op==='in'){
    const values=list(resolve(arg)).map(x=>typed(x,type));
    if(type==='ip')review('IP: проверить формат списка в 3.7.4; CIDR/IPv6 пока не переносим.');
    return node(save(),'in',values);
   }
   const ops={'==':'=',eq:'=','!=':'ne',ne:'ne','>':'gt',gt:'gt','<':'lt',lt:'lt','>=':'ge',ge:'ge','<=':'le',le:'le'};
   if(!own(ops,op))fail('Нет аналога оператора '+op);
   const o=ops[op];
   if(quant&&o==='ne')review('any() != → Does Not Equal: проверить смешанные значения; при отсутствии параметра условие должно быть FALSE.');
   if(['ge','le'].includes(o))review('Код '+o+' не наблюдался в предоставленном экспорте; подтвердить в UI/API.');
   if(type==='ip')review('IP: подтвердить сравнение адреса в 3.7.4.');
   return node(save(),o,typed(arg,type));
  }
  function walk(n,p,depth=0){
   path=p;if(depth>60)fail('Слишком глубокое дерево');
   let result;
   if(n.kind==='group'){
    const children=n.children.map((c,i)=>walk(c,p+'.'+n.op.toLowerCase()+'['+i+']',depth+1));
    result=children.length===1?children[0]:wrap(n.op.toLowerCase(),children);
   }else result=pred(n);
   return n.neg?not(result):result;
  }
  const expr=walk(doc.root,'expr');
  if(used.size)note('info','Подставлены локальные переменные: '+[...used].join(', '),'with');
  if(doc.variables.some(v=>!used.has(v.name)))note('info','Неиспользуемые определения with не переносятся.','with');
  note('info','Результат — фрагмент expr, не полный объект импорта. Проверка на стенде обязательна.','expr');
  return {name:'PRO → 3.7.4',status:issues.some(x=>x.level==='review')?'review':'candidate',code:JSON.stringify({expr},null,2),issues};
 }catch(e){note('blocked',e.message);return {name:'PRO → 3.7.4',status:'blocked',code:'',issues}}
}
Converter.reverse=reverse;
})();


Converter.reverseBatch=function(source){
 const s=source.replace(/^\uFEFF/,'').trim();
 if(!s.startsWith('['))return {total:1,results:[Converter.reverse(s)]};
 const entries=JSON.parse(s);
 if(!Array.isArray(entries)||!entries.length)throw Error('Ожидался непустой массив правил PRO.');
 if(entries.length>10000)throw Error('Слишком много правил.');
 return {total:entries.length,results:entries.map((r,i)=>{
  const code=typeof r==='string'?r:r?.code;
  const name=typeof r?.name==='string'?r.name:'PRO #'+(i+1);
  if(typeof code!=='string')return {name,status:'blocked',code:'',issues:[{level:'blocked',path:'input',msg:'Ожидалась строка PRO или объект с полем code.'}]};
  return {...Converter.reverse(code),name};
 })};
};


// Display-only rendering of the native 3.7.4 expression tree. Not a new rule language.
Converter.format3=function(source){
 const obj=typeof source==='string'?JSON.parse(source):source;
 const expr=obj?.rule?.expr??obj?.expr??obj;
 const operators=Object.freeze({'=':'Equals',ne:'Does Not Equal',gt:'Greater Than',lt:'Less Than',ge:'Greater Than (Or Equal To)',le:'Less Than (Or Equal To)',text:'Contains',itext:'Contains (Case-Insensitive)',ntext:'Does Not Contain',regex:'Regex',in:'In',nin:'Not In',call:'Call'});
 const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
 function raw(s){return s.replace(/[\x00-\x1f\x7f]/g,c=>JSON.stringify(c).slice(1,-1));}
 function val(x){if(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===1&&typeof x.$numberLong==='string'&&/^-?\d+$/.test(x.$numberLong))return x.$numberLong;
 if(Array.isArray(x))return '['+x.map(val).join(', ')+']';
 if(typeof x==='string'||typeof x==='number'||typeof x==='boolean'||x===null)return JSON.stringify(x);
 throw Error('Неподдерживаемый литерал 3.7.4');}
 function field(v){if(!v||typeof v.name!=='string')throw Error('Неверная переменная');
 return v.name+(v.preprocessors??[]).map(f=>{if(!f||typeof f.name!=='string')throw Error('Неверная функция');let a=f.arguments??[];if(!Array.isArray(a))throw Error('Неверные аргументы функции');return '.'+f.name+(a.length?'('+a.map(x=>typeof x==='string'?raw(x):val(x)).join(', ')+')':'')}).join('');}
 function node(n,depth=0,root=false){
 if(depth>100||!n||typeof n!=='object'||Array.isArray(n))throw Error('Неверное дерево выражения');
 const pad='    '.repeat(depth),keys=Object.keys(n);
 if(keys.length===1&&['and','or','not'].includes(keys[0])){
  const k=keys[0],children=n[k];if(!Array.isArray(children)||!children.length||k==='not'&&children.length!==1)throw Error('Неверная группа '+k);
  if(k==='not')return pad+'NOT (\n'+node(children[0],depth+1,true)+'\n'+pad+')';
  const d=root?depth:depth+1,p='    '.repeat(d);
  const body=children.map(c=>node(c,d,false)).join('\n'+p+k.toUpperCase()+'\n');
  return root?body:pad+'(\n'+body+'\n'+pad+')';
 }
 if(!own(operators,n.operator)||!Array.isArray(n.variables)||!n.variables.length||!own(n,'value'))throw Error('Неподдерживаемый предикат 3.7.4');
 return pad+n.variables.map(field).join(', ')+' '+operators[n.operator]+' '+(n.operator==='call'&&typeof n.value==='string'?raw(n.value):val(n.value));
 }
 return node(expr,0,true);
};


// Display notation is a local convenience parser, not a native PTAF3 import language.
Converter.parse3Text=function(source){
 if(typeof source!=='string'||!source.trim()||source.length>500000)throw Error('Пустое или слишком большое выражение.');
 const ops=[
 ['Does Not Contain (Case-Insensitive)','nitext'],
 ['Contains (Case-Insensitive)','itext'],
 ['Greater Than (Or Equal To)','ge'],
 ['Less Than (Or Equal To)','le'],
 ['Does Not Equal','ne'],['Does Not Contain','ntext'],
 ['Greater Than','gt'],['Less Than','lt'],['Not In','nin'],
 ['Equals','='],['Contains','text'],['Regex','regex'],['In','in'],['Call','call']
 ];
 const noarg=new Set(['count','length','extract_keys','extract_indices','get_filenames','lowercase','base64_decode','base64url_decode','hex_decode','html_entity_decode','url_decode','remove_schema','with_raw_xml','with_raw_json','join']);
 const onearg=new Set(['get','iget','rget']);
 const lines=source.replace(/^\uFEFF/,'').split(/\r?\n/).map((s,i)=>({s:s.trim(),line:i+1})).filter(x=>x.s);
 let pos=0;
 const err=(line,msg)=>{throw Error('Строка '+line+': '+msg)};
 function pred(s,line){
  let i=0;
  const m=/^[A-Z][A-Z_0-9]*/.exec(s);
  if(!m)err(line,'Ожидалось имя переменной PTAF 3.7.4.');
  const v={name:m[0]},fs=[];i=m[0].length;
  const ws=()=>{while(i<s.length&&/\s/.test(s[i]))i++};
  ws();
  while(s[i]==='.'){
   i++;ws();const m=/^[a-z_][a-z_0-9]*/.exec(s.slice(i));
   if(!m)err(line,'Ожидалось имя функции.');
   const name=m[0];i+=name.length;ws();
   if(!noarg.has(name)&&!onearg.has(name))err(line,'Неизвестная функция '+name+'.');
   const f={name};
   if(s[i]==='('){
    const start=++i;let depth=1,cls=false;
    for(;i<s.length;i++){
     const c=s[i];
     if(c==='\\'&&name==='rget'){i++;continue}
     if(name==='rget'){
      if(c==='['&&!cls){cls=true;continue}
      if(c===']'&&cls){cls=false;continue}
      if(cls)continue;
     }
     if(c==='(')depth++;
     if(c===')'){depth--;if(!depth)break}
    }
    if(depth!==0||i>=s.length)err(line,'Незакрытые скобки функции '+name+'.');
    const raw=s.slice(start,i);i++;ws();
    if(noarg.has(name)){if(raw.trim())err(line,'Функция '+name+' не принимает аргумент.')}
    else {if(!raw.length)err(line,'Пустой аргумент '+name+'.');f.arguments=[raw];}
   }else if(onearg.has(name))err(line,'Функция '+name+' требует аргумент в скобках.');
   fs.push(f);ws();
  }
  if(fs.length)v.preprocessors=fs;
  const rest=s.slice(i),pair=ops.find(([label])=>rest.toLowerCase().startsWith(label.toLowerCase()+' '));
  if(!pair)err(line,'Неизвестный оператор. Используйте Equals, Greater Than, Call, Regex и т. д.');
  const [label,operator]=pair;
  const valueText=rest.slice(label.length).trim();
  if(!valueText)err(line,'Отсутствует значение.');
  let value;
  if(operator==='call'){
   if(!/^[A-Za-z_][A-Za-z_0-9]*(?:\.[A-Za-z_][A-Za-z_0-9]*)+$/.test(valueText))err(line,'Ожидалось имя метода Call, например cc.isset.');
   value=valueText;
  }else if(operator==='in'||operator==='nin'){
   try{value=JSON.parse(valueText)}catch{err(line,'Для списка используйте JSON-массив: ["a", "b"].')}
   if(!Array.isArray(value)||!value.length||value.some(x=>typeof x!=='string'&&!(Number.isSafeInteger(x)&&x>=0)&&!(x&&typeof x.$numberLong==='string'&&/^\d+$/.test(x.$numberLong))))err(line,'Ожидался непустой список строк или неотрицательных целых чисел.');
   value=value.map(x=>typeof x==='number'?{$numberLong:String(x)}:x);
  }else if(/^\d+$/.test(valueText)){value={$numberLong:BigInt(valueText).toString()}}
  else if(valueText.startsWith('"')){
   try{value=JSON.parse(valueText)}catch{err(line,'Некорректная строка в кавычках.')}
   if(typeof value!=='string')err(line,'Ожидалась строка.');
  }else if(operator==='regex'){value=valueText}
  else err(line,'Строковое значение заключите в двойные кавычки; числа пишите без кавычек.');
  return {operator,variables:[v],value};
 }
 function atom(depth){
  if(depth>60)throw Error('Слишком глубокая вложенность.');
  if(pos>=lines.length)throw Error('Ожидалось условие.');
  const {s,line}=lines[pos++];
  if(/^NOT\s*\($/i.test(s)||s==='('){
   const n=group(depth+1);
   if(lines[pos]?.s!==')')err(line,'Нет закрывающей скобки на отдельной строке.');
   pos++;return /^NOT/i.test(s)?{not:[n]}:n;
  }
  if(/^NOT\s+/i.test(s))return {not:[pred(s.replace(/^NOT\s+/i,''),line)]};
  if(/^(AND|OR|\))$/i.test(s))err(line,'Ожидался предикат.');
  return pred(s,line);
 }
 function group(depth){
  const children=[atom(depth)];let op=null;
  while(pos<lines.length&&lines[pos].s!==')'){
   const {s,line}=lines[pos++];
   if(!/^(AND|OR)$/i.test(s))err(line,'AND / OR должны быть на отдельной строке.');
   const k=s.toLowerCase();
   if(op&&op!==k)err(line,'Для смешанных AND и OR нужны явные группы в скобках.');
   op=k;children.push(atom(depth));
  }
  return op?{[op]:children}:children[0];
 }
 const expr=group(0);
 if(pos!==lines.length)err(lines[pos].line,'Лишняя закрывающая скобка.');
 return {expr};
};

Converter.forwardInput=function(source,format='auto'){
 const s=source.replace(/^\uFEFF/,'').trim();
 if(format==='json'||format==='auto'&&/^[\[{]/.test(s))return Converter.batch(source);
 const obj=Converter.parse3Text(source);
 return {total:1,records:[obj],results:[Converter.convert(obj)]};
};
