import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequestHandler} from '../server/serve.mjs';
import {OllamaError} from '../server/ollama.mjs';
import {analysis} from './fixtures.mjs';

const client=()=>({status:async()=>({ready:true,model:'test-model'}),analyze:async()=>({analysis:analysis(),model:'test-model'})});
function handler(api=client()){return createRequestHandler({client:api,getPort:()=>5184});}
async function request(handle,url,{method='GET',host='127.0.0.1:5184',origin='http://127.0.0.1:5184',marker='1',type='application/json',body}={}){
  const req=new EventEmitter();Object.assign(req,{url,method,headers:{host,origin,'x-diary-client':marker,'content-type':type},async *[Symbol.asyncIterator](){if(body!==undefined)yield Buffer.from(typeof body==='string'?body:JSON.stringify(body));}});
  const result={status:200,headers:{},body:''},res=new EventEmitter();
  Object.assign(res,{writableEnded:false,destroyed:false,setHeader(name,value){result.headers[name.toLowerCase()]=value;},writeHead(status,headers={}){result.status=status;for(const [name,value]of Object.entries(headers))this.setHeader(name,value);return this;},end(body){result.body=body===undefined?'':body.toString();this.writableEnded=true;return this;}});
  await handle(req,res);return result;
}
test('화면과 공개 자원만 제공한다',async()=>{
  const handle=handler();for(const url of ['/','/index.html','/styles.css','/app.js','/model.js','/icon.svg']){const result=await request(handle,url);assert.equal(result.status,200,url);assert.ok(result.body.length);}
});
test('로컬 접속만 허용하고 문서와 환경 파일을 공개하지 않는다',async()=>{
  const handle=handler();for(const url of ['/.env','/.env.example','/.git/config','/README.md','/server/config.mjs','/../marketing_portfolio/content.json','/%2e%2e%2f.env'])assert.equal((await request(handle,url)).status,404,url);
  assert.equal((await request(handle,'/%ZZ')).status,400);assert.equal((await request(handle,'/',{host:'evil.example'})).status,403);
});
test('캐시와 프레임 삽입을 제한하고 브라우저는 같은 출처에만 연결한다',async()=>{
  const result=await request(handler(),'/');assert.equal(result.headers['cache-control'],'no-store');assert.match(result.headers['content-security-policy'],/connect-src 'self'/u);assert.match(result.headers['content-security-policy'],/frame-ancestors 'none'/u);
  assert.equal((await request(handler(),'/',{method:'HEAD'})).body,'');
});
test('연결 상태와 정상 분석을 제공한다',async()=>{
  const handle=handler();assert.equal(JSON.parse((await request(handle,'/api/status')).body).ready,true);
  const result=await request(handle,'/api/analyze',{method:'POST',body:{text:'오늘은 기쁜 하루였다.'}});
  assert.equal(result.status,200);assert.equal(JSON.parse(result.body).analysis.emotion,'joy');
});
test('다른 출처·헤더 누락·다른 콘텐츠 유형의 분석 요청을 거부한다',async()=>{
  let calls=0;const api=client();api.analyze=async()=>{calls++;};const handle=handler(api);
  for(const options of [{origin:'http://evil.example'},{origin:undefined},{marker:undefined},{type:'text/plain'}]){
    // 기본 매개변수를 덮어쓰기 위해 헤더 누락은 빈 문자열로 표현한다.
    const converted=Object.fromEntries(Object.entries(options).map(([key,value])=>[key,value??'']));
    assert.equal((await request(handle,'/api/analyze',{method:'POST',body:{text:'일기'},...converted})).status,403);
  }
  assert.equal(calls,0);
});
test('잘못된 입력·큰 요청·지원하지 않는 메서드를 거부한다',async()=>{
  const handle=handler();for(const body of [{text:''},{text:'x'.repeat(4001)},'{bad'])assert.equal((await request(handle,'/api/analyze',{method:'POST',body})).status,400);
  assert.equal((await request(handle,'/api/analyze',{method:'POST',body:'x'.repeat(32769)})).status,413);
  assert.equal((await request(handle,'/api/analyze')).status,405);assert.equal((await request(handle,'/api/status',{method:'POST'})).status,405);
});
test('동시 분석을 제한하고 완료 후 다시 사용할 수 있다',async()=>{
  let release;const api=client();api.analyze=()=>new Promise(resolve=>{release=resolve;});const handle=handler(api);
  const first=request(handle,'/api/analyze',{method:'POST',body:{text:'일기'}});
  while(!release)await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await request(handle,'/api/analyze',{method:'POST',body:{text:'두 번째'}})).status,409);
  release({analysis:analysis(),model:'test-model'});assert.equal((await first).status,200);
  api.analyze=async()=>({analysis:analysis(),model:'test-model'});assert.equal((await request(handle,'/api/analyze',{method:'POST',body:{text:'재시도'}})).status,200);
});
test('제공자 오류와 내부 오류의 민감한 본문을 구분한다',async()=>{
  const api=client();api.analyze=async()=>{throw new OllamaError('TIMEOUT','시간이 초과되었습니다.',504);};
  let result=await request(handler(api),'/api/analyze',{method:'POST',body:{text:'비공개 본문'}});assert.equal(result.status,504);assert.equal(JSON.parse(result.body).code,'TIMEOUT');
  api.analyze=async()=>{throw new Error('비공개 본문 secret');};result=await request(handler(api),'/api/analyze',{method:'POST',body:{text:'비공개 본문'}});
  assert.equal(result.status,500);assert.equal(result.body.includes('비공개 본문'),false);assert.equal(result.body.includes('secret'),false);
});
