import test from 'node:test';
import assert from 'node:assert/strict';
import {createAppServer} from '../scripts/serve.mjs';
async function request(url,{method='GET',host='127.0.0.1:5182'}={}){
  const server=createAppServer();server.address=()=>({port:5182});const result={status:200,headers:{},body:''};
  const response={setHeader(name,value){result.headers[name.toLowerCase()]=value;},writeHead(status,headers={}){result.status=status;for(const[name,value]of Object.entries(headers))this.setHeader(name,value);return this;},end(body){result.body=body===undefined?'':body.toString();return this;}};
  await server.listeners('request')[0]({url,method,headers:{host}},response);return result;
}
test('화면과 정적 파일을 제공한다',async()=>{
  for(const url of ['/','/styles.css','/app.js','/model.js','/api.js','/locations.js','/icon.svg']){const result=await request(url);assert.equal(result.status,200);assert.ok(result.body.length>0);}
});
test('허용한 외부 API만 CSP로 연결하고 iframe 삽입을 차단한다',async()=>{
  const {headers}=await request('/');assert.equal(headers['x-content-type-options'],'nosniff');assert.match(headers['content-security-policy'],/connect-src https:\/\/api.open-meteo.com https:\/\/geocoding-api.open-meteo.com https:\/\/hacker-news.firebaseio.com/u);assert.match(headers['content-security-policy'],/frame-ancestors 'none'/u);
});
test('작업 공간과 앱 주소 설정 없이 시계·날씨·뉴스를 제공한다',async()=>{
  const {body}=await request('/');
  for(const id of ['clock-heading','weather-heading','news-heading'])assert.ok(body.includes('id="'+id+'"'));
  for(const marker of ['workspace-card','workspace-heading','task-link','task-url','bookmarks'])assert.equal(body.includes(marker),false,marker);
});
test('문서·비밀 파일·다른 프로젝트·경로 탐색을 차단한다',async()=>{
  for(const url of ['/README.md','/.env','/.git/config','/package.json','/tests/fixtures.mjs','/../shopping_list/app.js','/%2e%2e%2fREADME.md','/proxy?url=http://localhost'])assert.equal((await request(url)).status,404,url);
  assert.equal((await request('/%ZZ')).status,400);
});
test('다른 호스트·쓰기 요청을 거부하고 HEAD 본문을 비운다',async()=>{
  assert.equal((await request('/',{host:'evil.example'})).status,403);assert.equal((await request('/',{method:'POST'})).status,405);assert.equal((await request('/',{method:'HEAD'})).body,'');
});
