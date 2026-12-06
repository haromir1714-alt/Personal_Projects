import test from 'node:test';
import assert from 'node:assert/strict';
import {createAppServer} from '../scripts/serve.mjs';
// 실제 서버의 요청 처리기를 호출한다. 소켓 연결 검증은 브라우저 테스트에서 수행한다.
async function request(url,{method='GET',host='127.0.0.1:5183'}={}){
  const server=createAppServer();server.address=()=>({port:5183});const result={status:200,headers:{},body:''};
  const response={setHeader(name,value){result.headers[name.toLowerCase()]=value;},writeHead(status,headers={}){result.status=status;for(const[name,value]of Object.entries(headers))this.setHeader(name,value);return this;},end(body){result.body=body===undefined?'':body.toString();return this;}};
  await server.listeners('request')[0]({url,method,headers:{host}},response);return result;
}
test('화면·스크립트·콘텐츠·아이콘을 UTF-8로 제공한다',async()=>{
  for(const url of ['/','/index.html','/styles.css','/app.js','/model.js','/content.json','/icon.svg']){
    const result=await request(url);assert.equal(result.status,200,url);assert.ok(result.body.length);assert.match(result.headers['content-type'],/charset=utf-8/u);
  }
  assert.equal(JSON.parse((await request('/content.json')).body).demo,true);
});
test('같은 출처의 자원만 허용하고 캐시·프레임 삽입을 제한한다',async()=>{
  const {headers}=await request('/');assert.equal(headers['cache-control'],'no-store');assert.equal(headers['x-content-type-options'],'nosniff');
  assert.match(headers['content-security-policy'],/connect-src 'self'/u);assert.match(headers['content-security-policy'],/frame-ancestors 'none'/u);assert.match(headers['content-security-policy'],/form-action 'none'/u);
});
test('문서·비밀 파일·다른 프로젝트·잘못된 경로를 노출하지 않는다',async()=>{
  for(const url of ['/README.md','/.env','/.git/config','/package.json','/tests/model.test.mjs','/../personal_task/app.js','/%2e%2e%2fREADME.md'])assert.equal((await request(url)).status,404,url);
  assert.equal((await request('/%ZZ')).status,400);
});
test('다른 호스트와 쓰기 요청을 거부하고 HEAD 본문을 비운다',async()=>{
  assert.equal((await request('/',{host:'evil.example'})).status,403);assert.equal((await request('/',{host:'localhost:5183'})).status,200);
  assert.equal((await request('/',{method:'POST'})).status,405);assert.equal((await request('/',{method:'HEAD'})).body,'');
});
