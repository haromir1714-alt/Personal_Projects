import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=process.env.PDF_PLAYWRIGHT_MODULE?await import(pathToFileURL(process.env.PDF_PLAYWRIGHT_MODULE).href):await import('playwright');
const output=path.join(root,'test-results');await mkdir(output,{recursive:true});
let browser,child;const results=[];
async function check(name,fn){await fn();results.push({name,result:'PASS'});console.log('PASS '+name);}
try{
  browser=await chromium.launch({headless:true,chromiumSandbox:true,ignoreDefaultArgs:['--unsafely-disable-devtools-self-xss-warnings'],...(process.env.PDF_BROWSER_CHANNEL?{channel:process.env.PDF_BROWSER_CHANNEL}:{})});
  const python=process.env.PDF_PYTHON_EXECUTABLE??path.join(root,'.venv',process.platform==='win32'?'Scripts':'bin',process.platform==='win32'?'python.exe':'python');
  child=spawn(python,['-u','-m','tests.browser_server'],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
  const fixture=await new Promise((resolve,reject)=>{
    let text='';const timer=setTimeout(()=>reject(new Error('Test server startup timeout')),10000);
    child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('exit',code=>{clearTimeout(timer);reject(new Error('Test server exited: '+code));});
    child.stdout.on('data',data=>{text+=data.toString();const port=text.match(/PORT=(\d+)\r?\n/u),pdf=text.match(/PDF_BASE64=([^\r\n]+)\r?\n/u);if(port&&pdf){clearTimeout(timer);resolve({port:Number(port[1]),bytes:Buffer.from(pdf[1],'base64')});}});
  });
  const context=await browser.newContext({viewport:{width:1440,height:1100}}),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:'+fixture.port);
  await check('PDF 업로드·페이지 원문·범위 확인',async()=>{
    await page.locator('#pdf-file').setInputFiles({name:'sample.pdf',mimeType:'application/pdf',buffer:fixture.bytes});
    await page.locator('#document-info').waitFor({state:'visible'});assert.match(await page.locator('#source-text').textContent(),/09:00/u);
    assert.equal(await page.locator('#source-page option').count(),2);assert.equal(await page.locator('#end-page').inputValue(),'2');
  });
  await check('일반 요약과 페이지 근거 이동',async()=>{
    await page.waitForFunction(()=>!document.querySelector('#start-summary').disabled);await page.locator('#start-summary').click();await page.locator('#summary-result').waitFor({state:'visible'});
    assert.equal(await page.locator('#result-mode').textContent(),'일반 요약');assert.ok(await page.locator('.source-button').count());
    await page.locator('#summary-highlights details').first().locator('summary').click();assert.ok(await page.locator('.evidence-quote').first().isVisible());
    await page.locator('.source-button').first().click();assert.equal(await page.locator('#source-page').inputValue(),'1');
  });
  await check('간단 요약·잘못된 범위·원문 유지',async()=>{
    await page.locator('input[value="brief"]').check();await page.locator('#start-summary').click();await page.waitForFunction(()=>document.querySelector('#result-mode').textContent==='간단 요약'&&!document.querySelector('#start-summary').disabled);
    await page.locator('#start-page').fill('3');await page.locator('#start-summary').click();assert.match(await page.locator('#page-notice').textContent(),/범위|페이지/u);assert.equal(await page.locator('#summary-result').isVisible(),true);
    await page.locator('#all-pages').click();
  });
  await check('취소 요청 시 이전 결과 보존',async()=>{
    await page.locator('#start-summary').click();await page.locator('#progress-panel').waitFor({state:'visible'});await page.locator('#cancel-summary').click();
    await page.waitForFunction(()=>!document.querySelector('#progress-panel').hidden?false:document.querySelector('#page-notice').textContent.includes('취소'));
    assert.equal(await page.locator('#summary-result').isVisible(),true);
  });
  await check('잘못된 PDF를 올려도 기존 문서를 유지한다',async()=>{
    await page.locator('#pdf-file').setInputFiles({name:'broken.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-broken')});
    await page.locator('#confirm-dialog').waitFor({state:'visible'});await page.locator('#confirm-accept').click();
    await page.waitForFunction(()=>document.querySelector('#page-notice').textContent.includes('기존 문서와 결과는 유지'));
    assert.equal(await page.locator('#document-name').textContent(),'sample.pdf');
  });
  await check('복사 실패 대체·Markdown 다운로드',async()=>{
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('denied');}}}));
    await page.locator('#copy-summary').click();await page.locator('#copy-text').waitFor({state:'visible'});assert.match(await page.locator('#copy-text').inputValue(),/인용 원문/u);
    const download=page.waitForEvent('download');await page.locator('#download-summary').click();assert.ok((await download).suggestedFilename().endsWith('-summary.md'));
  });
  await page.screenshot({path:path.join(output,'desktop-fixture.png'),fullPage:true});
  await check('모바일 가로 넘침 없음·스크립트 오류 없음',async()=>{
    await page.setViewportSize({width:360,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:path.join(output,'mobile-fixture.png'),fullPage:true});assert.deepEqual(errors,[]);
  });
  await check('명시적 문서 지우기',async()=>{await page.locator('#clear-document').click();await page.locator('#confirm-accept').click();await page.locator('#document-info').waitFor({state:'hidden'});assert.equal(await page.locator('#summary-result').isVisible(),false);});
  await context.close();await writeFile(path.join(output,'browser-results.json'),JSON.stringify({browser:browser.version(),aiSource:'synthetic mock responses',results},null,2));console.log('BROWSER_TESTS_OK '+results.length);
}finally{if(browser)await browser.close();if(child&&!child.killed)child.kill();}
