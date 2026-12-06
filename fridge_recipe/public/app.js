import {CUISINES,DIFFICULTIES,ingredients,options,recipe,filterRecipes,backup,profileName,MAX_IMAGE_BYTES,MAX_BACKUP_BYTES} from './model.js';
import {inspectImage} from './image.js';
const $=id=>document.getElementById(id);
const node=(tag,className,text)=>{const item=document.createElement(tag);if(className)item.className=className;if(text!==undefined)item.textContent=text;return item;};
const PROFILE_KEY='personal-projects:fridge-profile:v1';
let profile='',profiles=[],saved=[],generated=[],working=false,controller=null,photo=null,previewURL=null,visionReady=false,textReady=false;
const notice=message=>{$('page-notice').textContent=message;};

async function api(url,{body,signal}={}){
  try{
    const response=await fetch(url,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json','X-Fridge-Client':'1'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:signal??AbortSignal.timeout(25000),cache:'no-store'});
    const value=await response.json();if(!response.ok)throw new Error(typeof value.error==='string'?value.error:'요청을 처리하지 못했습니다.');return value;
  }catch(error){if(error.name==='TimeoutError')throw new Error('연결 시간이 초과되었습니다. 기존 입력과 결과는 유지합니다.');if(error instanceof TypeError)throw new Error('앱 서버에 연결하지 못했습니다. 기존 입력과 결과는 유지합니다.');throw error;}
}
function controls(){
  for(const element of document.querySelectorAll('[data-lock]'))element.disabled=working;
  $('recognize').disabled=working||!photo||!visionReady;$('generate').disabled=working||!textReady;
  for(const element of $('ingredient-list').querySelectorAll('input,button'))element.disabled=working;
  for(const element of document.querySelectorAll('.save-recipe,.cook-recipe,.undo-cook,.delete-recipe'))element.disabled=working;
  $('export-recipes').disabled=working||!profile;$('import-recipes').disabled=working||!profile;
  $('ingredient-count').textContent=$('ingredient-list').children.length+'개';
  $('ingredients-empty').hidden=$('ingredient-list').children.length!==0;
}
function confirmation(message){return new Promise(resolve=>{
  const dialog=$('confirm-dialog');$('confirm-message').textContent=message;
  const finish=result=>{dialog.close();$('confirm-accept').removeEventListener('click',accept);$('confirm-cancel').removeEventListener('click',cancel);dialog.removeEventListener('cancel',escape);resolve(result);};
  const accept=()=>finish(true),cancel=()=>finish(false),escape=event=>{event.preventDefault();finish(false);};
  $('confirm-accept').addEventListener('click',accept);$('confirm-cancel').addEventListener('click',cancel);dialog.addEventListener('cancel',escape);dialog.showModal();$('confirm-cancel').focus();
});}
async function busyTask(fn){if(working)return;working=true;controls();try{return await fn();}catch(error){notice(error.message);}finally{working=false;controls();}}
function addIngredient(value={name:'',quantity:''}){
  if($('ingredient-list').children.length>=30){notice('재료는 최대 30개까지 입력할 수 있어요.');return;}
  const row=node('div','ingredient-row'),name=node('input'),quantity=node('input'),remove=node('button','','×');
  name.value=value.name;name.maxLength=60;name.placeholder='예: 달걀';name.setAttribute('aria-label','재료 이름');
  quantity.value=value.quantity;quantity.maxLength=60;quantity.placeholder='예: 2개';quantity.setAttribute('aria-label','재료 수량');
  remove.type='button';remove.setAttribute('aria-label','이 재료 삭제');remove.addEventListener('click',()=>{row.remove();controls();});
  row.append(name,quantity,remove);$('ingredient-list').append(row);controls();return name;
}
function inventory(){return ingredients([...$('ingredient-list').children].map(row=>({name:row.children[0].value,quantity:row.children[1].value})));}
function settings(){return options({cuisine:$('cuisine').value,difficulty:$('difficulty').value,maxMinutes:Number($('minutes').value),servings:Number($('servings').value)});}
async function preparePhoto(file){
  if(working||!file)return;
  await busyTask(async()=>{
    if(file.size>12*1024*1024)throw new Error('사진은 12MB 이하로 선택해 주세요.');
    if(!['image/jpeg','image/png'].includes(file.type))throw new Error('JPEG·PNG 사진만 지원합니다.');
    const header=inspectImage(new Uint8Array(await file.slice(0,262144).arrayBuffer()));
    if(header.mime!==file.type)throw new Error('파일의 실제 이미지 형식이 다릅니다.');
    const bitmap=await createImageBitmap(file);
    let blob;
    try{
      const ratio=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      const context=canvas.getContext('2d');context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.86));
    }finally{bitmap.close();}
    if(!blob||blob.size>MAX_IMAGE_BYTES)throw new Error('사진을 3MB 이하로 준비하지 못했어요. 더 작은 사진을 선택해 주세요.');
    const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('사진을 읽지 못했어요.'));reader.readAsDataURL(blob);});
    photo={mime:'image/jpeg',base64};if(previewURL)URL.revokeObjectURL(previewURL);previewURL=URL.createObjectURL(blob);
    $('photo-image').src=previewURL;$('photo-name').textContent=file.name;$('photo-preview').hidden=false;notice('사진을 준비했어요. 재료 찾기를 눌러 주세요.');
  });
}
async function runAi(kind){
  if(working)return;
  let payload;
  try{if(kind==='recognize'){if(!photo||!visionReady)throw new Error('사진과 비전 모델 연결을 확인해 주세요.');payload={image:photo};}else{if(!textReady)throw new Error('레시피 모델 연결을 확인해 주세요.');payload={ingredients:inventory(),options:settings()};}}
  catch(error){notice(error.message);return;}
  working=true;controller=new AbortController();controls();$('ai-progress').hidden=false;$('progress-text').textContent=kind==='recognize'?'사진에서 식재료를 찾고 있어요.':'재료와 조건에 맞는 요리를 생각하고 있어요.';notice('');
  try{
    const value=await api(kind==='recognize'?'/api/recognize':'/api/generate',{body:payload,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(315000)])});
    if(kind==='recognize'){
      if(!Array.isArray(value.ingredients))throw new Error('인식 결과를 읽지 못했어요.');
      const found=ingredients(value.ingredients,{allowEmpty:true});
      if(!found.length){$('recognition-note').textContent=typeof value.note==='string'?value.note:'식재료를 찾지 못했어요. 직접 입력할 수 있어요.';notice('사진에서 재료를 찾지 못했어요. 기존 재료는 유지했어요.');return;}
      if($('ingredient-list').children.length&&!(await confirmation('인식 결과로 현재 재료 목록을 교체할까요? 직접 입력한 내용을 먼저 확인해 주세요.')))return;
      $('ingredient-list').replaceChildren();for(const item of found)addIngredient(item);
      $('recognition-note').textContent=typeof value.note==='string'?value.note:'재료 이름과 수량을 직접 확인해 주세요.';notice(`재료 ${found.length}개를 찾았어요. 수정한 뒤 요리를 추천받아 보세요.`);
    }else{
      if(!Array.isArray(value.recipes)||!value.recipes.length)throw new Error('추천 결과가 비어 있습니다.');
      generated=value.recipes.map(recipe);renderGenerated();$('result-notice').textContent='보유 재료는 이름이 일치하는 항목이에요. 추가 재료와 수량도 확인해 주세요.';notice('레시피를 준비했어요. 마음에 드는 요리를 살펴보세요.');
    }
  }catch(error){notice(controller.signal.aborted?'요청을 취소했어요. 기존 입력과 결과는 유지했어요.':error.message);}
  finally{working=false;controller=null;$('ai-progress').hidden=true;controls();}
}
function kpis(value){return [`${value.minutes}분`,`${value.servings}인분`,value.difficulty,value.kcalPerServing===null?'열량 정보 없음':`약 ${value.kcalPerServing}kcal/인 · 추정`];}
function card(value,{index=0,record=null}={}){
  const article=node('article','recipe-card'),art=node('div','recipe-art'+(index%2?' orange-art':''));art.setAttribute('aria-hidden','true');art.append(node('span','dish-symbol',index%2?'◉':'♧'),node('span','dish-category',value.cuisine));
  const body=node('div','recipe-body'),metrics=node('div','recipe-kpis'),tags=node('div','ingredient-tags');
  for(const item of kpis(value))metrics.append(node('span','',item));
  for(const item of value.ingredients.slice(0,6))tags.append(node('span',item.available?'':'missing',item.name+(item.available?'':' · 추가')));
  const actions=node('div','recipe-actions'),detail=node('button','button secondary','레시피 보기');detail.type='button';detail.addEventListener('click',()=>openDetail(value));actions.append(detail);
  if(record){
    const cook=node('button','text-button cook-recipe','요리했어요 +1'),undo=node('button','text-button undo-cook','1회 취소'),remove=node('button','text-button delete-recipe','삭제');
    for(const item of [cook,undo,remove])item.type='button';
    cook.addEventListener('click',()=>cookSaved(record.id,1));undo.addEventListener('click',()=>cookSaved(record.id,-1));remove.addEventListener('click',()=>removeSaved(record.id));
    actions.append(node('span','cook-count',`${record.cookedCount}회 요리`),cook);if(record.cookedCount)actions.append(undo);actions.append(remove);
  }else{
    const save=node('button','button primary save-recipe','저장하기');save.type='button';save.addEventListener('click',()=>saveRecipe(value));actions.append(save);
  }
  body.append(node('h3','',value.title),node('p','recipe-description',value.description),metrics,tags,actions);article.append(art,body);return article;
}
function renderGenerated(){$('recipe-results').replaceChildren(...generated.map((value,index)=>card(value,{index})));$('result-count').textContent=generated.length+'개';$('results-empty').hidden=generated.length!==0;controls();}
function renderSaved(){
  const filtered=filterRecipes(saved,$('saved-query').value);$('saved-list').replaceChildren(...filtered.map((record,index)=>card(record.recipe,{index,record})));$('saved-empty').hidden=filtered.length!==0;
  $('saved-notice').textContent=profile?`저장 ${saved.length}개 중 ${filtered.length}개 표시`:'게스트는 저장 없이 체험할 수 있어요. 기록하려면 로컬 프로필을 선택해 주세요.';controls();
}
function renderStats(stats={saved:0,cooked:0,frequent:[]}){
  $('stat-saved').textContent=stats.saved;$('stat-cooked').textContent=stats.cooked;$('stat-ingredients').textContent=stats.frequent.length;
  $('frequent-list').replaceChildren(...(stats.frequent.length?stats.frequent.map(item=>node('span','frequent-item',`${item.name} · ${item.count}개 레시피`)):[node('p','helper','저장한 레시피가 쌓이면 자주 쓰는 재료가 나타나요.')]));
}
async function loadSaved(){
  const id=profile;if(!id){saved=[];renderSaved();renderStats();return;}
  try{const [list,stats]=await Promise.all([api('/api/saved?profile='+encodeURIComponent(id)),api('/api/stats?profile='+encodeURIComponent(id))]);if(profile!==id)return;saved=list.recipes;renderSaved();renderStats(stats);}
  catch(error){notice(error.message);}
}
function rememberProfile(){try{localStorage.setItem(PROFILE_KEY,profile);}catch{notice('프로필 선택을 브라우저에 기억하지 못했어요. 레시피는 서버에 보관됩니다.');}}
async function loadProfiles(selected){
  const value=await api('/api/profiles');profiles=value.profiles;
  $('profile-select').replaceChildren();const guest=node('option','','게스트 · 저장 없이 체험');guest.value='';$('profile-select').append(guest);
  for(const item of profiles){const option=node('option','',item.name);option.value=item.id;$('profile-select').append(option);}
  profile=profiles.some(item=>item.id===selected)?selected:'';$('profile-select').value=profile;$('profile-label').textContent=profiles.find(item=>item.id===profile)?.name??'게스트 주방';await loadSaved();
}
async function saveRecipe(value){if(!profile){notice('저장하려면 상단에서 로컬 프로필을 선택하거나 만들어 주세요.');$('profile-select').focus();return;}await busyTask(async()=>{const result=await api('/api/save',{body:{profile,recipe:value}});await loadSaved();notice(result.duplicate?'이미 저장한 레시피예요.':'로컬 프로필에 레시피를 저장했어요.');});}
async function cookSaved(id,delta){await busyTask(async()=>{await api('/api/cook',{body:{profile,id,delta}});await loadSaved();notice(delta>0?'요리한 횟수를 기록했어요.':'요리 횟수 한 번을 취소했어요.');});}
async function removeSaved(id){if(working||!(await confirmation('선택한 레시피와 요리 횟수를 삭제할까요? 되돌릴 수 없어요.')))return;await busyTask(async()=>{await api('/api/delete',{body:{profile,id}});await loadSaved();notice('저장한 레시피를 삭제했어요.');});}
function openDetail(value){
  const title=node('h2','',value.title);title.id='detail-title';const content=[title,node('p','detail-meta',`${value.cuisine} · ${kpis(value).join(' · ')}`),node('p','',value.description)];
  const section=(heading,child)=>{const result=node('section','recipe-detail-section');result.append(node('h3','',heading),child);return result;};
  const table=node('table','ingredients-table'),caption=node('caption','sr-only','필요한 재료와 수량'),thead=node('thead'),header=node('tr');
  for(const label of ['재료','수량','보유 여부']){const th=node('th','',label);th.scope='col';header.append(th);}thead.append(header);const tbody=node('tbody');
  for(const item of value.ingredients){const row=node('tr');row.append(node('td','',item.name),node('td','',item.quantity),node('td','',item.available?'보유 이름 일치':'추가로 확인'));tbody.append(row);}table.append(caption,thead,tbody);
  content.push(section('재료를 준비해요',table));const steps=node('ol');steps.append(...value.steps.map(item=>node('li','',item)));content.push(section('이렇게 만들어요',steps));
  if(value.tips.length){const tips=node('ul');tips.append(...value.tips.map(item=>node('li','',item)));content.push(section('요리 메모',tips));}
  content.push(node('p','detail-caution','AI가 만든 제안입니다. 재료의 실제 수량과 상태, 필요한 추가 재료를 확인해 주세요. 열량은 1인분 추정값입니다.'));
  $('recipe-detail').replaceChildren(...content);$('recipe-dialog').showModal();$('recipe-dialog').scrollTop=0;
}
async function checkModels(){
  $('check-models').disabled=true;
  try{const status=await api('/api/status');visionReady=status.vision?.ready===true;textReady=status.text?.ready===true;
    $('vision-status').textContent=`사진 인식 · ${status.vision?.model??''} · ${status.vision?.message??'연결 확인 필요'}`;
    $('text-status').textContent=`레시피 · ${status.text?.model??''} · ${status.text?.message??'연결 확인 필요'}`;
  }catch(error){visionReady=false;textReady=false;$('vision-status').textContent=error.message;$('text-status').textContent='앱 서버와 Ollama 연결을 확인해 주세요.';}
  finally{controls();}
}
function download(value){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'})),link=node('a');link.href=url;link.download='fridge-backup-'+Date.now()+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}

for(const [id,values] of [['cuisine',CUISINES],['difficulty',DIFFICULTIES]]){for(const value of values){const option=node('option','',value);option.value=value;$(id).append(option);}}$('difficulty').value='쉬움';
for(const tab of document.querySelectorAll('.nav-tab'))tab.addEventListener('click',()=>{for(const other of document.querySelectorAll('.nav-tab')){const active=other===tab;other.classList.toggle('active',active);other.setAttribute('aria-pressed',String(active));$('section-'+other.dataset.section).hidden=!active;}if(tab.dataset.section!=='kitchen')loadSaved();});
$('add-ingredient').addEventListener('click',()=>addIngredient()?.focus());
$('photo-file').addEventListener('change',()=>{const file=$('photo-file').files[0];$('photo-file').value='';preparePhoto(file);});
for(const name of ['dragenter','dragover'])$('upload-zone').addEventListener(name,event=>{event.preventDefault();if(!working)$('upload-zone').classList.add('dragover');});
for(const name of ['dragleave','drop'])$('upload-zone').addEventListener(name,event=>{event.preventDefault();$('upload-zone').classList.remove('dragover');if(name==='drop')preparePhoto(event.dataTransfer.files[0]);});
$('clear-photo').addEventListener('click',()=>{photo=null;if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;$('photo-image').removeAttribute('src');$('photo-preview').hidden=true;controls();});
$('recognize').addEventListener('click',()=>runAi('recognize'));$('recipe-form').addEventListener('submit',event=>{event.preventDefault();runAi('recipes');});$('cancel-ai').addEventListener('click',()=>controller?.abort());
$('check-models').addEventListener('click',checkModels);$('saved-query').addEventListener('input',renderSaved);$('close-detail').addEventListener('click',()=>$('recipe-dialog').close());
$('profile-select').addEventListener('change',async()=>{profile=$('profile-select').value;rememberProfile();$('profile-label').textContent=profiles.find(item=>item.id===profile)?.name??'게스트 주방';saved=[];renderSaved();renderStats();await loadSaved();});
$('create-profile').addEventListener('click',()=>{$('profile-name').value='';$('profile-error').textContent='';$('profile-dialog').showModal();$('profile-name').focus();});$('close-profile').addEventListener('click',()=>$('profile-dialog').close());
$('profile-form').addEventListener('submit',async event=>{event.preventDefault();if(working)return;let name;try{name=profileName($('profile-name').value);}catch(error){$('profile-error').textContent=error.message;return;}working=true;controls();$('save-profile').disabled=true;
  try{const result=await api('/api/profiles',{body:{name}});await loadProfiles(result.profile.id);rememberProfile();$('profile-dialog').close();notice('로컬 프로필을 만들었어요. 레시피를 저장할 수 있어요.');}catch(error){$('profile-error').textContent=error.message;}finally{working=false;$('save-profile').disabled=false;controls();}
});
$('export-recipes').addEventListener('click',()=>busyTask(async()=>{if(!profile)return;const value=await api('/api/backup?profile='+encodeURIComponent(profile));download(value);notice('백업에는 프로필 이름과 저장 레시피가 포함됩니다. 개인 폴더에 보관해 주세요.');}));
$('import-recipes').addEventListener('click',()=>$('backup-file').click());
$('backup-file').addEventListener('change',async()=>{const file=$('backup-file').files[0],selected=profile;$('backup-file').value='';if(!file||working||!selected)return;
  try{if(file.size>MAX_BACKUP_BYTES)throw new Error('백업은 8MB 이하만 지원합니다.');const value=backup(JSON.parse(await file.text()));if(working||profile!==selected)throw new Error('프로필이 변경되었어요. 다시 불러와 주세요.');
    if(!(await confirmation(`백업의 레시피 ${value.recipes.length}개를 현재 프로필에 합칠까요? 같은 레시피는 중복 저장하지 않고 요리 횟수는 더 큰 값을 유지합니다.`)))return;
    await busyTask(async()=>{const result=await api('/api/import',{body:{profile:selected,backup:value}});await loadSaved();notice(`${result.added}개를 새로 불러왔어요.`);});
  }catch(error){notice('불러오지 못했어요. '+error.message);}
});
let remembered='';try{remembered=localStorage.getItem(PROFILE_KEY)??'';}catch{}
loadProfiles(remembered).catch(error=>notice(error.message));renderGenerated();renderSaved();renderStats();checkModels();
