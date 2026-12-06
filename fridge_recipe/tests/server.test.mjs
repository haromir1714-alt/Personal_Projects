import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createStore} from '../server/store.mjs';
import {createRequestHandler} from '../server/serve.mjs';
import {AiError} from '../server/ollama.mjs';
import {recipe,recognition,input,image} from './fixtures.mjs';
function setup(t){const store=createStore();t.after(()=>store.close());const ai={status:async()=>({vision:{ready:true},text:{ready:true}}),recognize:async()=>recognition(),recipes:async()=>({recipes:[recipe()],model:'test-model'})};return {store,ai,handle:createRequestHandler({store,ai,getPort:()=>5185})};}
async function request(handle,url,{method='GET',host='127.0.0.1:5185',origin='http://127.0.0.1:5185',marker='1',type='application/json',body}={}){
  const req=new EventEmitter();Object.assign(req,{url,method,headers:{host,origin,'x-fridge-client':marker,'content-type':type},async *[Symbol.asyncIterator](){if(body!==undefined)yield Buffer.from(typeof body==='string'?body:JSON.stringify(body));}});
  const result={status:200,headers:{},body:''},res=new EventEmitter();Object.assign(res,{writableEnded:false,destroyed:false,setHeader(name,value){result.headers[name.toLowerCase()]=value;},writeHead(status,headers={}){result.status=status;for(const [name,value]of Object.entries(headers))this.setHeader(name,value);return this;},end(body){result.body=body===undefined?'':body.toString();this.writableEnded=true;return this;}});
  await handle(req,res);return result;
}
test('화면과 정적 파일만 제공하고 DB·사진·환경 파일은 노출하지 않는다',async t=>{
  const {handle}=setup(t);for(const url of ['/','/styles.css','/app.js','/model.js','/image.js','/icon.svg'])assert.equal((await request(handle,url)).status,200);
  for(const url of ['/.env','/README.md','/server/store.mjs','/data/fridge.sqlite','/../empathy_diary/app.js','/%2e%2e%2f.env'])assert.equal((await request(handle,url)).status,404,url);
  assert.equal((await request(handle,'/%ZZ')).status,400);assert.equal((await request(handle,'/',{method:'HEAD'})).body,'');
});
test('호스트·출처·헤더·콘텐츠 유형을 검사한다',async t=>{
  const {handle}=setup(t);assert.equal((await request(handle,'/',{host:'evil.example'})).status,403);
  for(const change of [{origin:'http://evil.example'},{marker:''},{type:'text/plain'}])assert.equal((await request(handle,'/api/generate',{method:'POST',body:input(),...change})).status,403);
  const result=await request(handle,'/');assert.equal(result.headers['cache-control'],'no-store');assert.match(result.headers['content-security-policy'],/connect-src 'self'/u);
});
test('프로필·레시피 저장·요리 횟수·백업 API를 연결한다',async t=>{
  const {handle}=setup(t),created=JSON.parse((await request(handle,'/api/profiles',{method:'POST',body:{name:'주방'}})).body).profile;
  const saved=JSON.parse((await request(handle,'/api/save',{method:'POST',body:{profile:created.id,recipe:recipe()}})).body);
  assert.equal((await request(handle,'/api/cook',{method:'POST',body:{profile:created.id,id:saved.id,delta:1}})).status,200);
  assert.equal(JSON.parse((await request(handle,'/api/stats?profile='+created.id)).body).cooked,1);
  assert.equal(JSON.parse((await request(handle,'/api/backup?profile='+created.id)).body).recipes.length,1);
  assert.equal((await request(handle,'/api/delete',{method:'POST',body:{profile:created.id,id:saved.id}})).status,200);
});
test('잘못된 옵션·사진·프로필·JSON을 거부한다',async t=>{
  const {handle}=setup(t);for(const body of [{},'{bad',{...input(),options:{}}])assert.equal((await request(handle,'/api/generate',{method:'POST',body})).status,400);
  assert.equal((await request(handle,'/api/recognize',{method:'POST',body:{image:{mime:'image/png',base64:'bad'}}})).status,400);
  assert.equal((await request(handle,'/api/saved')).status,400);assert.equal((await request(handle,'/api/generate',{method:'DELETE'})).status,405);
  assert.equal((await request(handle,'/api/unknown')).status,404);
});
test('사진 인식과 레시피 생성은 검증한 입력으로 호출한다',async t=>{
  const {handle}=setup(t);assert.equal((await request(handle,'/api/recognize',{method:'POST',body:{image:image()}})).status,200);
  assert.equal((await request(handle,'/api/generate',{method:'POST',body:input()})).status,200);
});
test('동시 AI 요청을 제한하고 완료 후 잠금을 해제한다',async t=>{
  const {handle,ai}=setup(t);let release;ai.recipes=()=>new Promise(resolve=>{release=resolve;});
  const first=request(handle,'/api/generate',{method:'POST',body:input()});while(!release)await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await request(handle,'/api/recognize',{method:'POST',body:{image:image()}})).status,409);release({recipes:[recipe()]});assert.equal((await first).status,200);
  assert.equal((await request(handle,'/api/recognize',{method:'POST',body:{image:image()}})).status,200);
});
test('요청 크기를 제한하고 내부 오류 원문은 숨긴다',async t=>{
  const {handle,ai}=setup(t);assert.equal((await request(handle,'/api/save',{method:'POST',body:'x'.repeat(65537)})).status,413);
  ai.recipes=async()=>{throw new Error('private user ingredient');};const result=await request(handle,'/api/generate',{method:'POST',body:input()});assert.equal(result.status,500);assert.equal(result.body.includes('private'),false);
  ai.recipes=async()=>{throw new AiError('TIMEOUT','시간이 초과되었습니다.',504);};assert.equal((await request(handle,'/api/generate',{method:'POST',body:input()})).status,504);
});
