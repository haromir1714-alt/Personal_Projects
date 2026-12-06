import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createAppServer} from '../scripts/serve.mjs';
import {SETTINGS_KEY,CACHE_KEY} from '../model.js';
import {weatherFixture,cityFixture,storyFixture} from './fixtures.mjs';

const modulePath=process.env.START_PAGE_PLAYWRIGHT_MODULE;
const {chromium}=modulePath?await import(pathToFileURL(modulePath).href):await import('playwright');
const output=fileURLToPath(new URL('../test-results/',import.meta.url));await mkdir(output,{recursive:true});
const server=createAppServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
let browser;
const results=[];
async function check(name,fn){await fn();results.push({name,result:'PASS'});console.log('PASS '+name);}
try{
  browser=await chromium.launch({headless:true,chromiumSandbox:true,ignoreDefaultArgs:['--unsafely-disable-devtools-self-xss-warnings'],...(process.env.START_PAGE_BROWSER_CHANNEL?{channel:process.env.START_PAGE_BROWSER_CHANNEL}:{})});
  const context=await browser.newContext({viewport:{width:1440,height:1200}});
  let failWeather=false,failNews=false,unsafeTitle=false;
  const fulfill=(route,value)=>route.fulfill({json:value,headers:{'access-control-allow-origin':'*'}});
  await context.route('https://api.open-meteo.com/**',route=>failWeather?route.abort():fulfill(route,weatherFixture()));
  await context.route('https://geocoding-api.open-meteo.com/**',route=>fulfill(route,cityFixture()));
  await context.route('https://hacker-news.firebaseio.com/**',route=>{
    if(failNews)return route.abort();
    if(route.request().url().endsWith('topstories.json'))return fulfill(route,[1,2,3,4,5,6,7,8]);
    const id=Number(route.request().url().match(/item\/(\d+)/u)[1]);const story=storyFixture(id);
    if(unsafeTitle&&id===1)story.title='<img src=x onerror=alert(1)>';
    return fulfill(route,story);
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await check('시계·날씨·뉴스 표시',async()=>{
    await page.waitForFunction(()=>document.querySelector('#news-list').children.length===8);
    assert.match(await page.locator('#clock').textContent(),/^\d{2}:\d{2}$/u);
    assert.equal(await page.locator('#weather-temperature').textContent(),'7°');
    assert.equal(await page.locator('#weather-location').textContent(),'서울');
    assert.match(await page.locator('#weather-status').textContent(),/조회/u);
  });
  await page.screenshot({path:output+'desktop-fixture.png',fullPage:true});
  await check('공백 검색 거부·검색 URL 인코딩',async()=>{
    await page.locator('#search-query').fill('   ');await page.locator('#search-query').press('Enter');assert.ok((await page.locator('#search-error').textContent()).length);
    await context.route('https://www.google.com/search**',route=>route.fulfill({contentType:'text/html',body:'<title>Search test</title><p>Search destination test</p>'}));
    const query='한글 & x=1';await page.locator('#search-query').fill(query);await page.locator('#search-query').press('Enter');
    await page.waitForURL('https://www.google.com/search**');assert.equal(new URL(page.url()).searchParams.get('q'),query);await page.goto(base);
  });
  await check('동명 도시 구분·설정 복원·작업 공간 제거',async()=>{
    await page.getByRole('button',{name:'설정',exact:true}).click();await page.locator('#city-query').fill('광주');await page.locator('#city-query').press('Enter');
    const choices=await page.locator('#city-results').textContent();assert.match(choices,/광주광역시/u);assert.match(choices,/경기도/u);assert.doesNotMatch(choices,/충청남도/u);
    await page.locator('#city-results button').first().click();
    assert.equal(await page.locator('#task-url').count(),0);assert.equal(await page.locator('.workspace-card').count(),0);
    await page.locator('#save-settings').click();
    await page.waitForFunction(()=>document.querySelector('#weather-location').textContent==='광주광역시');
    await page.locator('#search-engine').selectOption('naver');await page.reload();
    assert.equal(await page.locator('#search-engine').inputValue(),'naver');assert.equal(await page.locator('#task-link').count(),0);
    await page.waitForFunction(()=>document.querySelector('#weather-location').textContent==='광주광역시');
  });
  await check('뉴스 제목 HTML 실행 차단',async()=>{
    unsafeTitle=true;await page.locator('#news-refresh').click();await page.getByText('<img src=x onerror=alert(1)>',{exact:true}).waitFor();
    assert.equal(await page.locator('#news-list img').count(),0);assert.equal(await page.locator('.news-title').first().getAttribute('rel'),'noopener noreferrer');
    unsafeTitle=false;
  });
  await check('갱신 실패 시 이전 조회값과 시각 유지',async()=>{
    const before=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),CACHE_KEY);
    failWeather=true;failNews=true;
    await page.locator('#weather-refresh').click();await page.waitForFunction(()=>document.querySelector('#weather-status').textContent.includes('갱신 실패'));
    await page.locator('#news-refresh').click();await page.waitForFunction(()=>document.querySelector('#news-status').textContent.includes('갱신 실패'));
    assert.equal(await page.locator('#weather-temperature').textContent(),'7°');assert.equal(await page.locator('.news-item').count(),8);
    const after=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),CACHE_KEY);assert.deepEqual(after,before);
    failWeather=false;failNews=false;
  });
  await check('모바일 화면과 키보드 설정 닫기',async()=>{
    await page.setViewportSize({width:360,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    await page.screenshot({path:output+'mobile-fixture.png',fullPage:true});
    await page.locator('#open-settings').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('#settings-dialog').isVisible(),true);
    await page.keyboard.press('Escape');assert.equal(await page.locator('#settings-dialog').isVisible(),false);
  });
  await check('설정 저장 실패 안내',async()=>{
    await page.evaluate(()=>{window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException('Full','QuotaExceededError');};});
    await page.locator('#search-engine').selectOption('google');assert.equal(await page.locator('#settings-notice').isVisible(),true);
    await page.evaluate(()=>{Storage.prototype.setItem=window.originalSetItem;});
  });
  await check('앱 스크립트 오류 없음',async()=>{assert.deepEqual(errors,[]);});
  await context.close();

  const failedContext=await browser.newContext();await failedContext.route('https://**/*',route=>route.abort());
  const failed=await failedContext.newPage();await failed.goto(base);
  await check('캐시 없는 외부 연결 실패 처리',async()=>{
    await failed.waitForFunction(()=>document.querySelector('#weather-status').dataset.state==='error');
    await failed.waitForFunction(()=>document.querySelector('#news-status').dataset.state==='error');
    assert.equal(await failed.locator('#weather-temperature').textContent(),'--°');assert.equal(await failed.locator('.news-item').count(),0);
    assert.match(await failed.locator('#clock').textContent(),/^\d{2}:\d{2}$/u);
    await failed.locator('#search-query').fill('계속 검색 가능');assert.equal(await failed.locator('#search-query').inputValue(),'계속 검색 가능');
  });
  await failedContext.close();

  const malformedContext=await browser.newContext();
  await malformedContext.addInitScript(({key})=>{localStorage.setItem(key,'{broken');},{key:SETTINGS_KEY});
  await malformedContext.route('https://**/*',route=>route.abort());const malformed=await malformedContext.newPage();await malformed.goto(base);
  await check('손상 설정을 보존하고 기본 화면 표시',async()=>{
    assert.equal(await malformed.evaluate(key=>localStorage.getItem(key),SETTINGS_KEY),'{broken');
    assert.equal(await malformed.locator('#settings-notice').isVisible(),true);assert.equal(await malformed.locator('#search-engine').inputValue(),'google');
  });await malformedContext.close();
  await writeFile(output+'browser-results.json',JSON.stringify({testedAt:new Date().toISOString(),browser:browser.version(),dataSource:'synthetic fixtures',results},null,2));
  console.log(`BROWSER_TESTS_OK ${results.length}`);
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
