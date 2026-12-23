import {FIXTURES} from './fixtures.mjs';
import {parseDiff,validateReport,logStatus,checkSecrets,triageSummary,decisionKey,restoreDecisions,sha256} from './core.mjs';
const $=id=>document.getElementById(id);
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n};
const labels={passed:'УСПЕШНО',failed:'ПРОВАЛЕН',unverified:'НЕ ПРОВЕРЕН','not-run':'НЕ ЗАПУСКАЛСЯ',critical:'КРИТИЧЕСКАЯ',high:'ВЫСОКАЯ',medium:'СРЕДНЯЯ',low:'НИЗКАЯ',hypothesis:'ГИПОТЕЗА','confirmed-by-diff':'ВЫВОД МОДЕЛИ ПО DIFF',pending:'ОЖИДАЕТ РЕШЕНИЯ',confirmed:'ПОДТВЕРЖДЕНО',rejected:'ОТКЛОНЕНО','OpenRouter live':'OpenRouter · live',empty:'Нет diff'};
const label=v=>labels[v]||v;
let selected=FIXTURES[0],files=[],live=false,local=false,report=null,busy=false,logs={},history=[],diffHash='',currentTest=null,selectionEpoch=0,logEpoch=0,parsed=false;
let rows=new Map(),fileNodes=new Map();
try{history=JSON.parse(localStorage.getItem('osk-review-history')||'[]');if(!Array.isArray(history))history=[];history=history.filter(h=>h&&typeof h.when==='string'&&typeof h.title==='string'&&['confirmed','rejected'].includes(h.decision));}catch{}
const err=m=>{$('error').textContent=m;$('error').className=m?'error':'';};
function toast(m){$('toast').textContent=m}
function setTone(id,tone){$(id).closest('.gate').dataset.tone=tone}
function store(){try{localStorage.setItem('osk-review-history',JSON.stringify(history.slice(0,100)))}catch{toast('Историю не удалось сохранить в браузере.')}}
function notice(){
 $('mode').textContent=live?'Live / локальный сервер':local?'Локальная проверка':'Интерактивная проверка';
 $('notice').textContent=live?'LIVE-РЕЖИМ / Бесплатные модели OpenRouter. Требуется согласие. Код не выполняется.':'Интерактивный сценарий · отчёты по примерам подготовлены заранее. Реальное AI-ревью через OpenRouter доступно в локальной версии.';
 $('import').disabled=!local;$('run').firstChild.textContent=live?'Анализировать с AI ':'Проверить изменения ';
 $('consent').disabled=!live;$('consent').closest('label').hidden=!live;
 $('importHelp').textContent=local?'Импорт публичного PR выполняет локальный сервер без записи в GitHub.':'Здесь можно просмотреть свой diff; анализ и импорт GitHub доступны в локальной версии.';
}
function historyUI(){
 const out=$('history');out.replaceChildren();
 if(!history.length)out.append(el('p','Решений пока нет.','empty'));
 for(const h of history.slice(0,30)){
  const row=el('div',undefined,'history');
  row.append(el('strong',label(h.decision)+' · '+h.title),el('span',(h.file||'')+':'+(h.line||'?')),el('small',new Date(h.when).toLocaleString('ru-RU')+' · '+(h.diffHash?'diff '+h.diffHash.slice(0,12):'Ранее сохранённое решение')));
  out.append(row);
 }
}
function updateGates(){
 const add=files.reduce((n,f)=>n+f.lines.filter(r=>r.kind==='+').length,0),del=files.reduce((n,f)=>n+f.lines.filter(r=>r.kind==='-').length,0);
 $('diffGate').textContent=!parsed?'Ошибка':files.length?'Разобран':'Пустой';
 $('stats').textContent=files.length+' файл(ов) · +'+add+' / −'+del;
 setTone('diffGate',!parsed?'warn':files.length?'good':'neutral');
 const testState=currentTest?.status||'not-run';
 $('testState').textContent=label(testState);$('testGateNote').textContent=currentTest?.verified?'SHA-256 · привязка к diff':testState==='unverified'?'Источник не подтверждён':'Отдельный результат';
 setTone('testState',testState==='failed'?'warn':testState==='passed'?'good':'neutral');
 const state=triageSummary(report);
 $('evidenceGate').textContent=report?state.valid+' / '+(state.valid+state.withheld):'—';
 $('evidenceNote').textContent=report?(state.valid?'Цитаты проверены':'Нет валидных замечаний')+(state.withheld?' · скрыто '+state.withheld:''):'Ожидает отчёт';
 setTone('evidenceGate',state.withheld?'warn':report&&state.valid?'good':'neutral');
 $('triageGate').textContent=report?state.decided+' / '+state.valid:'—';
 $('triageNote').textContent=report?(state.valid?state.confirmed+' принято · '+state.rejected+' отклонено':'Замечаний нет'):'Решение человека';
 setTone('triageGate',state.pending?'warn':state.decided?'good':'neutral');
}
async function copyText(text,button){
 const original=button.textContent;
 try{await navigator.clipboard.writeText(text);button.textContent='Скопировано';toast('Скопировано в буфер обмена.');setTimeout(()=>{if(button.isConnected)button.textContent=original},1400)}
 catch{toast('Буфер обмена недоступен. Выберите текст вручную.');button.textContent='Недоступно'}
}
$('copyFingerprint').onclick=()=>copyText(diffHash,$('copyFingerprint'));
function jumpTo(f){
 const row=rows.get(JSON.stringify([f.file,f.line]));if(!row)return;
 for(const r of rows.values())r.classList.remove('target');
 row.classList.add('target');row.scrollIntoView({block:'center',inline:'nearest',behavior:'auto'});row.focus({preventScroll:true});
 toast('Показана строка '+f.line+' файла '+f.file);
}
async function select(item){
 const epoch=++selectionEpoch;selected=item;report=null;diffHash='';parsed=false;files=[];rows=new Map();fileNodes=new Map();
 err('');$('status').textContent='В очереди';$('title').textContent=item.title;$('meta').textContent=item.label;
 $('summary').textContent='Запустите проверку, чтобы увидеть отчёт.';$('findings').replaceChildren();$('model').textContent='';$('export').disabled=true;$('jumpReport').hidden=true;$('triageTools').hidden=true;$('findingFilter').value='all';
 $('fingerprint').textContent='Diff SHA-256: вычисление…';$('copyFingerprint').disabled=true;$('consent').checked=false;$('logFile').value='';
 $('queue').querySelectorAll('button').forEach(b=>{const current=b.dataset.id===item.id;b.classList.toggle('active',current);b.setAttribute('aria-pressed',String(current))});
 $('diff').replaceChildren();$('fileList').replaceChildren();
 try{files=parseDiff(item.diff);parsed=true}catch(e){err(e.message)}
 for(const f of files){
  const wrap=el('div',undefined,'file');wrap.tabIndex=-1;fileNodes.set(f.path,wrap);
  const title=el('h4',f.path);wrap.append(title);
  const nav=el('button',f.path,'file-nav');nav.onclick=()=>{wrap.scrollIntoView({block:'center'});wrap.focus({preventScroll:true})};$('fileList').append(nav);
  const code=el('div',undefined,'code');code.tabIndex=0;code.setAttribute('role','region');code.setAttribute('aria-label','Diff '+f.path);
  for(const r of f.lines){
   const row=el('div',undefined,'row '+(r.kind==='+'?'plus':r.kind==='-'?'minus':''));
   row.append(el('span',r.old??''),el('span',r.new??''),el('span',r.kind,'marker'),el('span',r.text));
   if(r.kind==='+'){row.tabIndex=-1;row.setAttribute('aria-label',f.path+':'+r.new+' '+r.text);rows.set(JSON.stringify([f.path,r.new]),row)}
   code.append(row);
  }
  wrap.append(code);$('diff').append(wrap);
 }
 if(!files.length)$('diff').append(el('p',parsed?'Нет изменённых текстовых строк.':'Проверьте формат diff.','empty'));
 showLog(null);const initialLogEpoch=logEpoch;historyUI();updateGates();
 try{const hash=await sha256(item.diff);if(epoch!==selectionEpoch)return;diffHash=hash;$('fingerprint').textContent='Diff SHA-256: '+hash.slice(0,16)+'…';$('fingerprint').title=hash;$('copyFingerprint').disabled=false;if(initialLogEpoch===logEpoch)await showLog(logs[item.log])}catch{if(epoch===selectionEpoch){$('fingerprint').textContent='Отпечаток diff недоступен';await showLog(logs[item.log])}}
}
async function showLog(log){
 const epoch=++logEpoch;currentTest=log?{status:'unverified',verified:false,source:log.sha256?'fixture':'external'}:null;
 $('testLog').replaceChildren();$('toggleLog').disabled=!log;$('toggleLog').setAttribute('aria-expanded','false');$('toggleLog').textContent='Развернуть лог';
 if(!log){$('testLog').append(el('div','Для этого изменения тест не запускался и лог не импортирован.','empty'));updateGates();return}
 const box=el('div',undefined,'test');
 box.append(el('strong',log.sha256?'Записанный синтетический тест · код выхода '+log.exitCode:'Лог пользователя (подлинность не подтверждена)'),el('pre',log.log||log.text));
 $('testLog').append(box);updateGates();
 if(log.sha256){
  box.append(el('small','SHA-256 '+log.sha256),el('small','Diff SHA-256 '+log.diffSha256));
  try{
   const hash=await sha256(log.log);
   if(epoch!==logEpoch||!box.isConnected)return;
   const valid=hash===log.sha256&&diffHash===log.diffSha256;
   currentTest={status:valid?log.status:'unverified',verified:valid,source:'fixture',logSha256:log.sha256,diffSha256:log.diffSha256,exitCode:log.exitCode};
   box.append(el('div',valid?'Хеш лога проверен · соответствует выбранному diff':'Ошибка проверки целостности или привязки к diff','verified'));
  }catch{if(epoch===logEpoch)box.append(el('div','Проверка хеша недоступна'))}
  updateGates();
 }
}
$('toggleLog').onclick=()=>{const box=$('testLog').querySelector('.test');if(!box)return;const expanded=box.classList.toggle('expanded');$('toggleLog').setAttribute('aria-expanded',String(expanded));$('toggleLog').textContent=expanded?'Свернуть лог':'Развернуть лог'};
function renderReport(){
 const out=$('findings');out.replaceChildren();
 if(!report)return;
 $('summary').textContent=report.summary;$('model').textContent=label(report.source)+' · '+(report.model||'Без модели');
 const state=triageSummary(report);
 $('status').textContent=state.pending?'Требует проверки':state.valid?'Решение принято':'Проверка завершена';
 $('triageTools').hidden=!state.valid;$('export').disabled=false;$('jumpReport').hidden=false;
 if(state.withheld)out.append(el('p',state.withheld+' замечаний скрыто из-за отсутствия доказательств.','empty'));
 if(!state.valid)out.append(el('p','Обоснованных замечаний нет. Это не гарантирует корректность.','empty'));
 const filter=$('findingFilter').value, visible=report.findings.filter(f=>filter==='all'||f.decision===filter);
 $('findingCount').textContent=visible.length+' из '+state.valid;
 if(state.valid&&!visible.length)out.append(el('p','Нет замечаний с выбранным статусом.','empty'));
 for(const f of visible){
  const card=el('article',undefined,'finding');const top=el('div',undefined,'finding-top');
  top.append(el('span',label(f.severity),'severity '+f.severity),el('span',f.certainty==='confirmed-by-diff'&&!report.model?'ЦИТАТА ПРОВЕРЕНА':label(f.certainty),'certainty'));card.append(top,el('h4',f.title));
  const cite=el('div',undefined,'citation'),target=el('button',f.file+':'+f.line),copy=el('button','Копировать цитату','quiet');
  target.title='Перейти к строке';target.onclick=()=>jumpTo(f);copy.onclick=()=>copyText(f.file+':'+f.line+'\n'+f.evidence,copy);cite.append(target,copy);
  card.append(cite,el('code',f.evidence),el('p',f.explanation),el('p','Предложение: '+f.suggestion));
  const controls=el('div',undefined,'decision-controls');
  for(const decision of ['confirmed','rejected']){
   const b=el('button',decision==='confirmed'?'Подтвердить замечание':'Отклонить замечание',f.decision===decision?'selected':'');b.disabled=f.decision===decision;
   b.setAttribute('aria-pressed',String(f.decision===decision));
   b.onclick=()=>{
    f.decision=decision;history.unshift({when:new Date().toISOString(),decision,title:f.title,file:f.file,line:f.line,diffHash,key:decisionKey(diffHash,f)});
    store();renderReport();historyUI();toast('Решение сохранено: '+label(decision));
    const replacement=out.querySelector('.finding .decision-controls button:not(:disabled)');replacement?.focus({preventScroll:true});
   };controls.append(b);
  }
  card.append(controls,el('span',label(f.decision),'decision'));out.append(card);
 }
 updateGates();
}
$('findingFilter').onchange=renderReport;
$('jumpReport').onclick=()=>{$('report').scrollIntoView({block:'start'});$('report').focus({preventScroll:true})};
$('export').onclick=()=>{
 if(!report)return;
 const payload={schemaVersion:1,source:report.source,model:report.model||null,diffSha256:diffHash||null,label:selected.title,testEvidence:currentTest,summary:report.summary,findings:report.findings,withheld:report.rejected.length,decisions:history.filter(h=>h.diffHash===diffHash&&diffHash)};
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='osk-review-'+(diffHash.slice(0,12)||'report')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Отчёт подготовлен для скачивания.');
};
async function call(path,body){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const result=await r.json();if(!r.ok)throw Error(result.error||'Ошибка запроса');return result;}
$('run').onclick=async()=>{
 if(busy)return;err('');const item=selected,epoch=selectionEpoch;
 try{
  files=parseDiff(item.diff);if(live&&!$('consent').checked)throw Error('Разрешите отправку синтетического или публичного diff.');
  if(checkSecrets(item.diff))throw Error('Обнаружен возможный секрет. Удалите его перед отправкой.');
  busy=true;$('run').disabled=true;$('status').textContent=live?'Обработка AI':'Проверка отчёта';
  let result;
  if(live)result=await call('/api/review',{diff:item.diff,authorized:true});
  else{if(!item.report)throw Error('Для анализа своего diff запустите локальный сервер с OpenRouter. На этой странице доступны готовые отчёты по тестовым примерам.');result={...validateReport(item.report,files),model:null,source:'Готовый отчёт по тестовому diff'}}
  if(epoch!==selectionEpoch)return;
  if(!diffHash){try{diffHash=await sha256(item.diff)}catch{}}
  if(epoch!==selectionEpoch)return;
  report=result;restoreDecisions(report,diffHash,history);$('findingFilter').value='all';renderReport();
 }catch(e){if(epoch===selectionEpoch){err(e.message);$('status').textContent='Ошибка'}}finally{busy=false;$('run').disabled=false}
};
$('load').onclick=()=>select({id:'custom',title:'Импортированный diff',label:'Ввод пользователя',diff:$('custom').value});
$('import').onclick=async()=>{err('');if(!$('prConsent').checked)return err('Сначала разрешите чтение PR.');try{$('import').disabled=true;const r=await call('/api/import',{url:$('pr').value,authorized:true});$('custom').value=r.diff;select({id:'custom',title:'Публичный PR GitHub',label:'Импорт GitHub без изменений',diff:r.diff})}catch(e){err(e.message)}finally{$('import').disabled=false}};
$('logFile').onchange=async()=>{const f=$('logFile').files[0],epoch=selectionEpoch;if(!f)return;try{if(f.size>12000)throw Error('Лог превышает допустимый размер');const text=await f.text();if(epoch===selectionEpoch)showLog(logStatus(text))}catch(e){err(e.message)}};
$('clearHistory').onclick=()=>{history=[];try{localStorage.removeItem('osk-review-history')}catch{};if(report){for(const f of report.findings)f.decision='pending';renderReport()}historyUI();toast('История очищена.')};
for(const [i,f] of FIXTURES.entries()){
 const b=el('button',undefined,'queue');b.dataset.id=f.id;b.setAttribute('aria-pressed','false');
 const text=el('span',undefined,'queue-text');text.append(el('strong',f.title),el('small',f.label));b.append(el('span',String(i+1).padStart(2,'0'),'queue-index'),text);
 b.onclick=()=>select(f);$('queue').append(b)
}
try{const r=await fetch('./test-logs.json');logs=await r.json()}catch{}
await select(selected);notice();
if(['127.0.0.1','localhost'].includes(location.hostname)){try{const r=await fetch('/api/status');const data=await r.json();local=!!data.local;live=!!data.live;notice()}catch{}}
