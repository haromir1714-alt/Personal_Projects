import {clockParts,weatherLabel,readSettings,writeSettings,validateSettings,searchUrl,locationKey} from './model.js';
import {createApiClient,createResourceStore,validateWeather,validateNews} from './api.js';

const $=selector=>document.querySelector(selector);
let storage;try{storage=window.localStorage;}catch{storage=null;}
const loaded=readSettings(storage);
let settings=loaded.settings,draftLocation=settings.location,weatherGeneration=0,cityGeneration=0,newsBusy=false;
const api=createApiClient();
const resources=createResourceStore({storage});

function notice(message){$('#settings-notice').textContent=message;$('#settings-notice').hidden=!message;}
function persistSettings(){if(writeSettings(storage,settings))notice('');else notice('설정을 저장하지 못했어요. 현재 설정은 이 창에서만 유지됩니다.');}
function updateClock(){const parts=clockParts();$('#clock').textContent=parts.time;$('#clock').dateTime=new Date().toISOString();$('#today-date').textContent=parts.date;$('#greeting').replaceChildren(document.createTextNode(parts.greeting),Object.assign(document.createElement('span'),{textContent:'.'}));$('#clock-date').textContent='기기 현지 시간 · '+new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'short'}).format(new Date());}
updateClock();setInterval(updateClock,1000);
$('#search-engine').value=settings.engine;
notice(loaded.issue??'');

$('#search-form').addEventListener('submit',event=>{
  event.preventDefault();
  try{$('#search-error').textContent='';window.location.assign(searchUrl($('#search-query').value,$('#search-engine').value));}
  catch(error){$('#search-error').textContent=error.message;$('#search-query').focus();}
});
$('#search-query').addEventListener('input',()=>{$('#search-error').textContent='';});
$('#search-engine').addEventListener('change',()=>{settings={...settings,engine:$('#search-engine').value};persistSettings();});

const symbols={
  moon:'<path d="M46 43A22 22 0 0 1 22 9a23 23 0 1 0 24 34Z"/>',
  sun:'<circle cx="32" cy="32" r="12"/><path d="M32 4v8m0 40v8M4 32h8m40 0h8M12 12l6 6m28 28 6 6M12 52l6-6m28-28 6-6"/>',
  'cloud-sun':'<circle cx="25" cy="23" r="11"/><path d="M25 3v5M5 23h5m1-14 4 4m24-4-4 4M19 48h29a10 10 0 0 0 1-20 14 14 0 0 0-27-1 11 11 0 0 0-3 21Z"/>',
  cloud:'<path d="M17 47h33a11 11 0 0 0 1-22 16 16 0 0 0-31-2 12 12 0 0 0-3 24Z"/>',
  rain:'<path d="M16 39h33a10 10 0 0 0 1-20 15 15 0 0 0-29-1 11 11 0 0 0-5 21Zm7 8-3 8m14-8-3 8m14-8-3 8"/>',
  snow:'<path d="M16 37h33a10 10 0 0 0 1-20 15 15 0 0 0-29-1 11 11 0 0 0-5 21ZM22 45v10m-5-5h10m14-5v10m-5-5h10"/>',
  storm:'<path d="M16 37h33a10 10 0 0 0 1-20 15 15 0 0 0-29-1 11 11 0 0 0-5 21Zm18 5-8 10h10l-7 10"/>'
};
function queryTime(timestamp){return new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(timestamp));}
function resourceStatus(target,result){
  const element=$(target);element.dataset.state=result.status;
  element.textContent=`${result.status==='stale'?'갱신 실패 · 이전 조회값':result.status==='updating'?'이전 조회값 · 갱신 중':'조회'} ${queryTime(result.fetchedAt)}`;
}
function showWeather(result){
  const value=result.data,[label,weatherSymbol]=weatherLabel(value.code),symbol=value.code===0&&!value.isDay?'moon':weatherSymbol;
  $('#weather-temperature').textContent=Math.round(value.temperature)+'°';
  $('#weather-description').textContent=label+' · 현지 '+value.time.slice(11,16)+' 기준';
  $('#weather-range').textContent=`최고 ${Math.round(value.high)}°  ·  최저 ${Math.round(value.low)}°`;
  $('#weather-feels').textContent=Math.round(value.feelsLike)+'°';$('#weather-rain').textContent=Math.round(value.rainChance)+'%';
  $('#weather-humidity').textContent=Math.round(value.humidity)+'%';$('#weather-wind').textContent=Math.round(value.wind)+' km/h';
  // The SVG paths come only from this fixed application dictionary.
  $('#weather-symbol').innerHTML=`<svg viewBox="0 0 64 64">${symbols[symbol]}</svg>`;
  resourceStatus('#weather-status',result);
}
function clearWeather(){
  $('#weather-temperature').textContent='--°';$('#weather-description').textContent='날씨를 불러오는 중이에요';$('#weather-range').textContent='최고 --° · 최저 --°';
  for(const id of ['#weather-feels','#weather-rain','#weather-humidity','#weather-wind'])$(id).textContent='--';
  $('#weather-symbol').replaceChildren();
}
async function loadWeather(force=false){
  const generation=++weatherGeneration,point=structuredClone(settings.location),key=locationKey(point);
  $('#weather-location').textContent=point.name;
  $('#weather-refresh').disabled=true;
  const cached=resources.peek(key,validateWeather);
  if(cached)showWeather({...cached,status:'updating'});else clearWeather();
  $('#weather-status').textContent=cached?`이전 조회값 · ${queryTime(cached.fetchedAt)} · 확인 중`:'날씨 연결 중';
  try{const result=await resources.get(key,()=>api.weather(point),validateWeather,{force});if(generation!==weatherGeneration)return;showWeather(result);}
  catch{if(generation!==weatherGeneration)return;$('#weather-description').textContent='날씨를 불러오지 못했어요';$('#weather-status').dataset.state='error';$('#weather-status').textContent='인터넷 연결을 확인하고 새로고침을 눌러 주세요.';}
  finally{if(generation===weatherGeneration)$('#weather-refresh').disabled=false;}
}
function storyAge(time){const minutes=Math.max(0,Math.floor((Date.now()-time*1000)/60000));return minutes<1?'방금':minutes<60?`${minutes}분 전`:minutes<1440?`${Math.floor(minutes/60)}시간 전`:`${Math.floor(minutes/1440)}일 전`;}
function anchor(text,url,className){const element=document.createElement('a');element.textContent=text;element.href=url;element.target='_blank';element.rel='noopener noreferrer';if(className)element.className=className;return element;}
function showNews(result){
  const list=$('#news-list');list.replaceChildren();
  for(const story of result.data.items){
    const li=document.createElement('li');li.className='news-item';const content=document.createElement('div');
    content.append(anchor(story.title,story.url,'news-title'));
    const meta=document.createElement('div');meta.className='news-meta';
    for(const text of [new URL(story.url).hostname.replace(/^www\./u,''),`${Math.round(story.score)}점`,storyAge(story.time)]){const span=document.createElement('span');span.textContent=text;meta.append(span);}
    meta.append(anchor(`댓글 ${Math.round(story.comments)}`,story.commentsUrl));content.append(meta);li.append(content);list.append(li);
  }
  $('#news-empty').hidden=true;resourceStatus('#news-status',result);
  if(result.data.partial)$('#news-status').textContent+=' · 일부 글만 불러옴';
}
async function loadNews(force=false){
  if(newsBusy)return;newsBusy=true;$('#news-refresh').disabled=true;
  const cached=resources.peek('news',validateNews);if(cached)showNews({...cached,status:'updating'});
  $('#news-status').textContent=cached?`이전 조회값 · ${queryTime(cached.fetchedAt)} · 확인 중`:'뉴스 연결 중';
  try{showNews(await resources.get('news',()=>api.news(),validateNews,{force}));}
  catch{$('#news-list').replaceChildren();$('#news-empty').hidden=false;$('#news-empty p').textContent='소식을 불러오지 못했어요.';$('#news-status').dataset.state='error';$('#news-status').textContent='인터넷 연결을 확인하고 새로고침을 눌러 주세요.';}
  finally{newsBusy=false;$('#news-refresh').disabled=false;}
}
$('#weather-refresh').addEventListener('click',()=>loadWeather(true));$('#news-refresh').addEventListener('click',()=>loadNews(true));

