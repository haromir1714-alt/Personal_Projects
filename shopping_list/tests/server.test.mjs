import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../scripts/serve.mjs';

// Exercise the production request handler and real asset files without a TCP connection.
async function request(url, { method = 'GET', host = '127.0.0.1:5181' } = {}) {
  const server = createAppServer();
  server.address = () => ({ port:5181 });
  const result = { status:200, headers:{}, body:'' };
  const response = {
    setHeader(name,value) { result.headers[name.toLowerCase()] = value; },
    writeHead(status,headers={}) { result.status=status; for(const [name,value] of Object.entries(headers)) this.setHeader(name,value); return this; },
    end(body) { result.body=body === undefined ? '' : body.toString(); return this; }
  };
  await server.listeners('request')[0]({url,method,headers:{host}},response);
  return result;
}
test('요청 처리기: 메인·필수 자산과 보안 헤더', async () => {
  for(const url of ['/','/app.js','/model.js','/styles.css','/icon.svg']) {
    const response = await request(url);
    assert.equal(response.status,200);
    assert.match(response.headers['content-security-policy'],/connect-src 'none'/);
    assert.equal(response.headers['x-content-type-options'],'nosniff');
    assert.ok(response.body.length > 0);
  }
});
test('요청 처리기: 문서·설정·경로 탐색 차단', async () => {
  for(const url of ['/README.md','/package.json','/.env','/.git/config','/tests/model.test.mjs','/%2e%2e%2fREADME.md']) assert.equal((await request(url)).status,404,url);
  assert.equal((await request('/%ZZ')).status,400);
});
test('요청 처리기: 쓰기 금지 및 HEAD 본문 없음', async () => {
  assert.equal((await request('/',{method:'POST'})).status,405);
  assert.equal((await request('/',{method:'HEAD'})).body,'');
});
test('요청 처리기: 잘못된 호스트 거부', async () => {
  assert.equal((await request('/',{host:'external.example'})).status,403);
});
