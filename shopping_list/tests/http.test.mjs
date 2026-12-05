// Actual TCP/HTTP integration tests; require an environment allowing loopback connections.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createAppServer } from '../scripts/serve.mjs';

let server, base;
before(async () => {
  server = createAppServer();
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); });

test('메인과 필수 자산을 제공하고 보안 헤더를 적용한다', async () => {
  for (const path of ['/','/app.js','/model.js','/styles.css','/icon.svg']) {
    const response = await fetch(base+path);
    assert.equal(response.status,200);
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    assert.match(response.headers.get('content-security-policy'),/connect-src 'none'/);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.ok((await response.text()).length > 0);
  }
});
test('문서·설정·임의 경로·소스 이력 파일을 제공하지 않는다', async () => {
  for (const path of ['/README.md','/package.json','/.env','/.git/config','/tests/model.test.mjs','/%2e%2e%2fREADME.md']) {
    const response = await fetch(base+path);
    assert.equal(response.status,404,path);
  }
});
test('쓰기 메서드를 거부하고 HEAD에는 본문을 보내지 않는다', async () => {
  const response = await fetch(base+'/',{method:'POST',body:'x'});
  assert.equal(response.status,405);
  const head = await fetch(base+'/',{method:'HEAD'});
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
});
test('다른 호스트의 요청을 거부한다', async () => {
  const status = await new Promise((resolve,reject) => {
    const request = http.get(base+'/', {headers:{host:'external.example'}}, response => {response.resume();resolve(response.statusCode);});
    request.on('error',reject);
  });
  assert.equal(status,403);
});
