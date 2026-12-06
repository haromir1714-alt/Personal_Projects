import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createAppServer} from '../server/serve.mjs';
import {createStore} from '../server/store.mjs';
import {configuration} from '../server/config.mjs';
import {recipe,recognition} from './fixtures.mjs';
const modulePath=process.env.FRIDGE_PLAYWRIGHT_MODULE;
const {chromium}=modulePath?await import(pathToFileURL(modulePath).href):await import('playwright');
const output=fileURLToPath(new URL('../test-results/',import.meta.url));await mkdir(output,{recursive:true});
const store=createStore(),ai={status:async()=>({vision:{ready:true,model:'test-vision',message:'테스트 응답'},text:{ready:true,model:'test-text',message:'테스트 응답'}}),recognize:async()=>recognition(),recipes:async()=>({recipes:[recipe()],model:'test-text'})};
const server=createAppServer({config:configuration({}),store,ai});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;let browser;const results=[];
async function check(name,fn){await fn();results.push({name,result:'PASS'});console.log('PASS '+name);}
try{
  browser=await chromium.launch({headless:true,chromiumSandbox:true,ignoreDefaultArgs:['--unsafely-disable-devtools-self-xss-warnings'],...(process.env.FRIDGE_BROWSER_CHANNEL?{channel:process.env.FRIDGE_BROWSER_CHANNEL}:{})});
  const context=await browser.newContext({viewport:{width:1440,height:1100}}),page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));await page.goto(base);await page.waitForFunction(()=>!document.querySelector('#generate').disabled);
  await check('빈 재료 거부·직접 입력으로 레시피 생성',async()=>{
    await page.locator('#generate').click();assert.match(await page.locator('#page-notice').textContent(),/재료/u);
    await page.locator('#add-ingredient').click();await page.locator('.ingredient-row input').nth(0).fill('달걀');await page.locator('.ingredient-row input').nth(1).fill('2개');
    await page.locator('#generate').click();await page.locator('#recipe-results .recipe-card').waitFor();assert.equal(await page.locator('#recipe-results .recipe-card').count(),1);
  });
  await check('게스트 저장 안내·프로필 생성 후 저장·중복 방지',async()=>{
    await page.locator('.save-recipe').click();assert.match(await page.locator('#page-notice').textContent(),/프로필/u);
    await page.locator('#create-profile').click();await page.locator('#profile-name').fill('시험용 주방');await page.locator('#save-profile').click();await page.waitForFunction(()=>document.querySelector('#profile-label').textContent==='시험용 주방');
    await page.locator('.save-recipe').click();await page.waitForFunction(()=>document.querySelector('#stat-saved').textContent==='1');
    await page.locator('.save-recipe').click();await page.waitForFunction(()=>document.querySelector('#page-notice').textContent.includes('이미 저장'));
    assert.equal(store.profiles().length,1);
  });
  await check('레시피 상세·추가 재료·키보드 닫기',async()=>{
    await page.locator('#recipe-results .recipe-actions button').first().click();assert.equal(await page.locator('#recipe-dialog').isVisible(),true);assert.match(await page.locator('#recipe-detail').textContent(),/식용유/u);
    await page.keyboard.press('Escape');assert.equal(await page.locator('#recipe-dialog').isVisible(),false);
  });
  await check('요리 횟수·검색·프로필 분리',async()=>{
    await page.locator('[data-section="saved"]').click();await page.locator('.cook-recipe').click();await page.waitForFunction(()=>document.querySelector('#stat-cooked').textContent==='1');
    await page.locator('#saved-query').fill('없는검색');assert.equal(await page.locator('#saved-list .recipe-card').count(),0);await page.locator('#saved-query').fill('대파');assert.equal(await page.locator('#saved-list .recipe-card').count(),1);
    await page.locator('#create-profile').click();await page.locator('#profile-name').fill('다른 주방');await page.locator('#save-profile').click();await page.waitForFunction(()=>document.querySelector('#profile-label').textContent==='다른 주방');
    assert.equal(await page.locator('#saved-list .recipe-card').count(),0);assert.equal(await page.locator('#stat-cooked').textContent(),'0');
  });
  await check('사진 준비·재료 인식·교체 확인',async()=>{
    await page.locator('[data-section="kitchen"]').click();
    const dataURL=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=8;canvas.height=8;const context=canvas.getContext('2d');context.fillStyle='#8ab678';context.fillRect(0,0,8,8);return canvas.toDataURL('image/png');});
    await page.locator('#photo-file').setInputFiles({name:'synthetic-test.png',mimeType:'image/png',buffer:Buffer.from(dataURL.split(',')[1],'base64')});
    await page.waitForFunction(()=>!document.querySelector('#recognize').disabled);await page.locator('#recognize').click();await page.locator('#confirm-dialog').waitFor({state:'visible'});await page.locator('#confirm-accept').click();
    await page.waitForFunction(()=>document.querySelectorAll('.ingredient-row').length===2);assert.equal(await page.locator('.ingredient-row input').first().inputValue(),'달걀');
  });
  await check('AI 실패 시 이전 결과 유지',async()=>{
    await context.route('**/api/generate',route=>route.fulfill({status:503,json:{error:'테스트 연결 실패'}}));await page.locator('#generate').click();await page.waitForFunction(()=>document.querySelector('#page-notice').textContent.includes('테스트 연결 실패'));
    assert.equal(await page.locator('#recipe-results .recipe-card').count(),1);await context.unroute('**/api/generate');
  });
  await page.screenshot({path:output+'desktop-fixture.png',fullPage:true});
  await check('모바일 가로 넘침 없음·스크립트 오류 없음',async()=>{
    await page.setViewportSize({width:360,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:output+'mobile-fixture.png',fullPage:true});assert.deepEqual(errors,[]);
  });
  await context.close();await writeFile(output+'browser-results.json',JSON.stringify({browser:browser.version(),aiSource:'synthetic mock responses; not actual food recognition',results},null,2));console.log('BROWSER_TESTS_OK '+results.length);
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));store.close();}
