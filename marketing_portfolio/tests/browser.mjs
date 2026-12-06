import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createAppServer} from '../scripts/serve.mjs';

const modulePath=process.env.PORTFOLIO_PLAYWRIGHT_MODULE;
const {chromium}=modulePath?await import(pathToFileURL(modulePath).href):await import('playwright');
const output=fileURLToPath(new URL('../test-results/',import.meta.url));await mkdir(output,{recursive:true});
const source=JSON.parse(await readFile(new URL('../content.json',import.meta.url),'utf8'));
const server=createAppServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
let browser;
const results=[];
async function check(name,fn){await fn();results.push({name,result:'PASS'});console.log('PASS '+name);}
try{
  browser=await chromium.launch({headless:true,chromiumSandbox:true,ignoreDefaultArgs:['--unsafely-disable-devtools-self-xss-warnings'],...(process.env.PORTFOLIO_BROWSER_CHANNEL?{channel:process.env.PORTFOLIO_BROWSER_CHANNEL}:{})});
  const context=await browser.newContext({viewport:{width:1440,height:1100}});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await check('콘텐츠 로드·데모 표시·비교 차트',async()=>{
    await page.waitForFunction(()=>document.querySelectorAll('.project-card').length===4);
    assert.equal(await page.locator('#demo-banner').isVisible(),true);
    assert.equal(await page.locator('#hero-change').textContent(),'60% 감소');
    assert.equal(await page.locator('#hero-chart svg[role=img]').count(),1);
    assert.equal(await page.locator('#achievement-list li').count(),3);
  });
  await page.screenshot({path:output+'desktop.png',fullPage:true});
  await check('분야·키워드 결합 검색과 빈 결과 초기화',async()=>{
    await page.getByRole('button',{name:'개발 도구',exact:true}).click();assert.equal(await page.locator('.project-card').count(),2);
    await page.locator('#project-query').fill('DASHBOARD');assert.equal(await page.locator('.project-card').count(),1);
    await page.locator('#project-query').fill('없는검색');assert.equal(await page.locator('#no-results').isVisible(),true);
    await page.locator('#reset-filters').click();assert.equal(await page.locator('.project-card').count(),4);
  });
  await check('사례 상세 수치 표와 키보드 닫기·초점 복원',async()=>{
    const button=page.locator('.case-button').first();await button.click();
    assert.equal(await page.locator('#case-dialog').isVisible(),true);assert.equal(await page.locator('.metric-table').count(),2);
    assert.match(await page.locator('#case-dialog').textContent(),/50% 증가/u);
    await page.keyboard.press('Escape');assert.equal(await page.locator('#case-dialog').isVisible(),false);
    assert.equal(await button.evaluate(element=>element===document.activeElement),true);
  });
  await check('잘못된 문의 거부·초안 인코딩·수정 시 오래된 초안 숨김',async()=>{
    await page.locator('#prepare-inquiry').click();assert.equal(await page.locator('#inquiry-name').getAttribute('aria-invalid'),'true');
    await page.locator('#inquiry-name').fill('시험 & 사용자');await page.locator('#inquiry-email').fill('not-email');
    await page.locator('#inquiry-message').fill('문의 & 내용\n<script>텍스트</script>');await page.locator('#prepare-inquiry').click();
    assert.equal(await page.locator('#inquiry-email').getAttribute('aria-invalid'),'true');
    await page.locator('#inquiry-email').fill('visitor@example.org');await page.locator('#prepare-inquiry').click();
    assert.equal(await page.locator('#inquiry-preview').isVisible(),true);
    const url=new URL(await page.locator('#compose-email').getAttribute('href'));assert.equal(url.protocol,'mailto:');assert.equal(url.searchParams.size,2);
    assert.ok(url.searchParams.get('body').includes('<script>텍스트</script>'));assert.equal(await page.locator('#inquiry-preview script').count(),0);
    await page.locator('#inquiry-message').fill('수정');assert.equal(await page.locator('#inquiry-preview').isVisible(),false);
  });
  await check('클립보드 거부 시 이메일 수동 복사 안내',async()=>{
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('denied');}}}));
    await page.locator('#copy-email').click();await page.waitForFunction(()=>document.querySelector('#copy-status').textContent.includes('Ctrl+C'));
    assert.equal(await page.locator('#contact-email-display').evaluate(element=>element.selectionEnd-element.selectionStart),'hello@example.com'.length);
  });
  await check('모바일 메뉴·내부 링크·가로 넘침 없음',async()=>{
    await page.setViewportSize({width:360,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator('#menu-toggle').click();assert.equal(await page.locator('#menu-toggle').getAttribute('aria-expanded'),'true');
    await page.locator('#main-nav a[href="#case-studies"]').click();assert.equal(await page.locator('#menu-toggle').getAttribute('aria-expanded'),'false');
    await page.screenshot({path:output+'mobile.png',fullPage:true});
  });
  await check('앱 스크립트 오류 없음',async()=>assert.deepEqual(errors,[]));
  await context.close();

  const failedContext=await browser.newContext();let fail=true;
  await failedContext.route('**/content.json',route=>route.fulfill({json:fail?{version:999}:source}));
  const failed=await failedContext.newPage();await failed.goto(base);
  await check('손상 자료 오류·재시도 복구',async()=>{
    await failed.locator('#load-error').waitFor({state:'visible'});assert.equal(await failed.locator('#prepare-inquiry').isDisabled(),true);
    fail=false;await failed.locator('#retry-load').click();await failed.waitForFunction(()=>document.querySelectorAll('.project-card').length===4);
    assert.equal(await failed.locator('#load-error').isVisible(),false);
  });await failedContext.close();

  const unsafeContext=await browser.newContext(),unsafe=structuredClone(source);unsafe.projects[0].title='<img src=x onerror=alert(1)>';
  await unsafeContext.route('**/content.json',route=>route.fulfill({json:unsafe}));
  const safePage=await unsafeContext.newPage();await safePage.goto(base);
  await check('프로젝트 HTML 문자열을 실행하지 않고 텍스트로 표시',async()=>{
    await safePage.getByRole('heading',{name:unsafe.projects[0].title,exact:true}).waitFor();assert.equal(await safePage.locator('.project-card img').count(),0);
    await safePage.locator('.case-button').first().click();assert.equal(await safePage.locator('#case-dialog-title').textContent(),unsafe.projects[0].title);
    assert.equal(await safePage.locator('#case-dialog img').count(),0);
  });await unsafeContext.close();
  await writeFile(output+'browser-results.json',JSON.stringify({browser:browser.version(),dataSource:'included demo content',results},null,2));
  console.log(`BROWSER_TESTS_OK ${results.length}`);
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
