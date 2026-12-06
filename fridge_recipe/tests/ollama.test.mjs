import test from 'node:test';
import assert from 'node:assert/strict';
import {configuration} from '../server/config.mjs';
import {createAi} from '../server/ollama.mjs';
import {input,image,recipe,recognition,detail} from './fixtures.mjs';
const config=()=>configuration({});
function fixture(overrides={}){
  const calls=[],settings=config();
  const fetchImpl=async(url,options)=>{
    const endpoint=new URL(url).pathname,body=options.body?JSON.parse(options.body):null;calls.push({url,options,body});
    if(overrides[endpoint])return overrides[endpoint](body,options);
    const value=endpoint==='/api/tags'?{models:Object.values(settings.models).map(name=>({name}))}:endpoint==='/api/show'?detail(body.model===settings.models.vision):{done:true,done_reason:'stop',message:{role:'assistant',content:JSON.stringify(body.model===settings.models.vision?recognition():{recipes:[recipe()]})}};
    return Response.json(value);
  };return {calls,fetchImpl};
}
test('주소·클라우드 모델·포트·시간 설정을 검사한다',()=>{
  for(const value of [{OLLAMA_BASE_URL:'https://ollama.com'},{OLLAMA_BASE_URL:'http://192.168.0.1:11434'},{OLLAMA_BASE_URL:'http://127.0.0.1/path'},{FRIDGE_VISION_MODEL:'vision:cloud'},{FRIDGE_PORT:'80'},{FRIDGE_TIMEOUT_MS:'999'}])assert.throws(()=>configuration(value));
});
test('모델 상태에서 사진과 텍스트 능력을 각각 확인한다',async()=>{
  const source=fixture(),status=await createAi(config(),source).status();assert.equal(status.vision.ready,true);assert.equal(status.text.ready,true);assert.equal(source.calls.some(call=>call.url.endsWith('/api/chat')),false);
});
test('비전 모델에만 이미지와 구조화 스키마를 전달한다',async()=>{
  const source=fixture(),result=await createAi(config(),source).recognize(image());assert.equal(result.ingredients.length,2);
  const call=source.calls.find(item=>item.url.endsWith('/api/chat'));assert.deepEqual(call.body.messages[1].images,[image().base64]);assert.equal(call.body.stream,false);assert.equal(call.body.keep_alive,0);assert.equal(call.body.think,false);assert.equal(call.options.redirect,'error');assert.equal(Object.hasOwn(call.body,'tools'),false);
});
test('수정한 재료와 조건만 텍스트 모델로 보내고 사진은 제외한다',async()=>{
  const source=fixture(),result=await createAi(config(),source).recipes(input());assert.equal(result.recipes[0].title,recipe().title);
  const call=source.calls.find(item=>item.url.endsWith('/api/chat'));assert.deepEqual(JSON.parse(call.body.messages[1].content),input());assert.equal(Object.hasOwn(call.body.messages[1],'images'),false);
});
test('원격 모델 목록과 별칭을 본문 전송 전에 차단한다',async()=>{
  for(const overrides of [{'/api/tags':()=>Response.json({models:[{name:config().models.vision,remote_host:'https://ollama.com'}]})},{'/api/show':()=>Response.json({...detail(),remote_model:'remote'})}]){
    const source=fixture(overrides);await assert.rejects(createAi(config(),source).recognize(image()),error=>error.code==='REMOTE_BLOCKED');assert.equal(source.calls.some(call=>call.url.endsWith('/api/chat')),false);
  }
});
test('없는 모델과 비전 기능 없는 모델을 구분한다',async()=>{
  let source=fixture({'/api/tags':()=>Response.json({models:[]})});await assert.rejects(createAi(config(),source).recognize(image()),error=>error.code==='MODEL_MISSING');
  source=fixture({'/api/show':()=>Response.json(detail(false))});await assert.rejects(createAi(config(),source).recognize(image()),error=>error.code==='UNSUPPORTED_MODEL');
});
test('빈 재료 인식은 허용하고 잘못된 인식 결과는 거부한다',async()=>{
  const reply=value=>()=>Response.json({done:true,message:{role:'assistant',content:JSON.stringify(value)}});
  let source=fixture({'/api/chat':reply({ingredients:[],note:'재료가 보이지 않습니다.'})});assert.equal((await createAi(config(),source).recognize(image())).ingredients.length,0);
  source=fixture({'/api/chat':reply({ingredients:[{}],note:'bad'})});await assert.rejects(createAi(config(),source).recognize(image()),error=>error.code==='INVALID_RECOGNITION');
});
test('시간 조건 위반과 잘못된 생성 JSON을 성공으로 표시하지 않는다',async()=>{
  let source=fixture({'/api/chat':()=>Response.json({done:true,message:{role:'assistant',content:JSON.stringify({recipes:[{...recipe(),minutes:60}]})}})});await assert.rejects(createAi(config(),source).recipes(input()),error=>error.code==='INVALID_RECIPE');
  source=fixture({'/api/chat':()=>Response.json({done:true,message:{role:'assistant',content:'not-json'}})});await assert.rejects(createAi(config(),source).recipes(input()),error=>error.code==='INVALID_RESPONSE');
});
test('응답의 원격 연결과 잘린 출력을 거부한다',async()=>{
  for(const extra of [{remote_host:'https://ollama.com'},{done:false},{done_reason:'length'}]){
    const source=fixture({'/api/chat':()=>Response.json({done:true,message:{role:'assistant',content:JSON.stringify({recipes:[recipe()]})},...extra})});await assert.rejects(createAi(config(),source).recipes(input()));
  }
});
test('과도한 응답 크기와 제공자의 원문 오류를 제한한다',async()=>{
  let source=fixture({'/api/chat':()=>new Response('x',{headers:{'content-length':'1048577'}})});await assert.rejects(createAi(config(),source).recipes(input()),error=>error.code==='LARGE_RESPONSE');
  source=fixture({'/api/chat':()=>new Response('private ingredient and diagnostic',{status:500})});await assert.rejects(createAi(config(),source).recipes(input()),error=>!error.message.includes('private'));
});
test('Ollama 연결 실패는 사용자 상태로 표시한다',async()=>{
  const status=await createAi(config(),{fetchImpl:async()=>{throw new Error('private diagnostic');}}).status();assert.equal(status.vision.ready,false);assert.equal(status.text.ready,false);assert.equal(JSON.stringify(status).includes('private'),false);
});
test('시간 초과와 요청 취소를 구분한다',async()=>{
  const source=fixture(),original=source.fetchImpl;
  source.fetchImpl=async(url,opts)=>url.endsWith('/api/chat')?new Promise((resolve,reject)=>{if(opts.signal.aborted)reject(opts.signal.reason);else opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true});}):original(url,opts);
  const ai=createAi({...config(),timeout:10},source),keepAlive=setInterval(()=>{},50);
  try{await assert.rejects(ai.recipes(input()),error=>error.code==='TIMEOUT');const controller=new AbortController();controller.abort();await assert.rejects(ai.recipes(input(),{signal:controller.signal}),error=>error.code==='CANCELLED');}
  finally{clearInterval(keepAlive);}
});
