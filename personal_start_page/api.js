import { CACHE_KEY,FRESH_MS,MAX_CACHE_AGE_MS,cleanText,safeLink,validateLocation,locationKey } from './model.js';
import {knownCityMatches} from './locations.js';

const WEATHER='https://api.open-meteo.com/v1/forecast';
const GEOCODING='https://geocoding-api.open-meteo.com/v1/search';
const NEWS='https://hacker-news.firebaseio.com/v0/';
const number=(value,min,max) => { if (typeof value!=='number' || !Number.isFinite(value) || value<min || value>max) throw new Error('데이터 값이 올바르지 않습니다.'); return value; };
export function parseWeather(value) {
  const current=value?.current, daily=value?.daily;
  const time=cleanText(current?.time,40);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/u.test(time)) throw new Error('관측 시각이 올바르지 않습니다.');
  const result={temperature:number(current.temperature_2m,-100,70),feelsLike:number(current.apparent_temperature,-120,90),
    humidity:number(current.relative_humidity_2m,0,100),wind:number(current.wind_speed_10m,0,500),code:number(current.weather_code,0,99),
    high:number(daily?.temperature_2m_max?.[0],-100,70),low:number(daily?.temperature_2m_min?.[0],-100,70),
    rainChance:number(daily?.precipitation_probability_max?.[0],0,100),isDay:number(current.is_day,0,1)===1,time};
  if(![0,1].includes(current.is_day))throw new Error('낮·밤 구분 값이 올바르지 않습니다.');
  if (result.low>result.high || !Number.isInteger(result.code)) throw new Error('예보 범위가 올바르지 않습니다.');
  return result;
}
export function parseLocations(value) {
  if (!value || typeof value!=='object' || (value.results!==undefined && !Array.isArray(value.results))) throw new Error('도시 검색 응답을 읽지 못했습니다.');
  if (value.error) throw new Error('도시 검색 요청에 실패했습니다.');
  return (value.results??[]).slice(0,8).flatMap(item=>{
    try {return [{...validateLocation({name:item.name,country:item.country??item.country_code,latitude:item.latitude,longitude:item.longitude,timezone:item.timezone}),region:typeof item.admin1==='string' ? item.admin1.slice(0,100) : ''}];}
    catch {return [];}
  });
}
export function parseStory(value) {
  if (!value || value.type!=='story' || value.dead || value.deleted || !Number.isSafeInteger(value.id) || value.id<1) return null;
  try {
    const commentsUrl=`https://news.ycombinator.com/item?id=${value.id}`;
    return {id:value.id,title:cleanText(value.title,300),url:value.url ? safeLink(value.url) : commentsUrl,commentsUrl,
      score:number(value.score??0,0,1e9),comments:number(value.descendants??0,0,1e9),time:number(value.time,0,1e11)};
  } catch {return null;}
}
export function validateNews(data) {
  if (!data || !Array.isArray(data.items) || data.items.length>8 || typeof data.partial!=='boolean') throw new Error('뉴스 데이터 형식이 올바르지 않습니다.');
  const seen=new Set();
  const items=data.items.map(item=>{
    const story=parseStory({...item,type:'story',descendants:item.comments});
    if (!story || seen.has(story.id)) throw new Error('뉴스 항목이 올바르지 않습니다.');
    seen.add(story.id);return story;
  });
  if (!items.length) throw new Error('표시할 뉴스가 없습니다.');
  return {items,partial:data.partial};
}
export function validateWeather(data) {
  if(typeof data?.isDay!=='boolean')throw new Error('날씨 캐시 형식이 올바르지 않습니다.');
  return parseWeather({current:{time:data?.time,temperature_2m:data?.temperature,apparent_temperature:data?.feelsLike,relative_humidity_2m:data?.humidity,wind_speed_10m:data?.wind,weather_code:data?.code,is_day:data.isDay?1:0},daily:{temperature_2m_max:[data?.high],temperature_2m_min:[data?.low],precipitation_probability_max:[data?.rainChance]}});
}

