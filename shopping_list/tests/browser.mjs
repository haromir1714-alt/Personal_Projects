import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAppServer } from '../scripts/serve.mjs';
import { STORAGE_KEY } from '../model.js';

const modulePath = process.env.SHOPPING_LIST_PLAYWRIGHT_MODULE;
const { chromium } = modulePath ? await import(pathToFileURL(modulePath).href) : await import('playwright');
const server = createAppServer();
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const output = fileURLToPath(new URL('../test-results/',import.meta.url));
await mkdir(output,{recursive:true});
const browser = await chromium.launch({headless:true,chromiumSandbox:true,ignoreDefaultArgs:['--unsafely-disable-devtools-self-xss-warnings'],...(process.env.SHOPPING_LIST_BROWSER_CHANNEL ? {channel:process.env.SHOPPING_LIST_BROWSER_CHANNEL} : {})});
const results = [];
const check = async (name,fn) => { await fn(); results.push({name,result:'PASS'}); console.log(`PASS ${name}`); };
try {
  const context = await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  page.on('console',message => {if(message.type()==='error') errors.push(message.text());});
  const externalRequests=[];
  page.on('request',request => {if(!request.url().startsWith(base)) externalRequests.push(request.url());});
  await page.goto(base);
  await check('초기 빈 목록',async () => {
    assert.equal(await page.locator('#total-count').textContent(),'0');
    assert.equal(await page.locator('#empty-state').isVisible(),true);
    assert.equal(await page.getByLabel('살 물건',{exact:true}).isEnabled(),true);
  });
  await page.screenshot({path:output+'empty-desktop.png',fullPage:true});
  const add = async name => {await page.locator('#item-name').fill(name);await page.locator('#item-name').press('Enter');};
  await check('공백 입력 거부와 상품 추가',async () => {
    await add('   ');
    assert.equal(await page.locator('#input-error').textContent(),'살 물건을 입력해 주세요.');
    assert.equal(await page.locator('.shopping-item').count(),0);
    for(const name of ['우유 1L','사과 4개','통밀 식빵','달걀 한 판','주방세제']) await add(name);
    assert.equal(await page.locator('.shopping-item').count(),5);
  });
  await check('구매 체크·해제·보기 필터·수량',async () => {
    await page.getByRole('checkbox',{name:'우유 1L 구매 완료',exact:true}).check();
    await page.getByRole('checkbox',{name:'달걀 한 판 구매 완료',exact:true}).check();
    assert.equal(await page.locator('#pending-count').textContent(),'3');
    assert.equal(await page.locator('#progress-text').textContent(),'2 / 5');
    await page.locator('[data-filter=purchased]').click();
    assert.equal(await page.locator('.shopping-item').count(),2);
    await page.getByRole('checkbox',{name:'우유 1L 구매 완료',exact:true}).uncheck();
    assert.equal(await page.locator('.shopping-item').count(),1);
    await page.locator('[data-filter=pending]').click();
    assert.equal(await page.locator('.shopping-item').count(),4);
    await page.locator('[data-filter=all]').click();
    await page.getByRole('checkbox',{name:'우유 1L 구매 완료',exact:true}).check();
  });
  await page.screenshot({path:output+'list-desktop.png',fullPage:true});
  await check('새로고침과 두 번째 탭에서 저장·삭제 반영',async () => {
    await page.reload();
    assert.equal(await page.locator('.shopping-item').count(),5);
    assert.equal(await page.getByRole('checkbox',{name:'우유 1L 구매 완료',exact:true}).isChecked(),true);
    const second = await context.newPage();
    await second.goto(base);
    await second.getByRole('button',{name:'통밀 식빵 삭제',exact:true}).click();
    await page.waitForFunction(() => document.querySelector('#total-count').textContent === '4');
    assert.equal(await page.getByText('통밀 식빵',{exact:true}).count(),0);
    await second.close();
  });
  await check('입력 HTML 실행 차단',async () => {
    const literal = '<img src=x onerror=alert(1)>';
    await add(literal);
    assert.equal(await page.getByText(literal,{exact:true}).count(),1);
    assert.equal(await page.locator('#shopping-items img').count(),0);
    await page.getByRole('button',{name:`${literal} 삭제`,exact:true}).click();
  });
  await check('모바일 폭·긴 상품명·체크와 삭제',async () => {
    await page.setViewportSize({width:360,height:900});
    await add('긴 상품명 '.repeat(12));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),true);
    await page.screenshot({path:output+'list-mobile.png',fullPage:true});
    await page.locator('.shopping-item').last().locator('input').check();
    await page.locator('.shopping-item').last().locator('button').click();
  });
  await check('손상 저장값 보존·백업·초기화 취소 및 확정',async () => {
    const original='{corrupt-original';
    await page.evaluate(({key,value}) => {localStorage.setItem(key,value);localStorage.setItem('unrelated-app','keep');},{key:STORAGE_KEY,value:original});
    await page.reload();
    assert.equal(await page.locator('#item-name').isDisabled(),true);
    assert.equal(await page.evaluate(key => localStorage.getItem(key),STORAGE_KEY),original);
    const downloadPromise=page.waitForEvent('download');
    await page.getByRole('button',{name:'기존 데이터 백업',exact:true}).click();
    const download=await downloadPromise;
    assert.equal(download.suggestedFilename(),'shopping-list-original-backup.txt');
    const stream=await download.createReadStream();
    const chunks=[];for await(const chunk of stream)chunks.push(chunk);
    assert.equal(Buffer.concat(chunks).toString(),original);
    await page.getByRole('button',{name:'새 목록 시작',exact:true}).click();
    await page.getByRole('button',{name:'취소',exact:true}).click();
    assert.equal(await page.evaluate(key => localStorage.getItem(key),STORAGE_KEY),original);
    await page.getByRole('button',{name:'새 목록 시작',exact:true}).click();
    await page.getByRole('button',{name:'기존 데이터 지우고 시작',exact:true}).click();
    assert.equal(await page.locator('#item-name').isEnabled(),true);
    assert.equal(await page.evaluate(() => localStorage.getItem('unrelated-app')),'keep');
  });
  await check('저장 실패를 알리고 같은 목록으로 재시도',async () => {
    await page.evaluate(() => {window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException('Full','QuotaExceededError');};});
    await add('저장 재시도용');
    assert.equal(await page.locator('#retry-save').isVisible(),true);
    assert.match(await page.locator('#save-status').textContent(),/저장되지/);
    await page.evaluate(() => {Storage.prototype.setItem=window.originalSetItem;});
    await page.getByRole('button',{name:'다시 저장',exact:true}).click();
    assert.equal(await page.locator('#storage-warning').isVisible(),false);
    await page.reload();
    assert.equal(await page.getByText('저장 재시도용',{exact:true}).count(),1);
  });
  await check('브라우저 오류·외부 요청 없음',async () => {
    assert.deepEqual(errors,[]);
    assert.deepEqual(externalRequests,[]);
  });
  await context.close();
  const blockedContext=await browser.newContext();
  await blockedContext.addInitScript(() => Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Blocked','SecurityError');}}));
  const blocked=await blockedContext.newPage();
  await check('브라우저 저장소 접근 불가 시 메모리 사용 및 안내',async () => {
    await blocked.goto(base);
    await blocked.locator('#item-name').fill('임시 목록');
    await blocked.locator('#item-name').press('Enter');
    assert.equal(await blocked.getByText('임시 목록',{exact:true}).count(),1);
    assert.equal(await blocked.locator('#retry-save').isVisible(),true);
    blocked.on('dialog',dialog => dialog.accept());
  });
  await blockedContext.close();
  await writeFile(output+'browser-results.json',JSON.stringify({testedAt:new Date().toISOString(),browser:browser.version(),results},null,2));
  console.log(`BROWSER_TESTS_OK ${results.length}`);
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
