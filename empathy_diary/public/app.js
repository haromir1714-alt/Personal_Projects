import {EMOTIONS,MAX_BACKUP_BYTES,loadJournal,saveJournal,decodeJournal,encodeJournal,writeEntry,attachAnalysis,filterEntries,diaryText,validateAnalysis} from './model.js';

const $=id=>document.getElementById(id);
const element=(tag,className,text)=>{const item=document.createElement(tag);if(className)item.className=className;if(text!==undefined)item.textContent=text;return item;};
const storage={getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)};
let {entries,raw:storedRaw,error:storageError}=loadJournal(storage);
let locked=Boolean(storageError),selectedId=null,busy=false,modelReady=false,pendingResult=null,analysisController=null;
const dateTime=value=>new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
const current=()=>entries.find(entry=>entry.id===selectedId);
const dirty=()=>$('diary-text').value.trim()!==(current()?.text??'');

function confirmAction(message){
  return new Promise(resolve=>{
    const dialog=$('confirm-dialog');$('confirm-message').textContent=message;
    const finish=value=>{dialog.close();cleanup();resolve(value);};
    const accept=()=>finish(true),cancel=()=>finish(false),escape=event=>{event.preventDefault();finish(false);};
    const cleanup=()=>{$('confirm-accept').removeEventListener('click',accept);$('confirm-cancel').removeEventListener('click',cancel);dialog.removeEventListener('cancel',escape);};
    $('confirm-accept').addEventListener('click',accept);$('confirm-cancel').addEventListener('click',cancel);dialog.addEventListener('cancel',escape);
    dialog.showModal();$('confirm-cancel').focus();
  });
}
function setControls(){
  $('diary-text').readOnly=busy||Boolean(pendingResult);
  $('save-only').disabled=busy||locked||Boolean(pendingResult);$('save-analyze').disabled=busy||locked||!modelReady||Boolean(pendingResult);
  $('new-entry').disabled=busy;$('new-entry').hidden=!selectedId;
  $('retry-analysis').disabled=busy||locked||!modelReady||Boolean(pendingResult);
  $('save-result').disabled=busy||locked;
  $('import-journal').disabled=busy||locked;$('backup-journal').disabled=locked;
  $('reset-storage').disabled=busy;$('retry-storage').disabled=busy;
  for(const button of $('history-list').querySelectorAll('button'))button.disabled=busy;
  $('text-count').textContent=`${$('diary-text').value.length.toLocaleString('ko-KR')} / 4,000`;
  $('editor-mode').textContent=selectedId?'기록을 수정하고 있어요. 본문을 바꾸면 기존 분석은 초기화돼요.':'새로운 기록을 작성하고 있어요.';
}
function showStorageError(message){
  $('storage-notice').hidden=!message;$('storage-error').textContent=message??'';
  $('download-raw').hidden=!locked||typeof storedRaw!=='string';
  $('reset-storage').hidden=!locked||storedRaw===undefined;
}
function persist(next){
  try{const nextRaw=saveJournal(storage,next,storedRaw);entries=next;storedRaw=nextRaw;storageError=null;showStorageError(null);return true;}
  catch(error){storageError=error.message;showStorageError('저장하지 못했습니다. '+error.message);return false;}
}
function showAnalysis(result,model,analyzedAt){
  const value=validateAnalysis(result);
  $('analysis-result').hidden=false;$('response-empty').hidden=true;$('analysis-error').hidden=true;
  $('emotion-badge').textContent=EMOTIONS[value.emotion];$('analysis-summary').textContent=value.summary;
  $('analysis-message').textContent=value.message;$('analysis-suggestion').textContent=value.suggestion;
  $('analysis-meta').textContent=`${dateTime(analyzedAt)} · ${model}`;
}
function renderResponse(){
  $('analysis-loading').hidden=!busy;$('analysis-result').hidden=true;$('analysis-error').hidden=true;
  $('response-empty').hidden=busy;$('pending-result').hidden=!pendingResult;
  const entry=current();
  if(pendingResult?.id===selectedId){showAnalysis(pendingResult.analysis,pendingResult.model,pendingResult.now);return;}
  $('response-empty').querySelector('p').textContent=dirty()?'입력 중인 내용이에요. 저장하고 마음을 살펴볼 수 있어요.':'오늘의 이야기를 남기면 마음을 함께 살펴볼게요.';
  if(dirty()&&!busy)return;
  if(entry?.analysis&&!busy){showAnalysis(entry.analysis,entry.model,entry.analyzedAt);return;}
  if(entry&&!busy){$('response-empty').hidden=true;$('analysis-error').hidden=false;$('analysis-error-text').textContent='이 일기는 아직 분석하지 않았어요. 로컬 AI가 연결되면 마음을 살펴볼 수 있어요.';}
}
function renderHistory(){
  const filtered=filterEntries(entries,{query:$('history-query').value,emotion:$('emotion-filter').value,sort:$('history-sort').value});
  $('history-count').textContent=`전체 ${entries.length}개의 기록 · ${filtered.length}개 표시`;
  $('history-empty').hidden=filtered.length!==0;
  $('history-empty').querySelector('h3').textContent=entries.length?'조건에 맞는 기록이 없어요.':'아직 펼치지 않은 페이지예요.';
  $('history-empty').querySelector('p').textContent=entries.length?'검색어나 감정 필터를 바꿔 보세요.':'첫 기록부터 나의 속도로 시작해 보세요.';
  $('history-list').replaceChildren(...filtered.map(entry=>{
    const card=element('article','history-entry'+(entry.id===selectedId?' selected':''));card.dataset.entryId=entry.id;
    const top=element('div','entry-top'),time=element('time','',dateTime(entry.createdAt));time.dateTime=entry.createdAt;
    top.append(time,element('span','entry-emotion',entry.analysis?EMOTIONS[entry.analysis.emotion]:'미분석'));
    const actions=element('div','entry-actions');
    const open=element('button','open-entry','기록 보기·수정');open.type='button';open.addEventListener('click',()=>selectEntry(entry.id));
    const analyze=element('button','analyze-entry',entry.analysis?'다시 분석':'마음 살펴보기');analyze.type='button';analyze.addEventListener('click',async()=>{if(await selectEntry(entry.id))await saveAndAnalyze();});
    const remove=element('button','delete-entry','삭제');remove.type='button';remove.addEventListener('click',()=>deleteEntry(entry.id));
    actions.append(open,analyze,remove);card.append(top,element('p','entry-text',entry.text),actions);return card;
  }));
  setControls();
}
async function mayLeaveDraft(){
  if(!dirty()&&!pendingResult)return true;
  return confirmAction(pendingResult?'저장하지 못한 분석 결과가 있어요. 결과를 복사하거나 저장한 뒤 이동해 주세요. 현재 결과를 닫고 이동할까요?':'저장하지 않은 입력이 있어요. 현재 입력을 버리고 이동할까요?');
}
async function selectEntry(id){
  if(busy)return false;
  if(!(await mayLeaveDraft()))return false;
  const entry=entries.find(item=>item.id===id);if(!entry)return false;
  selectedId=id;$('diary-text').value=entry.text;pendingResult=null;$('editor-status').textContent='저장된 기록을 열었어요.';
  renderHistory();renderResponse();$('write-heading').scrollIntoView({block:'start'});return true;
}
function clearEditor(){selectedId=null;pendingResult=null;$('diary-text').value='';$('editor-status').textContent='';renderResponse();renderHistory();}
function saveEditor(){
  if(locked)return null;
  try{
    const text=diaryText($('diary-text').value),id=selectedId??crypto.randomUUID();
    const next=writeEntry(entries,text,{id,now:new Date().toISOString()});
    if(!persist(next)){$('editor-status').textContent='저장하지 못했어요. 입력한 내용은 그대로 남겨 두었어요.';return null;}
    selectedId=id;pendingResult=null;$('diary-text').value=text;$('editor-status').textContent='일기를 이 브라우저에 저장했어요.';renderHistory();renderResponse();return current();
  }catch(error){$('editor-status').textContent=error.message;$('diary-text').focus();return null;}
}
async function saveAndAnalyze(){
  if(busy||locked)return;
  if(!modelReady){$('editor-status').textContent='로컬 AI 연결을 먼저 확인해 주세요. 일기만 저장할 수도 있어요.';return;}
  const entry=saveEditor();if(!entry)return;
  busy=true;analysisController=new AbortController();renderResponse();setControls();
  try{
    const response=await fetch('/api/analyze',{method:'POST',headers:{'Content-Type':'application/json','X-Diary-Client':'1'},body:JSON.stringify({text:entry.text}),signal:analysisController.signal});
    const result=await response.json();if(!response.ok)throw new Error(typeof result.error==='string'?result.error:'분석을 완료하지 못했어요.');
    const analysis=validateAnalysis(result.analysis),now=new Date().toISOString();
    if(typeof result.model!=='string'||!result.model.length||result.model.length>160)throw new Error('분석 모델 정보가 올바르지 않습니다.');
    pendingResult={id:entry.id,sourceText:entry.text,analysis,model:result.model,now};
    const next=attachAnalysis(entries,entry.id,entry.text,analysis,result.model,now);
    if(persist(next)){pendingResult=null;$('editor-status').textContent='일기와 마음 분석을 저장했어요.';}
    else $('editor-status').textContent='일기는 저장했지만 분석 결과를 저장하지 못했어요. 결과 저장을 다시 시도할 수 있어요.';
    busy=false;renderResponse();renderHistory();
  }catch(error){
    busy=false;renderResponse();$('analysis-error').hidden=false;$('response-empty').hidden=true;
    $('analysis-error-text').textContent=analysisController.signal.aborted?'분석을 취소했어요. 작성한 일기는 저장되어 있어요.':error.message;
    $('editor-status').textContent='작성한 일기는 보관되어 있어요. 나중에 다시 분석할 수 있어요.';
  }finally{busy=false;analysisController=null;$('analysis-loading').hidden=true;setControls();}
}
async function deleteEntry(id){
  if(busy||locked)return;
  const message=id===selectedId&&(dirty()||pendingResult)?'선택한 일기와 분석 결과, 저장하지 않은 입력을 모두 삭제할까요?':'이 일기와 분석 결과를 삭제할까요? 삭제 후에는 되돌릴 수 없어요.';
  if(!(await confirmAction(message)))return;
  if(persist(entries.filter(entry=>entry.id!==id))){if(id===selectedId)clearEditor();else renderHistory();$('history-notice').textContent='기록을 삭제했어요.';}
}
function download(text,name){
  const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));
  const link=element('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function checkModel(){
  $('check-model').disabled=true;$('model-status').textContent='로컬 AI 연결 확인 중';
  try{
    const response=await fetch('/api/status',{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error('서버 연결을 확인해 주세요.');
    const status=await response.json();modelReady=status.ready===true;
    $('model-status').textContent=modelReady?'로컬 AI 준비 완료':'로컬 AI 연결 필요';
    $('model-name').textContent=typeof status.model==='string'?status.model:'';
    $('model-help').textContent=typeof status.message==='string'?status.message:'Ollama 실행 상태를 확인해 주세요.';
  }catch{modelReady=false;$('model-status').textContent='연결을 확인하지 못했어요';$('model-help').textContent='앱 서버와 Ollama를 실행한 뒤 다시 확인해 주세요. 일기만 저장할 수도 있어요.';}
  finally{$('check-model').disabled=false;$('model-dot').classList.toggle('ready',modelReady);setControls();}
}

for(const [value,label] of Object.entries(EMOTIONS)){const option=element('option','',label);option.value=value;$('emotion-filter').append(option);}
$('today-label').textContent=new Intl.DateTimeFormat('ko-KR',{dateStyle:'full'}).format(new Date());
$('diary-form').addEventListener('submit',event=>{event.preventDefault();if(!busy)saveEditor();});
$('diary-text').addEventListener('input',()=>{setControls();renderResponse();$('editor-status').textContent='저장 전 입력이에요.';});
$('save-analyze').addEventListener('click',saveAndAnalyze);
$('retry-analysis').addEventListener('click',saveAndAnalyze);
$('cancel-analysis').addEventListener('click',()=>analysisController?.abort());
$('new-entry').addEventListener('click',async()=>{if(await mayLeaveDraft()){clearEditor();$('diary-text').focus();}});
$('save-result').addEventListener('click',()=>{
  if(!pendingResult||locked)return;
  try{const p=pendingResult;if(persist(attachAnalysis(entries,p.id,p.sourceText,p.analysis,p.model,p.now))){pendingResult=null;$('editor-status').textContent='분석 결과를 저장했어요.';renderResponse();renderHistory();}}
  catch(error){$('editor-status').textContent=error.message;}
});
for(const id of ['history-query','emotion-filter','history-sort'])$(id).addEventListener('input',renderHistory);
$('check-model').addEventListener('click',checkModel);
$('retry-storage').addEventListener('click',()=>{
  const result=loadJournal(storage);
  if(result.error){locked=true;storedRaw=result.raw;showStorageError(result.error);setControls();return;}
  if(pendingResult){$('editor-status').textContent='분석 결과 저장 재시도 버튼을 사용해 주세요. 다른 탭의 변경이 있다면 먼저 결과를 복사해 주세요.';return;}
  entries=result.entries;storedRaw=result.raw;locked=false;storageError=null;showStorageError(null);
  if(selectedId&&!current())selectedId=null;
  renderHistory();$('editor-status').textContent='저장된 기록을 다시 읽었어요. 현재 입력은 유지했어요.';
});
$('download-raw').addEventListener('click',()=>{if(typeof storedRaw==='string')download(storedRaw,'diary-backup-original-'+Date.now()+'.json');});
$('reset-storage').addEventListener('click',async()=>{
  if(!(await confirmAction('저장 형식을 읽지 못한 원본 자료가 삭제됩니다. 먼저 원본 자료 백업을 권장합니다. 저장 공간을 초기화할까요?')))return;
  if(persist([])){locked=false;renderHistory();renderResponse();setControls();}
});
$('backup-journal').addEventListener('click',()=>{try{download(encodeJournal(entries),'diary-backup-'+Date.now()+'.json');$('history-notice').textContent='백업 파일에는 일기와 분석 결과가 포함됩니다. 개인 폴더에 보관해 주세요.';}catch(error){$('history-notice').textContent=error.message;}});
$('import-journal').addEventListener('click',()=>$('backup-file').click());
$('backup-file').addEventListener('change',async()=>{
  const file=$('backup-file').files[0];$('backup-file').value='';if(!file||busy||locked)return;
  try{
    if(file.size>MAX_BACKUP_BYTES)throw new Error('백업 파일은 8MB 이하만 지원합니다.');
    const incoming=decodeJournal(await file.text());
    if(busy||locked)throw new Error('분석이 끝나고 저장 공간을 확인한 뒤 다시 불러와 주세요.');
    if(!(await confirmAction(`현재 기록 ${entries.length}개를 백업의 ${incoming.length}개로 교체할까요? 기존 자료와 작성 중인 내용은 사라집니다. 필요한 자료를 먼저 백업해 주세요.`)))return;
    if(persist(incoming)){clearEditor();$('history-notice').textContent='백업 기록을 불러왔어요.';}
  }catch(error){$('history-notice').textContent='불러오지 못했어요. '+error.message;}
});
window.addEventListener('beforeunload',event=>{if(dirty()||pendingResult){event.preventDefault();event.returnValue='';}});
window.addEventListener('storage',event=>{if(event.key==='personal-projects:empathy-diary:v1'){$('history-notice').textContent='다른 탭에서 기록이 변경됐어요. 현재 입력을 복사하고 새로고침해 주세요.';}});
showStorageError(storageError);renderHistory();renderResponse();checkModel();
