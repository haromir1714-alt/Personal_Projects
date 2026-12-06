const $=id=>document.getElementById(id);
const node=(tag,className,text)=>{const item=document.createElement(tag);if(className)item.className=className;if(text!==undefined)item.textContent=text;return item;};
const MODE_NAMES={normal:'일반 요약',brief:'간단 요약'};
const SESSION_KEY='personal-projects:pdf-summary-session:v1';
let documentData=null,result=null,filename='',working=false,modelReady=false,activeJob=null,pollTimer=null,polling=false;
const notice=value=>{$('page-notice').textContent=value;};

async function api(path,{json,pdf,timeout=20000}={}){
  try{
    const response=await fetch(path,{method:json===undefined&&pdf===undefined?'GET':'POST',headers:json===undefined&&pdf===undefined?{}:{'Content-Type':pdf?'application/pdf':'application/json','X-Pdf-Client':'1'},...(pdf?{body:pdf}:json===undefined?{}:{body:JSON.stringify(json)}),signal:AbortSignal.timeout(timeout),cache:'no-store'});
    const value=await response.json();if(!response.ok)throw new Error(typeof value.error==='string'?value.error:'요청을 처리하지 못했습니다.');return value;
  }catch(error){if(error.name==='TimeoutError')throw new Error('서버 응답 시간이 초과되었습니다. 기존 화면은 유지했어요.');if(error instanceof TypeError)throw new Error('앱 서버에 연결하지 못했습니다. 서버를 실행하고 다시 시도해 주세요.');throw error;}
}
function controls(){
  for(const element of document.querySelectorAll('[data-lock]'))element.disabled=working;
  $('start-summary').disabled=working||!documentData||!modelReady;
  $('all-pages').disabled=working||!documentData;$('clear-document').disabled=working||!documentData;
  $('start-page').disabled=working||!documentData;$('end-page').disabled=working||!documentData;
  $('source-page').disabled=!documentData;$('progress-panel').hidden=!activeJob;
}
function confirmAction(message){return new Promise(resolve=>{
  const dialog=$('confirm-dialog');$('confirm-message').textContent=message;
  const finish=value=>{dialog.close();$('confirm-accept').removeEventListener('click',accept);$('confirm-cancel').removeEventListener('click',cancel);dialog.removeEventListener('cancel',escape);resolve(value);};
  const accept=()=>finish(true),cancel=()=>finish(false),escape=event=>{event.preventDefault();finish(false);};
  $('confirm-accept').addEventListener('click',accept);$('confirm-cancel').addEventListener('click',cancel);dialog.addEventListener('cancel',escape);dialog.showModal();$('confirm-cancel').focus();
});}
function range(){
  if(!documentData)throw new Error('먼저 PDF를 선택해 주세요.');
  const start=Number($('start-page').value),end=Number($('end-page').value);
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||start>end||end>documentData.totalPages)throw new Error('문서 안의 올바른 시작·끝 페이지를 입력해 주세요.');
  return {start,end,mode:document.querySelector('input[name=mode]:checked').value};
}
function rangeInfo(){
  try{const {start,end}=range(),pages=documentData.pages.slice(start-1,end),characters=pages.reduce((total,page)=>total+page.text.length,0);$('range-info').textContent=`${start}~${end}쪽 · ${characters.toLocaleString('ko-KR')}자. 긴 범위는 여러 구간으로 나누어 처리해요.`;}
  catch(error){$('range-info').textContent=error.message;}
}
function sourcePage(number){
  const page=documentData?.pages.find(value=>value.number===Number(number));
  if(!page)return;
  $('source-page').value=String(page.number);$('source-text').textContent=page.text||'이 페이지에서 텍스트를 읽지 못했어요. 빈 페이지이거나 스캔·이미지일 수 있어요.';
  $('source-status').textContent=`PDF 파일의 ${page.number}쪽 · 추출 ${page.text.length.toLocaleString('ko-KR')}자 · 원래 인쇄된 페이지 번호와 다를 수 있어요.`;
}
function resetResult(){result=null;$('summary-result').hidden=true;$('result-mode').hidden=true;$('result-empty').hidden=false;$('summary-highlights').replaceChildren();$('copy-text').hidden=true;$('copy-status').textContent='';}
function remember(){try{if(documentData)sessionStorage.setItem(SESSION_KEY,JSON.stringify({id:documentData.id,name:filename}));else sessionStorage.removeItem(SESSION_KEY);}catch{}}
function displayDocument(value,name){
  documentData=value;filename=name;resetResult();
  $('document-info').hidden=false;$('document-name').textContent=filename;$('document-stats').textContent=`${value.totalPages}쪽 · ${value.characters.toLocaleString('ko-KR')}자 추출`;
  $('document-warning').textContent=value.emptyPages.length?`텍스트가 없는 페이지: ${value.emptyPages.join(', ')}쪽. 이 페이지의 그림·스캔 내용은 요약에 포함되지 않아요.`:'';
  $('start-page').value='1';$('end-page').value=value.totalPages;$('start-page').max=value.totalPages;$('end-page').max=value.totalPages;
  $('source-page').replaceChildren(...value.pages.map(page=>{const option=node('option','',`${page.number}쪽${page.text?'':' · 텍스트 없음'}`);option.value=page.number;return option;}));sourcePage(1);rangeInfo();remember();
}
async function upload(file){
  if(!file||working)return;
  if(!file.name.toLocaleLowerCase().endsWith('.pdf')){notice('PDF 파일을 선택해 주세요.');return;}
  if(!file.size||file.size>10*1024*1024){notice('PDF는 0보다 크고 10MB 이하인 파일만 지원해요.');return;}
  if(documentData&&!(await confirmAction('새 문서를 읽으면 현재 문서와 요약 화면을 교체합니다. 필요한 요약을 복사하거나 내려받았나요?')))return;
  working=true;controls();notice('페이지별 텍스트를 읽고 있어요.');
  try{
    const value=await api('/api/extract',{pdf:file,timeout:40000});
    if(!Array.isArray(value.pages)||typeof value.id!=='string')throw new Error('추출 결과 형식을 읽지 못했어요.');
    const previous=documentData;displayDocument(value,file.name);notice('문서를 준비했어요. 원문을 확인하고 요약 범위를 선택해 주세요.');
    if(previous)api('/api/clear',{json:{documentId:previous.id}}).catch(()=>{});
  }catch(error){notice(error.message+' 기존 문서와 결과는 유지했어요.');}
  finally{working=false;controls();}
}
function references(refs){
  const box=node('div','source-buttons'),evidence=new Map(result.evidence.map(item=>[item.id,item]));
  for(const ref of refs){const source=evidence.get(ref);if(!source)continue;const button=node('button','source-button',`${source.page}쪽 · ${source.id}`);button.type='button';button.addEventListener('click',()=>{sourcePage(source.page);$('source-panel').scrollIntoView({block:'start'});$('source-text').focus({preventScroll:true});});box.append(button);}return box;
}
function renderResult(value){
  result=value;$('summary-result').hidden=false;$('result-empty').hidden=true;$('result-mode').hidden=false;$('result-mode').textContent=MODE_NAMES[value.mode];
  $('result-meta').textContent=`${filename} · ${value.startPage}~${value.endPage}쪽 · ${value.chunks}개 구간 · ${value.model}`;
  $('summary-overview').textContent=value.overview.text;$('overview-sources').replaceChildren(references(value.overview.sources));
  const evidence=new Map(value.evidence.map(item=>[item.id,item]));
  $('summary-highlights').replaceChildren(...value.highlights.map(item=>{
    const li=node('li'),details=node('details','evidence-details');details.append(node('summary','','인용한 원문 보기'));
    for(const ref of item.sources){const quote=evidence.get(ref);if(quote)details.append(node('blockquote','evidence-quote',`${quote.page}쪽 · ${quote.quote}`));}
    li.append(node('p','highlight-text',item.text),references(item.sources),details);return li;
  }));$('copy-status').textContent='';$('copy-text').hidden=true;
}
function updateProgress(job){$('progress-stage').textContent=job.stage;$('summary-progress').max=job.total||1;$('summary-progress').value=job.completed||0;$('progress-count').textContent=`${job.completed??0} / ${job.total??1}단계`;}
function finishJob(job){
  clearTimeout(pollTimer);activeJob=null;working=false;$('cancel-summary').disabled=false;$('poll-error').textContent='';$('resume-poll').hidden=true;controls();
  if(job.status==='completed'){renderResult(job.result);notice('요약을 완성했어요. 인용문과 페이지 원문을 함께 확인해 주세요.');}
  else notice(job.status==='cancelled'?'요약을 취소했어요. 원문과 이전 결과는 유지했어요.':(job.error||'요약을 완료하지 못했어요.')+' 이전 결과는 유지했어요.');
}
async function poll(){
  if(!activeJob||polling)return;polling=true;
  try{
    const job=await api('/api/jobs/'+encodeURIComponent(activeJob));updateProgress(job);$('poll-error').textContent='';$('resume-poll').hidden=true;
    if(['completed','failed','cancelled'].includes(job.status))finishJob(job);else pollTimer=setTimeout(poll,1000);
  }catch(error){$('poll-error').textContent=error.message+' 서버 작업이 계속될 수 있어요. 진행 상태를 다시 확인해 주세요.';$('resume-poll').hidden=false;}
  finally{polling=false;}
}
async function startSummary(){
  if(working||!modelReady)return;
  let selected;try{selected=range();}catch(error){notice(error.message);return;}
  working=true;controls();notice('요약 작업을 시작하고 있어요.');
  try{
    const job=await api('/api/summarize',{json:{documentId:documentData.id,startPage:selected.start,endPage:selected.end,mode:selected.mode}});
    activeJob=job.id;updateProgress(job);controls();notice('이전 결과는 새 요약이 완료될 때까지 유지해요.');poll();
  }catch(error){
    try{const {job}=await api('/api/current');if(job?.documentId===documentData?.id&&job.status==='running'){activeJob=job.id;updateProgress(job);controls();notice('서버에서 진행 중인 작업에 다시 연결했어요.');poll();return;}}catch{}
    working=false;controls();notice(error.message);
  }
}
function markdown(){
  if(!result)return '';
  const lines=[`# ${filename} — ${MODE_NAMES[result.mode]}`,'',`범위: PDF ${result.startPage}~${result.endPage}쪽`, `모델: ${result.model}`,'','## 개요','',result.overview.text,'','## 핵심 내용',''];
  const ids=new Set(result.overview.sources);for(const item of result.highlights){lines.push(`- ${item.text} (${item.sources.join(', ')})`);for(const id of item.sources)ids.add(id);}
  lines.push('','## 인용 원문','');for(const item of result.evidence)if(ids.has(item.id))lines.push(`### ${item.id} · ${item.page}쪽`,'',...item.quote.split('\n').map(line=>'> '+line),'');
  lines.push('인용문이 추출 원문에 존재하는지 확인한 결과입니다. 요약의 해석과 누락 여부는 원문과 대조해야 합니다.');return lines.join('\n');
}
async function checkModel(){
  $('check-model').disabled=true;
  try{const status=await api('/api/status');modelReady=status.ready===true;$('model-status').textContent=typeof status.message==='string'?status.message:'모델 연결을 확인해 주세요.';$('model-name').textContent=typeof status.model==='string'?status.model:'';}
  catch(error){modelReady=false;$('model-status').textContent=error.message;}
  finally{controls();}
}
$('pdf-file').addEventListener('change',()=>{const file=$('pdf-file').files[0];$('pdf-file').value='';upload(file);});
for(const name of ['dragenter','dragover'])$('upload-zone').addEventListener(name,event=>{event.preventDefault();if(!working)$('upload-zone').classList.add('dragover');});
for(const name of ['dragleave','drop'])$('upload-zone').addEventListener(name,event=>{event.preventDefault();$('upload-zone').classList.remove('dragover');if(name==='drop')upload(event.dataTransfer.files[0]);});
$('start-summary').addEventListener('click',startSummary);$('source-page').addEventListener('change',()=>sourcePage($('source-page').value));
for(const id of ['start-page','end-page'])$(id).addEventListener('input',rangeInfo);
$('all-pages').addEventListener('click',()=>{if(documentData){$('start-page').value=1;$('end-page').value=documentData.totalPages;rangeInfo();}});
$('check-model').addEventListener('click',checkModel);$('resume-poll').addEventListener('click',poll);
$('cancel-summary').addEventListener('click',async()=>{if(!activeJob)return;$('cancel-summary').disabled=true;try{const job=await api('/api/cancel',{json:{jobId:activeJob}});updateProgress(job);}catch(error){$('poll-error').textContent=error.message;$('cancel-summary').disabled=false;}});
$('clear-document').addEventListener('click',async()=>{
  if(!documentData||working||!(await confirmAction('현재 문서와 요약을 화면·서버 메모리에서 지웁니다. 필요한 요약을 복사하거나 내려받았나요?')))return;
  working=true;controls();try{await api('/api/clear',{json:{documentId:documentData.id}});documentData=null;filename='';remember();resetResult();$('document-info').hidden=true;$('source-page').replaceChildren();$('source-text').textContent='아직 선택한 문서가 없습니다.';$('source-status').textContent='문서를 올리면 페이지별 텍스트를 확인할 수 있어요.';rangeInfo();notice('문서와 결과를 지웠어요.');}catch(error){notice(error.message);}finally{working=false;controls();}
});
$('copy-summary').addEventListener('click',async()=>{const value=markdown();try{await navigator.clipboard.writeText(value);$('copy-status').textContent='요약을 복사했어요.';}catch{$('copy-text').value=value;$('copy-text').hidden=false;$('copy-text').focus();$('copy-text').select();$('copy-status').textContent='자동 복사를 사용할 수 없어 텍스트를 선택했어요. Ctrl+C로 복사해 주세요.';}});
$('download-summary').addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([markdown()],{type:'text/markdown;charset=utf-8'})),link=node('a');link.href=url;link.download=(filename.replace(/\.pdf$/iu,'').replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,60)||'document')+'-summary.md';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);});
window.addEventListener('beforeunload',event=>{if(working){event.preventDefault();event.returnValue='';}});
async function restoreSession(){
  let remembered;try{remembered=JSON.parse(sessionStorage.getItem(SESSION_KEY));}catch{return;}
  if(!remembered||typeof remembered.id!=='string'||typeof remembered.name!=='string')return;
  working=true;controls();
  try{
    const value=await api('/api/documents/'+encodeURIComponent(remembered.id));displayDocument(value,remembered.name);
    const {job}=await api('/api/current');
    if(job?.documentId===documentData.id){
      $('start-page').value=job.startPage;$('end-page').value=job.endPage;document.querySelector(`input[name=mode][value="${job.mode==='brief'?'brief':'normal'}"]`).checked=true;rangeInfo();
      if(job.status==='running'){activeJob=job.id;updateProgress(job);controls();notice('서버의 진행 중인 요약에 다시 연결했어요.');poll();return;}
      if(job.status==='completed')renderResult(job.result);
    }
    notice('서버에 남아 있는 문서를 복원했어요.');
  }catch(error){notice(error.message);try{sessionStorage.removeItem(SESSION_KEY);}catch{}}
  working=false;controls();
}
controls();checkModel();restoreSession();
