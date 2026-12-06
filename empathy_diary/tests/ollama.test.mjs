import test from 'node:test';
import assert from 'node:assert/strict';
import {configuration,DEFAULT_MODEL} from '../server/config.mjs';
import {createOllamaClient} from '../server/ollama.mjs';
import {analysis,modelDetail} from './fixtures.mjs';

const config=()=>configuration({});
function fixtureFetch(overrides={}){
  const calls=[];
  const fetchImpl=async(url,options)=>{
    const endpoint=new URL(url).pathname;calls.push({url,options,body:options.body?JSON.parse(options.body):null});
    if(overrides[endpoint])return overrides[endpoint](options);
    const value=endpoint==='/api/tags'?{models:[{name:DEFAULT_MODEL}]}:endpoint==='/api/show'?modelDetail():{done:true,done_reason:'stop',message:{role:'assistant',content:JSON.stringify(analysis())}};
    return Response.json(value);
  };return {fetchImpl,calls};
}
test('로컬 IPv4 주소만 허용하고 클라우드 모델 이름을 거부한다',()=>{
  assert.equal(config().baseURL,'http://127.0.0.1:11434');
  for(const url of ['https://ollama.com','http://192.168.0.2:11434','http://localhost:11434','http://127.0.0.1/path','http://user:pass@127.0.0.1','http://127.0.0.1?x=1'])assert.throws(()=>configuration({OLLAMA_BASE_URL:url}));
  for(const model of ['qwen:cloud','remote-cloud:latest','../bad model'])assert.throws(()=>configuration({DIARY_MODEL:model}));
});
test('포트와 분석 제한 시간을 검증한다',()=>{
  for(const port of ['80','no','70000'])assert.throws(()=>configuration({DIARY_PORT:port}));
  for(const timeout of ['0','300001','invalid'])assert.throws(()=>configuration({DIARY_TIMEOUT_MS:timeout}));
});
test('분석 전 모델 목록과 상세 정보에서 로컬 모델임을 확인한다',async()=>{
  const fixture=fixtureFetch(),client=createOllamaClient(config(),fixture);assert.equal((await client.status()).ready,true);
  const result=await client.analyze('코드를 완성해서 기쁘다.');assert.deepEqual(result.analysis,analysis());
  const call=fixture.calls.find(item=>item.url.endsWith('/api/chat'));
  assert.equal(call.options.redirect,'error');assert.equal(call.body.stream,false);assert.equal(call.body.think,false);
  assert.equal(call.body.messages[1].content,'코드를 완성해서 기쁘다.');assert.equal(call.body.messages.length,2);
  assert.equal(call.body.format.properties.emotion.enum.includes('joy'),true);assert.equal(Object.hasOwn(call.body,'tools'),false);
});
test('Ollama가 없어도 상태에 본문이나 내부 예외를 노출하지 않는다',async()=>{
  const client=createOllamaClient(config(),{fetchImpl:async()=>{throw new Error('private diagnostic body');}});
  const status=await client.status();assert.equal(status.ready,false);assert.equal(status.code,'CONNECTION_FAILED');assert.equal(JSON.stringify(status).includes('private diagnostic'),false);
});
test('없는 모델이면 분석 본문을 전송하지 않는다',async()=>{
  const fixture=fixtureFetch({'/api/tags':()=>Response.json({models:[]})}),client=createOllamaClient(config(),fixture);
  await assert.rejects(client.analyze('비공개 일기'),error=>error.code==='MODEL_NOT_FOUND');assert.equal(fixture.calls.length,1);
});
test('목록의 원격 모델을 차단하며 일기를 전송하지 않는다',async()=>{
  const fixture=fixtureFetch({'/api/tags':()=>Response.json({models:[{name:DEFAULT_MODEL,remote_host:'https://ollama.com'}]})});
  await assert.rejects(createOllamaClient(config(),fixture).analyze('비공개 일기'),error=>error.code==='REMOTE_MODEL_BLOCKED');assert.equal(fixture.calls.length,1);
});
test('별칭 이름의 원격 모델도 상세 정보에서 차단한다',async()=>{
  const fixture=fixtureFetch({'/api/show':()=>Response.json({...modelDetail(),remote_model:'upstream'})});
  await assert.rejects(createOllamaClient(config(),fixture).analyze('비공개 일기'),error=>error.code==='REMOTE_MODEL_BLOCKED');assert.equal(fixture.calls.some(call=>call.url.endsWith('/api/chat')),false);
});
test('임베딩 모델을 감정 분석 모델로 사용하지 않는다',async()=>{
  const fixture=fixtureFetch({'/api/show':()=>Response.json({details:{format:'gguf'},capabilities:['embedding']})});
  await assert.rejects(createOllamaClient(config(),fixture).analyze('일기'),error=>error.code==='UNSUPPORTED_MODEL');
});
test('잘못된 모델 목록과 AI 응답을 거부한다',async()=>{
  let fixture=fixtureFetch({'/api/tags':()=>Response.json({other:[]})});
  await assert.rejects(createOllamaClient(config(),fixture).analyze('일기'),error=>error.code==='INVALID_RESPONSE');
  for(const content of ['not-json',JSON.stringify({...analysis(),emotion:'unknown'}),JSON.stringify({...analysis(),message:''})]){
    fixture=fixtureFetch({'/api/chat':()=>Response.json({done:true,message:{role:'assistant',content}})});
    await assert.rejects(createOllamaClient(config(),fixture).analyze('일기'),error=>error.code==='INVALID_ANALYSIS');
  }
});
test('잘린 출력과 원격 응답을 성공으로 표시하지 않는다',async()=>{
  for(const extra of [{done:false},{done_reason:'length'},{remote_host:'https://ollama.com'}]){
    const fixture=fixtureFetch({'/api/chat':()=>Response.json({done:true,message:{role:'assistant',content:JSON.stringify(analysis())},...extra})});
    await assert.rejects(createOllamaClient(config(),fixture).analyze('일기'));
  }
});
test('오류 응답의 내용은 사용자에게 그대로 전달하지 않는다',async()=>{
  const fixture=fixtureFetch({'/api/chat':()=>new Response('private diagnostic',{status:500})});
  await assert.rejects(createOllamaClient(config(),fixture).analyze('일기'),error=>error.code==='OLLAMA_ERROR'&&!error.message.includes('private diagnostic'));
});
test('응답 크기를 제한한다',async()=>{
  const fixture=fixtureFetch({'/api/chat':()=>new Response('x',{headers:{'content-length':String(1024*1024+1)}})});
  await assert.rejects(createOllamaClient(config(),fixture).analyze('일기'),error=>error.code==='RESPONSE_TOO_LARGE');
});
test('연결 시간 초과와 사용자 취소를 구분한다',async()=>{
  const fetchImpl=async(_url,{signal})=>{await new Promise((resolve,reject)=>{if(signal.aborted)reject(signal.reason);else signal.addEventListener('abort',()=>reject(signal.reason),{once:true});});};
  const client=createOllamaClient({...config(),timeout:10},{fetchImpl:async(url,options)=>url.endsWith('/api/chat')?fetchImpl(url,options):url.endsWith('/api/tags')?Response.json({models:[{name:DEFAULT_MODEL}]}):Response.json(modelDetail())});
  const keepAlive=setInterval(()=>{},50);
  try{await assert.rejects(client.analyze('일기'),error=>error.code==='TIMEOUT');const controller=new AbortController();controller.abort();await assert.rejects(client.analyze('일기',{signal:controller.signal}),error=>error.code==='CANCELLED');}
  finally{clearInterval(keepAlive);}
});
