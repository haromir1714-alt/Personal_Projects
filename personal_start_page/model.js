export const SETTINGS_KEY = 'personal-projects:start-page:settings:v1';
export const CACHE_KEY = 'personal-projects:start-page:cache:v1';
export const FRESH_MS = 10 * 60 * 1000;
export const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_SETTINGS = Object.freeze({
  version:1, engine:'google',
  location:Object.freeze({name:'서울',country:'대한민국',latitude:37.5665,longitude:126.978,timezone:'Asia/Seoul'})
});

export function cleanText(value, max = 100) {
  if (typeof value !== 'string') throw new Error('문자열이 필요합니다.');
  const text = value.normalize('NFC').trim();
  if (!text || text.length > max || /[\u0000-\u001f\u007f]/u.test(text)) throw new Error('입력 형식을 확인해 주세요.');
  return text;
}
export function safeLink(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\u007f]/u.test(value)) throw new Error('올바른 주소가 아닙니다.');
  const url = new URL(value);
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error('HTTP 또는 HTTPS 주소가 필요합니다.');
  return url.href;
}
export function validateLocation(value) {
  if (!value || typeof value !== 'object' || typeof value.latitude !== 'number' || !Number.isFinite(value.latitude) ||
      value.latitude < -90 || value.latitude > 90 || typeof value.longitude !== 'number' || !Number.isFinite(value.longitude) || value.longitude < -180 || value.longitude > 180) {
    throw new Error('지역 좌표가 올바르지 않습니다.');
  }
  const timezone = cleanText(value.timezone,80);
  try { new Intl.DateTimeFormat('ko-KR',{timeZone:timezone}).format(0); } catch { throw new Error('시간대가 올바르지 않습니다.'); }
  const location={name:cleanText(value.name,100),country:cleanText(value.country,100),latitude:value.latitude,longitude:value.longitude,timezone};
  if(value.region!==undefined)location.region=value.region===''?'':cleanText(value.region,100);
  return location;
}
export function validateSettings(value) {
  if (!value || value.version !== 1 || !['google','naver','duckduckgo'].includes(value.engine)) throw new Error('지원하지 않는 설정입니다.');
  return {version:1,engine:value.engine,location:validateLocation(value.location)};
}
export function readSettings(storage) {
  try {
    const raw=storage.getItem(SETTINGS_KEY);
    return {settings:raw===null ? structuredClone(DEFAULT_SETTINGS) : validateSettings(JSON.parse(raw)),issue:null};
  } catch { return {settings:structuredClone(DEFAULT_SETTINGS),issue:'저장한 설정을 읽지 못해 기본 설정을 사용합니다. 기존 값은 자동으로 변경하지 않습니다.'}; }
}
export function writeSettings(storage,settings) {
  try { storage.setItem(SETTINGS_KEY,JSON.stringify(validateSettings(settings))); return true; } catch { return false; }
}
export function searchUrl(query,engine) {
  const term=cleanText(query,200);
  const engines={google:['https://www.google.com/search','q'],naver:['https://search.naver.com/search.naver','query'],duckduckgo:['https://duckduckgo.com/','q']};
  if (!Object.hasOwn(engines,engine)) throw new Error('검색 서비스를 선택해 주세요.');
  const [base,key]=engines[engine];
  const url=new URL(base); url.searchParams.set(key,term); return url.href;
}
export function locationKey(location) {
  const point=validateLocation(location);
  return `weather:${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}:${point.timezone}`;
}
export function weatherLabel(code) {
  if (code===0) return ['맑음','sun'];
  if ([1,2].includes(code)) return ['구름 조금','cloud-sun'];
  if (code===3) return ['흐림','cloud'];
  if ([45,48].includes(code)) return ['안개','cloud'];
  if ([51,53,55,56,57].includes(code)) return ['이슬비','rain'];
  if ([61,63,65,66,67,80,81,82].includes(code)) return ['비','rain'];
  if ([71,73,75,77,85,86].includes(code)) return ['눈','snow'];
  if ([95,96,99].includes(code)) return ['뇌우','storm'];
  return ['날씨 정보','cloud'];
}
export function clockParts(date=new Date()) {
  return {time:new Intl.DateTimeFormat('ko-KR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date),
    date:new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'long'}).format(date),
    greeting:date.getHours()<6 ? '조용한 새벽이에요' : date.getHours()<12 ? '좋은 아침이에요' : date.getHours()<18 ? '기분 좋은 오후예요' : '편안한 저녁이에요'};
}