export function createApiClient({fetchImpl=globalThis.fetch,timeoutMs=10000}={}) {
  async function json(url) {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeoutMs);
    try {
      const response=await fetchImpl(url,{signal:controller.signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const reader=response.body?.getReader();
      if (!reader) throw new Error('빈 응답입니다.');
      let bytes=0;const chunks=[];
      while (true) {const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1_000_000){controller.abort();await reader.cancel();throw new Error('응답 용량을 초과했습니다.');}chunks.push(value);}
      const merged=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){merged.set(chunk,offset);offset+=chunk.byteLength;}
      return JSON.parse(new TextDecoder().decode(merged));
    } finally {clearTimeout(timer);}
  }
  return {
    async weather(location) {
      const point=validateLocation(location),url=new URL(WEATHER);
      for(const [key,value] of Object.entries({latitude:point.latitude,longitude:point.longitude,timezone:point.timezone,
        current:'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
        daily:'temperature_2m_max,temperature_2m_min,precipitation_probability_max',forecast_days:1,temperature_unit:'celsius',wind_speed_unit:'kmh'}))url.searchParams.set(key,String(value));
      return parseWeather(await json(url.href));
    },
    async cities(query) {
      const term=cleanText(query,80);if(term.length<2)throw new Error('도시 이름을 두 글자 이상 입력해 주세요.');
      const known=knownCityMatches(term);
      if(known)return known;
      const url=new URL(GEOCODING);for(const [key,value] of Object.entries({name:term,count:8,language:'ko',format:'json'}))url.searchParams.set(key,value);
      return parseLocations(await json(url.href));
    },
    async news() {
      const ids=await json(NEWS+'topstories.json');
      if (!Array.isArray(ids)) throw new Error('뉴스 목록 형식이 올바르지 않습니다.');
      const chosen=[...new Set(ids.filter(id=>Number.isSafeInteger(id)&&id>0))].slice(0,20);
      const stories=[];let partial=false;
      // Four requests at a time; stop after gathering eight valid stories.
      for(let i=0;i<chosen.length&&stories.length<8;i+=4){
        const batch=await Promise.allSettled(chosen.slice(i,i+4).map(id=>json(NEWS+`item/${id}.json`)));
        for(const result of batch){if(result.status==='fulfilled'){const story=parseStory(result.value);if(story)stories.push(story);}else partial=true;}
      }
      return validateNews({items:stories.slice(0,8),partial});
    }
  };
}

export function createResourceStore({storage,now=()=>Date.now()}={}) {
  const entries=new Map();
  try {
    const saved=JSON.parse(storage?.getItem(CACHE_KEY)??'null');
    if(saved?.version===1&&Array.isArray(saved.entries))for(const [key,value] of saved.entries.slice(0,10))if(typeof key==='string')entries.set(key,value);
  } catch { /* Cached remote data can be discarded without touching user settings. */ }
  function cached(key,validate) {
    try {
      const entry=entries.get(key);
      const age=now()-entry.fetchedAt;
      if(typeof entry.fetchedAt!=='number'||!Number.isFinite(age)||age<0||age>MAX_CACHE_AGE_MS)return null;
      return {data:validate(entry.data),fetchedAt:entry.fetchedAt,age};
    } catch {return null;}
  }
  return {
    peek(key,validate){return cached(key,validate);},
    async get(key,fetcher,validate,{force=false}={}) {
      const previous=cached(key,validate);
      if(previous&&!force&&previous.age<FRESH_MS)return {...previous,status:'cached'};
      try {
        const data=validate(await fetcher()),fetchedAt=now();
        entries.delete(key);entries.set(key,{data,fetchedAt});
        while(entries.size>10)entries.delete(entries.keys().next().value);
        try {storage?.setItem(CACHE_KEY,JSON.stringify({version:1,entries:[...entries]}));}catch{/* Remote data remains available in memory. */}
        return {data,fetchedAt,status:'fresh'};
      } catch(error) {
        const fallback=cached(key,validate);
        if(fallback)return {...fallback,status:'stale'};
        throw error;
      }
    }
  };
}
export {locationKey};