function openSettings(){draftLocation=structuredClone(settings.location);$('#city-query').value='';$('#city-results').replaceChildren();$('#city-message').textContent='';$('#settings-error').textContent='';showSelectedCity();$('#settings-dialog').showModal();$('#city-query').focus();}
function showSelectedCity(){$('#selected-city').textContent='선택한 지역: '+[draftLocation.name,draftLocation.region!==draftLocation.name?draftLocation.region:'',draftLocation.country].filter(Boolean).join(' · ');}
for(const id of ['#open-settings','#change-city'])$(id).addEventListener('click',openSettings);
for(const id of ['#close-settings','#cancel-settings'])$(id).addEventListener('click',()=>$('#settings-dialog').close());
$('#settings-dialog').addEventListener('close',()=>{cityGeneration++;$('#city-search-button').disabled=false;});
$('#city-form').addEventListener('submit',async event=>{
  event.preventDefault();const generation=++cityGeneration;
  $('#city-search-button').disabled=true;$('#city-results').replaceChildren();$('#city-message').textContent='도시를 찾고 있어요';
  try{
    const locations=await api.cities($('#city-query').value);
    if(generation!==cityGeneration)return;
    $('#city-message').textContent=locations.length?'사용할 도시를 선택해 주세요.':'검색 결과가 없어요. 영문 도시 이름으로도 검색해 보세요.';
    for(const point of locations){const li=document.createElement('li'),button=document.createElement('button');button.type='button';button.append(document.createTextNode(point.name));const detail=document.createElement('small');detail.textContent=[point.region!==point.name?point.region:'',point.country].filter(Boolean).join(' · ');button.append(detail);button.addEventListener('click',()=>{draftLocation=point;showSelectedCity();$('#city-results').replaceChildren();$('#city-message').textContent='저장하면 이 지역의 날씨를 표시해요.';$('#save-settings').focus();});li.append(button);$('#city-results').append(li);}
  }catch(error){if(generation===cityGeneration)$('#city-message').textContent=$('#city-query').value.trim().length<2?'도시 이름을 두 글자 이상 입력해 주세요.':'도시를 찾지 못했어요. 인터넷 연결과 입력을 확인해 주세요.';}
  finally{if(generation===cityGeneration)$('#city-search-button').disabled=false;}
});
$('#save-settings').addEventListener('click',()=>{
  try{
    const previous=locationKey(settings.location);
    settings=validateSettings({...settings,location:draftLocation});
    persistSettings();$('#settings-dialog').close();
    if(previous!==locationKey(settings.location))loadWeather();
  }catch(error){$('#settings-error').textContent=error.message;$('#city-query').focus();}
});

loadWeather();loadNews();
setInterval(()=>{if(!document.hidden){loadWeather();loadNews();}},5*60*1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){updateClock();loadWeather();loadNews();}});
