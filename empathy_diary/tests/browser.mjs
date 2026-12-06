import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createAppServer} from '../server/serve.mjs';
import {configuration} from '../server/config.mjs';
import {STORAGE_KEY,decodeJournal} from '../public/model.js';
import {analysis} from './fixtures.mjs';

const modulePath=process.env.DIARY_PLAYWRIGHT_MODULE;
const {chromium}=modulePath?await import(pathToFileURL(modulePath).href):await import('playwright');
const output=fileURLToPath(new URL('../test-results/',import.meta.url));await mkdir(output,{recursive:true});
const server=createAppServer({config:configuration({}),client:{status:async()=>({ready:true,model:'test-model',message:'테스트 응답'}),analyze:async()=>({analysis:analysis(),model:'test-model'})}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;let browser;const results=[];
async function check(name,fn){await fn();results.push({name,result:'PASS'});console.log('PASS '+name);}
try{
  browser=await chromium.launch({headless:true,chromiumSandbox:true,ignoreDefaultArgs:['--unsafely-disable-devtools-self-xss-warnings'],...(process.env.DIARY_BROWSER_CHANNEL?{channel:process.env.DIARY_BROWSER_CHANNEL}:{})});
  const context=await browser.newContext({viewport:{width:1440,height:1100}}),page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));let failAnalysis=false,delayAnalysis=false;
  await context.route('**/api/analyze',async route=>{
    if(delayAnalysis)await new Promise(resolve=>setTimeout(resolve,500));
    return failAnalysis?route.fulfill({status:503,json:{error:'테스트 연결 실패'}}):route.continue();
  });
  await page.goto(base);await page.waitForFunction(()=>document.querySelector('#model-status').textContent.includes('준비 완료'));
  await check('빈 입력 거부와 일기 저장·새로고침 복원',async()=>{
    await page.locator('#save-only').click();assert.match(await page.locator('#editor-status').textContent(),/1~4,000/u);
    await page.locator('#diary-text').fill('오늘 코드를 완성해서 기뻤다.');await page.locator('#save-only').click();
    assert.equal(await page.locator('.history-entry').count(),1);await page.reload();await page.locator('.history-entry').waitFor();
    assert.match(await page.locator('.entry-text').textContent(),/코드를 완성/u);
  });
  await check('분석 결과 저장과 수정 시 초기화',async()=>{
    await page.waitForFunction(()=>document.querySelector('#model-status').textContent.includes('준비 완료'));
    await page.locator('.open-entry').click();await page.locator('#save-analyze').click();await page.locator('#analysis-result').waitFor({state:'visible'});
    assert.equal(await page.locator('#emotion-badge').textContent(),'기쁨');
    let entries=decodeJournal(await page.evaluate(key=>localStorage.getItem(key),STORAGE_KEY));assert.equal(entries[0].analysis.emotion,'joy');
    await page.locator('#diary-text').fill('다른 이야기로 수정했다.');await page.locator('#save-only').click();
    entries=decodeJournal(await page.evaluate(key=>localStorage.getItem(key),STORAGE_KEY));assert.equal(entries[0].analysis,null);
  });
  await check('분석 실패 후에도 본문 보존·재시도',async()=>{
    failAnalysis=true;await page.locator('#save-analyze').click();await page.waitForFunction(()=>document.querySelector('#analysis-error-text').textContent.includes('테스트 연결 실패'));
    assert.match(await page.locator('.entry-text').textContent(),/수정했다/u);
    failAnalysis=false;await page.locator('#retry-analysis').click();await page.locator('#analysis-result').waitFor({state:'visible'});
  });
  await check('중복 요청 방지·취소 후 기록 유지',async()=>{
    delayAnalysis=true;await page.locator('#save-analyze').click();await page.locator('#analysis-loading').waitFor({state:'visible'});
    assert.equal(await page.locator('#save-analyze').isDisabled(),true);await page.locator('#cancel-analysis').click();
    await page.waitForFunction(()=>document.querySelector('#analysis-error-text').textContent.includes('취소'));
    assert.equal(await page.locator('.history-entry').count(),1);delayAnalysis=false;
  });
  await check('작성 중인 입력을 같은 기록 클릭으로 버리지 않는다',async()=>{
    await page.locator('#diary-text').fill('저장하지 않은 새 입력');await page.locator('.open-entry').click();await page.locator('#confirm-dialog').waitFor({state:'visible'});
    await page.locator('#confirm-cancel').click();assert.equal(await page.locator('#diary-text').inputValue(),'저장하지 않은 새 입력');
    await page.locator('#save-only').click();
  });
  await check('검색·필터·삭제 취소와 확정',async()=>{
    await page.locator('#history-query').fill('없는키워드');assert.equal(await page.locator('.history-entry').count(),0);
    await page.locator('#history-query').fill('');await page.locator('#emotion-filter').selectOption('pending');assert.equal(await page.locator('.history-entry').count(),1);
    await page.locator('.delete-entry').click();await page.locator('#confirm-cancel').click();assert.equal(await page.locator('.history-entry').count(),1);
    await page.locator('.delete-entry').click();await page.locator('#confirm-accept').click();assert.equal(await page.locator('.history-entry').count(),0);
  });
  await check('분석 저장 실패 시 결과를 유지하고 재시도',async()=>{
    await page.evaluate(()=>{window.originalSetItem=Storage.prototype.setItem;window.writeCount=0;Storage.prototype.setItem=function(...args){window.writeCount++;if(window.writeCount>=2)throw new Error('quota');return window.originalSetItem.apply(this,args);};});
    await page.locator('#diary-text').fill('분석 결과 저장 실패를 확인하는 문장');await page.locator('#save-analyze').click();await page.locator('#pending-result').waitFor({state:'visible'});
    assert.equal(await page.locator('#analysis-result').isVisible(),true);assert.equal(await page.locator('#save-only').isDisabled(),true);
    await page.evaluate(()=>{Storage.prototype.setItem=window.originalSetItem;});await page.locator('#save-result').click();
    assert.equal(await page.locator('#pending-result').isVisible(),false);assert.equal(decodeJournal(await page.evaluate(key=>localStorage.getItem(key),STORAGE_KEY))[0].analysis.emotion,'joy');
  });
  await page.screenshot({path:output+'desktop-fixture.png',fullPage:true});
  await check('모바일 가로 넘침 없음·스크립트 오류 없음',async()=>{
    await page.setViewportSize({width:360,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:output+'mobile-fixture.png',fullPage:true});assert.deepEqual(errors,[]);
  });await context.close();

  const brokenContext=await browser.newContext();await brokenContext.addInitScript(key=>localStorage.setItem(key,'{broken'),STORAGE_KEY);
  const broken=await brokenContext.newPage();await broken.goto(base);
  await check('손상 저장값 보존·원본 백업과 명시적 초기화',async()=>{
    await broken.locator('#storage-notice').waitFor({state:'visible'});assert.equal(await broken.locator('#save-only').isDisabled(),true);
    assert.equal(await broken.evaluate(key=>localStorage.getItem(key),STORAGE_KEY),'{broken');assert.equal(await broken.locator('#download-raw').isVisible(),true);
    await broken.locator('#reset-storage').click();await broken.locator('#confirm-accept').click();assert.equal(await broken.locator('#save-only').isDisabled(),false);
  });await brokenContext.close();
  await writeFile(output+'browser-results.json',JSON.stringify({browser:browser.version(),aiSource:'mock responses; not a live AI test',results},null,2));
  console.log('BROWSER_TESTS_OK '+results.length);
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
