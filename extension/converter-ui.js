"use strict";
(()=>{
 const el=id=>document.getElementById('converter-'+id);
 const dialog=el('dialog'),source=el('source'),output=el('result');
 let conversion=null;
 const isReverse=()=>el('direction').value==='reverse';
 const labels={candidate:'Конвертировано · кандидат',review:'Требуется проверка',blocked:'Перенос заблокирован'};
 const kinds={blocked:'Блок',review:'Проверить',info:'Информация'};
 function update(){
  const rev=isReverse();
  el('input-format').hidden=rev;el('output-format').hidden=!rev;
  el('from-studio').hidden=!rev;el('to-studio').hidden=rev;
  el('save').hidden=!rev;el('format-note').hidden=!rev;
  el('save').disabled=!rev||!conversion?.code;
  el('to-studio').disabled=rev||!conversion?.code;
  el('hint').textContent=rev?'Одно выражение PRO (IF / with).':'Одно правило 3.7.4: JSON или читаемый текст. AND / OR и скобки групп — на отдельных строках.';
  el('format-note').textContent='JSON — фрагмент expr, не полный файл штатного импорта.';
  output.value='';
  if(conversion?.code){
   try{output.value=rev&&el('output-format').value==='text'?Converter.format3(conversion.code):conversion.code}
   catch(e){el('format-note').textContent='Не удалось отобразить текст: '+e.message+'. JSON доступен.'}
  }
  el('copy').disabled=!output.value;
  PTAFLineNumbers.sync(source);PTAFLineNumbers.sync(output);
 }
 function clear(){
  conversion=null;update();el('status').className='';el('status').textContent='';
  el('notice').textContent='';el('issues').textContent='Здесь появятся предупреждения и причины блокировки.';
 }
 function forward(s){
  const format=el('input-format').value;
  if(format==='json'||format==='auto'&&/^[\[{]/.test(s)){
   let obj;try{obj=JSON.parse(s)}catch{throw Error('Ожидался JSON одного правила, не пакет.')}
   if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('Вставьте одно правило, а не пакет.');
   return Converter.convert(obj);
  }
  return Converter.convert(Converter.parse3Text(s));
 }
 function show(r){
  conversion=r;update();el('status').className=r.status;el('status').textContent=labels[r.status]||r.status;
  const host=el('issues');host.replaceChildren();
  if(!r.issues.length){host.textContent='Нет известных неоднозначностей. Проверьте на целевом стенде.';return}
  const groups=new Map();
  for(const x of r.issues){
   const key=x.level+'\u0000'+x.msg;
   if(!groups.has(key))groups.set(key,{...x,paths:[]});groups.get(key).paths.push(x.path);
  }
  const order={blocked:0,review:1,info:2};
  for(const x of [...groups.values()].sort((a,b)=>(order[a.level]??3)-(order[b.level]??3))){
   const d=document.createElement('details'),s=document.createElement('summary'),c=document.createElement('code');
   d.open=x.level!=='info';s.className=x.level;
   s.textContent=(kinds[x.level]||x.level)+' · '+x.msg+(x.paths.length>1?' ('+x.paths.length+' мест)':'');
   c.textContent=[...new Set(x.paths)].join('\n');d.append(s,c);host.append(d);
  }
 }
 function run(){
  clear();
  try{
   const s=source.value.replace(/^\uFEFF/,'').trim();if(!s)throw Error('Введите правило.');
   show(isReverse()?Converter.reverse(s):forward(s));
  }catch(e){show({status:'blocked',code:'',issues:[{level:'blocked',path:'input',msg:e.message}]})}
 }
 el('launch').addEventListener('click',()=>{if(!dialog.open){dialog.showModal();update();requestAnimationFrame(()=>PTAFLineNumbers.syncAll());source.focus()}});
 for(const id of ['close','done'])el(id).addEventListener('click',()=>dialog.close());
 el('direction').addEventListener('change',clear);
 el('input-format').addEventListener('change',clear);
 el('output-format').addEventListener('change',update);
 source.addEventListener('input',clear);
 el('run').addEventListener('click',run);
 el('example').addEventListener('click',()=>{
  source.value=isReverse()?'IF\n    REQUEST_METHOD == "POST"\n    AND\n    RESPONSE_STATUS_CODE == 200':el('input-format').value==='json'?JSON.stringify({expr:{and:[{operator:'=',variables:[{name:'REQUEST_METHOD'}],value:'POST'},{operator:'=',variables:[{name:'RESPONSE_CODE'}],value:{$numberLong:'200'}}]}},null,2):'REQUEST_METHOD Equals "POST"\nAND\nRESPONSE_CODE Equals 200';
  run();
 });
 el('open').addEventListener('click',()=>el('file').click());
 el('file').addEventListener('change',async()=>{
  const f=el('file').files[0];if(!f)return;
  try{source.value=await f.text();run()}catch(e){clear();el('notice').textContent=e.message}
  finally{el('file').value=''}
 });
 el('from-studio').addEventListener('click',async()=>{
  await window.studioReady;
  source.value=document.getElementById('code').value;run();
 });
 el('to-studio').addEventListener('click',async()=>{
  if(isReverse()||!conversion?.code)return;
  const code=conversion.code,review=conversion.status==='review';
  try{
   await window.studioReady;
   const current=document.getElementById('code');
   if(blockBusy||!catalog)throw Error('Дождитесь окончания обновления редактора.');
   const previous=current.value;
   if(previous!==code&&previous.trim()&&!confirm('Заменить текущее правило в редакторе?'+(sourcePending?' Неприменённый текст будет потерян.':' Предыдущее правило можно вернуть через Undo.')))return;
   if(review&&!confirm('Есть замечания к конвертации. Передать черновик в редактор для проверки?'))return;
   importConvertedRule(code,conversion.issues);dialog.close();current.focus();
   toast('Правило передано в редактор. На стенд не отправлено.');
  }catch(e){el('notice').textContent=e.message}
 });
 el('copy').addEventListener('click',async()=>{
  if(!output.value)return;
  try{await navigator.clipboard.writeText(output.value);el('notice').textContent='Скопировано.'}
  catch{output.focus();output.select();el('notice').textContent=document.execCommand('copy')?'Скопировано.':'Текст выделен. Нажмите Ctrl+C.'}
 });
 el('save').addEventListener('click',()=>{
  if(!isReverse()||!conversion?.code)return;
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([conversion.code],{type:'application/json'}));
  a.href=url;a.download='ptaf3-rule.expr.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
 clear();
})();
