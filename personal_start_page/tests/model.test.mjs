import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SETTINGS,SETTINGS_KEY,cleanText,safeLink,validateLocation,validateSettings,readSettings,writeSettings,searchUrl,weatherLabel,clockParts} from '../model.js';
import {memoryStorage} from './fixtures.mjs';

test('설정 저장·재로딩과 지역·검색 엔진 복원',()=>{
  const storage=memoryStorage();const settings={...structuredClone(DEFAULT_SETTINGS),engine:'naver'};
  assert.deepEqual(readSettings(storage).settings,DEFAULT_SETTINGS);
  assert.equal(writeSettings(storage,settings),true);
  assert.deepEqual(readSettings(storage),{settings,issue:null});
});
test('손상되거나 미래 버전인 설정 원문을 자동으로 덮어쓰지 않는다',()=>{
  const storage=memoryStorage();for(const raw of ['{bad','{"version":2}','null']){storage.setItem(SETTINGS_KEY,raw);assert.ok(readSettings(storage).issue);assert.deepEqual(readSettings(storage).settings,DEFAULT_SETTINGS);assert.equal(storage.getItem(SETTINGS_KEY),raw);}
});
test('저장소 접근·용량 오류를 처리한다',()=>{
  assert.ok(readSettings(null).issue);
  assert.equal(writeSettings({setItem(){throw new Error('QuotaExceededError');}},DEFAULT_SETTINGS),false);
});
test('공백·제어 문자·길이 초과 입력 거부와 유니코드 정규화',()=>{
  assert.equal(cleanText('  광주  '),'광주');
  for(const value of ['', '   ', '가\n나','a'.repeat(101),123])assert.throws(()=>cleanText(value));
});
test('세 검색 엔진의 특수문자·한글 검색어를 정확히 인코딩한다',()=>{
  const query='자바스크립트 & x=1 #한글';
  for(const engine of ['google','naver','duckduckgo']){const url=new URL(searchUrl(query,engine));assert.equal(url.searchParams.get(engine==='naver'?'query':'q'),query);assert.equal(url.hash,'');assert.equal(url.protocol,'https:');}
  assert.throws(()=>searchUrl('','google'));assert.throws(()=>searchUrl('x','__proto__'));assert.throws(()=>searchUrl('a'.repeat(201),'google'));
});
test('위험한 링크·인증정보 포함 주소를 거부한다',()=>{
  for(const value of ['javascript:alert(1)','data:text/html,x','file:///C:/test','https://u:p@example.com','https://example.com/\nfoo'])assert.throws(()=>safeLink(value));
  assert.equal(safeLink('https://example.com/a?x=1'),'https://example.com/a?x=1');
});
test('제거된 앱 주소 설정이 남아 있어도 날씨·검색 설정을 복원한다',()=>{
  const storage=memoryStorage(),legacy={...structuredClone(DEFAULT_SETTINGS),engine:'naver',taskUrl:'http://127.0.0.1:5200/'};
  storage.setItem(SETTINGS_KEY,JSON.stringify(legacy));
  const restored=readSettings(storage);assert.equal(restored.issue,null);assert.equal(restored.settings.engine,'naver');
  assert.deepEqual(restored.settings.location,DEFAULT_SETTINGS.location);assert.equal(Object.hasOwn(restored.settings,'taskUrl'),false);
  assert.equal(writeSettings(storage,restored.settings),true);assert.equal(Object.hasOwn(JSON.parse(storage.getItem(SETTINGS_KEY)),'taskUrl'),false);
});
test('지역 좌표·시간대와 설정 엔진을 검증한다',()=>{
  for(const extra of [{latitude:91},{longitude:181},{latitude:NaN},{latitude:'37'},{timezone:'Not/AZone'}])assert.throws(()=>validateLocation({...DEFAULT_SETTINGS.location,...extra}));
  assert.throws(()=>validateSettings({...DEFAULT_SETTINGS,engine:'unknown'}));
});
test('시계 형식과 날씨 코드 그룹을 표시한다',()=>{
  const parts=clockParts(new Date(2026,11,5,9,5));assert.match(parts.time,/09:05/u);assert.match(parts.greeting,/아침/u);
  for(const [code,expected] of [[0,'맑음'],[2,'구름 조금'],[3,'흐림'],[45,'안개'],[51,'이슬비'],[61,'비'],[75,'눈'],[95,'뇌우'],[98,'날씨 정보']])assert.equal(weatherLabel(code)[0],expected);
});
test('지역명은 설정에 보존하고 기존 위치를 임의로 이동하지 않는다',()=>{
  const storage=memoryStorage();
  const original={...structuredClone(DEFAULT_SETTINGS),location:{name:'광주',region:'충청남도',country:'대한민국',latitude:36.5,longitude:126.8,timezone:'Asia/Seoul'}};
  assert.equal(writeSettings(storage,original),true);assert.deepEqual(readSettings(storage).settings.location,original.location);
  const corrected={...original,location:{name:'광주광역시',region:'광주광역시',country:'대한민국',latitude:35.15472,longitude:126.91556,timezone:'Asia/Seoul'}};
  assert.equal(writeSettings(storage,corrected),true);assert.deepEqual(readSettings(storage).settings.location,corrected.location);
});
