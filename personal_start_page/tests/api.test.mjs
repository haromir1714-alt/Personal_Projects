import test from 'node:test';
import assert from 'node:assert/strict';
import {createApiClient,createResourceStore,parseWeather,parseLocations,parseStory,validateWeather,validateNews} from '../api.js';
import {DEFAULT_SETTINGS,CACHE_KEY,FRESH_MS,MAX_CACHE_AGE_MS,locationKey} from '../model.js';
import {weatherFixture,cityFixture,storyFixture,memoryStorage} from './fixtures.mjs';
const response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});

test('날씨 요청은 지정 제공자·좌표·시간대·단위를 사용한다',async()=>{
  const api=createApiClient({fetchImpl:async(url,options)=>{const parsed=new URL(url);assert.equal(parsed.origin,'https://api.open-meteo.com');assert.equal(parsed.searchParams.get('temperature_unit'),'celsius');assert.equal(parsed.searchParams.get('timezone'),'Asia/Seoul');assert.equal(parsed.searchParams.get('latitude'),'37.5665');assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');return response(weatherFixture());}});
  const weather=await api.weather(DEFAULT_SETTINGS.location);assert.equal(weather.temperature,7.4);assert.equal(weather.rainChance,20);assert.equal(weather.isDay,true);assert.deepEqual(validateWeather(weather),weather);
});
test('뉴스·날씨의 잘못된 숫자와 누락 필드를 거부한다',()=>{
  for(const field of ['temperature_2m','relative_humidity_2m','wind_speed_10m','is_day']){const value=weatherFixture();value.current[field]=null;assert.throws(()=>parseWeather(value));}
  const wrong=weatherFixture();wrong.daily.temperature_2m_min=[99];assert.throws(()=>parseWeather(wrong));
  assert.throws(()=>validateWeather({...parseWeather(weatherFixture()),isDay:undefined}));
});
test('도시 검색을 인코딩하고 결과를 검증한다',async()=>{
  const api=createApiClient({fetchImpl:async url=>{const value=new URL(url);assert.equal(value.hostname,'geocoding-api.open-meteo.com');assert.equal(value.searchParams.get('name'),'목포, 대한민국');return response(cityFixture('목포'));}});
  const cities=await api.cities('목포, 대한민국');assert.equal(cities[0].name,'목포');assert.equal(cities[0].timezone,'Asia/Seoul');
  await assert.rejects(api.cities('광'));assert.deepEqual(parseLocations({}),[]);assert.throws(()=>parseLocations({results:'bad'}));
  assert.deepEqual(parseLocations({results:[{...cityFixture().results[0],latitude:999}]}),[]);
});
test('광주 검색은 외부 동명 지명 대신 광역시·경기도 후보를 구분한다',async()=>{
  let requests=0;
  const api=createApiClient({fetchImpl:async()=>{requests++;return response({results:[{...cityFixture().results[0],admin1:'충청남도',latitude:36.5,longitude:126.8}]});}});
  for(const query of ['광주','광주시','Gwangju','광주, 대한민국']){
    const candidates=await api.cities(query);
    assert.deepEqual(candidates.map(city=>[city.name,city.region]),[['광주광역시','광주광역시'],['광주시','경기도']]);
    assert.equal(candidates[0].latitude,35.15472);assert.equal(candidates[0].longitude,126.91556);
    assert.equal(candidates[1].latitude,37.41);assert.equal(candidates[1].longitude,127.25722);
  }
  assert.equal(requests,0);
});
test('광주광역시와 경기도 광주를 지정하면 해당 도시만 반환한다',async()=>{
  const api=createApiClient({fetchImpl:async()=>{throw new Error('No external request expected');}});
  assert.deepEqual((await api.cities('광주 광역시')).map(city=>city.name),['광주광역시']);
  for(const query of ['경기도 광주','경기 광주시','광주, 경기도','Gwangju, Gyeonggi-do']){
    const cities=await api.cities(query);assert.equal(cities.length,1);assert.equal(cities[0].region,'경기도');
  }
  const selected=await api.cities('광주');selected[0].name='수정';assert.equal((await api.cities('광주'))[0].name,'광주광역시');
});
test('다른 지역으로 한정한 광주는 외부 지명 검색을 유지한다',async()=>{
  let requests=0;
  const api=createApiClient({fetchImpl:async url=>{requests++;assert.equal(new URL(url).searchParams.get('name'),'광주, 충청남도');return response({results:[]});}});
  assert.deepEqual(await api.cities('광주, 충청남도'),[]);assert.equal(requests,1);
});
test('선택한 광주광역시 좌표로 실제 날씨 요청을 구성한다',async()=>{
  const api=createApiClient({fetchImpl:async url=>{
    const query=new URL(url).searchParams;assert.equal(query.get('latitude'),'35.15472');assert.equal(query.get('longitude'),'126.91556');return response(weatherFixture());
  }});
  await api.weather((await api.cities('광주'))[0]);
});
test('뉴스에서 삭제 글·광고형 일자리·위험 링크·중복 항목을 제외한다',()=>{
  assert.equal(parseStory({...storyFixture(),deleted:true}),null);assert.equal(parseStory({...storyFixture(),type:'job'}),null);
  assert.equal(parseStory({...storyFixture(),url:'javascript:alert(1)'}),null);
  assert.equal(parseStory({...storyFixture(),url:undefined}).url,'https://news.ycombinator.com/item?id=1');
  assert.throws(()=>validateNews({items:[parseStory(storyFixture()),parseStory(storyFixture())],partial:false}));
});
test('뉴스를 최대 네 개씩 요청하고 순서를 보존한다',async()=>{
  let active=0,peak=0,requests=0;
  const api=createApiClient({fetchImpl:async url=>{
    if(url.endsWith('topstories.json'))return response([1,2,3,4,5,6,7,8,9,10]);
    const id=Number(url.match(/item\/(\d+)/u)[1]);requests++;active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,2));active--;return response(storyFixture(id));
  }});
  const news=await api.news();assert.deepEqual(news.items.map(item=>item.id),[1,2,3,4,5,6,7,8]);assert.equal(peak,4);assert.equal(requests,8);assert.equal(news.partial,false);
});
test('일부 뉴스 요청이 실패해도 유효한 글은 표시한다',async()=>{
  const api=createApiClient({fetchImpl:async url=>{if(url.endsWith('topstories.json'))return response([1,2,3]);if(url.includes('/2.json'))throw new Error('offline');return response(storyFixture(url.includes('/1.json')?1:3));}});
  const news=await api.news();assert.equal(news.items.length,2);assert.equal(news.partial,true);
});
test('빈 뉴스·HTTP 오류·잘못된 JSON을 성공으로 처리하지 않는다',async()=>{
  await assert.rejects(createApiClient({fetchImpl:async()=>response([])}).news());
  await assert.rejects(createApiClient({fetchImpl:async()=>new Response('limited',{status:429})}).weather(DEFAULT_SETTINGS.location));
  await assert.rejects(createApiClient({fetchImpl:async()=>new Response('{broken')}).cities('서울'));
});
test('요청 시간 초과와 과도한 응답 크기를 차단한다',async()=>{
  const api=createApiClient({timeoutMs:5,fetchImpl:(_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}))});
  await assert.rejects(api.weather(DEFAULT_SETTINGS.location),/aborted/u);
  const large=createApiClient({fetchImpl:async()=>new Response(' '.repeat(1_000_001))});await assert.rejects(large.cities('서울'),/용량/u);
});
test('10분 캐시를 재사용하고 강제 갱신을 수행한다',async()=>{
  const storage=memoryStorage();let timestamp=1000000,calls=0;const store=createResourceStore({storage,now:()=>timestamp});
  const load=()=>{calls++;return parseWeather(weatherFixture());};
  assert.equal((await store.get('weather',load,validateWeather)).status,'fresh');
  assert.equal((await store.get('weather',load,validateWeather)).status,'cached');assert.equal(calls,1);
  assert.equal((await store.get('weather',load,validateWeather,{force:true})).status,'fresh');assert.equal(calls,2);
  const reopened=createResourceStore({storage,now:()=>timestamp});assert.equal((await reopened.get('weather',load,validateWeather)).status,'cached');
});
test('갱신 실패 시 이전 시각을 보존하고 stale로 반환한다',async()=>{
  let timestamp=1000000;const store=createResourceStore({storage:memoryStorage(),now:()=>timestamp});
  const original=await store.get('weather',()=>parseWeather(weatherFixture()),validateWeather);timestamp+=FRESH_MS+1;
  const fallback=await store.get('weather',()=>{throw new Error('offline');},validateWeather);
  assert.equal(fallback.status,'stale');assert.equal(fallback.fetchedAt,original.fetchedAt);assert.equal(fallback.data.temperature,7.4);
});
test('24시간 초과·미래·손상 캐시는 사용하지 않는다',async()=>{
  const storage=memoryStorage();let timestamp=1000000;const store=createResourceStore({storage,now:()=>timestamp});
  await store.get('weather',()=>parseWeather(weatherFixture()),validateWeather);timestamp+=MAX_CACHE_AGE_MS+1;
  await assert.rejects(store.get('weather',()=>{throw new Error('offline');},validateWeather));
  storage.setItem(CACHE_KEY,JSON.stringify({version:1,entries:[['weather',{data:parseWeather(weatherFixture()),fetchedAt:timestamp+1}]]}));
  assert.equal(createResourceStore({storage,now:()=>timestamp}).peek('weather',validateWeather),null);
  storage.setItem(CACHE_KEY,'{broken');assert.equal(createResourceStore({storage}).peek('weather',validateWeather),null);
});
test('캐시 저장 실패 시에도 가져온 결과는 유지한다',async()=>{
  const storage={getItem:()=>null,setItem(){throw new Error('quota');}};
  const store=createResourceStore({storage});const result=await store.get('weather',()=>parseWeather(weatherFixture()),validateWeather);assert.equal(result.status,'fresh');assert.ok(store.peek('weather',validateWeather));
});
test('지역마다 날씨 캐시를 분리하고 저장 개수를 제한한다',async()=>{
  const storage=memoryStorage(),store=createResourceStore({storage});
  assert.notEqual(locationKey(DEFAULT_SETTINGS.location),locationKey({...DEFAULT_SETTINGS.location,latitude:35.1}));
  for(let i=0;i<12;i++)await store.get('weather-'+i,()=>parseWeather(weatherFixture()),validateWeather);
  assert.equal(JSON.parse(storage.getItem(CACHE_KEY)).entries.length,10);
});
