import http from 'node:http';
import path from 'node:path';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createStore,StoreError} from './store.mjs';
import {configuration,loadProjectEnv} from './config.mjs';
import {createAi,AiError} from './ollama.mjs';
import {ingredients,options,identifier,profileName,recipe,backup} from '../public/model.js';
import {imageInput} from './images.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const assets=new Map([['/',['index.html','text/html']],['/index.html',['index.html','text/html']],['/styles.css',['styles.css','text/css']],['/app.js',['app.js','text/javascript']],['/model.js',['model.js','text/javascript']],['/image.js',['image.js','text/javascript']],['/icon.svg',['icon.svg','image/svg+xml']]]);
const send=(response,status,value)=>response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(value));
async function bodyJson(request,maximum){
  let size=0;const chunks=[],input=typeof request.iterator==='function'?request.iterator({destroyOnReturn:false}):request;
  for await(const chunk of input){size+=chunk.length;if(size>maximum){request.resume?.();throw new StoreError('요청 크기를 초과했습니다.',413);}chunks.push(chunk);}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{throw new StoreError('요청 JSON 형식이 올바르지 않습니다.');}
}
export function createRequestHandler({store,ai,getPort}){
  let aiBusy=false;
  return async(request,response)=>{
    response.setHeader('Cache-Control','no-store');response.setHeader('X-Content-Type-Options','nosniff');response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    if(![`127.0.0.1:${getPort()}`,`localhost:${getPort()}`].includes(request.headers.host)){send(response,403,{error:'허용하지 않는 호스트입니다.'});return;}
    let url,pathname;try{url=new URL(request.url,'http://127.0.0.1');pathname=decodeURIComponent(url.pathname);}catch{send(response,400,{error:'잘못된 경로입니다.'});return;}
    if(!pathname.startsWith('/api/')){
      if(!['GET','HEAD'].includes(request.method)){response.writeHead(405).end();return;}
      const asset=assets.get(pathname);if(!asset){response.writeHead(404).end('Not found');return;}
      try{const content=await readFile(path.join(root,'public',asset[0]));response.writeHead(200,{'Content-Type':asset[1]+'; charset=utf-8'}).end(request.method==='HEAD'?undefined:content);}catch{response.writeHead(500).end('Unable to read application file');}return;
    }
    if(!['GET','POST'].includes(request.method)){send(response,405,{error:'지원하지 않는 요청 방식입니다.'});return;}
    if(request.method==='POST'&&(request.headers.origin!=='http://'+request.headers.host||request.headers['x-fridge-client']!=='1'||request.headers['content-type']?.split(';')[0].trim()!=='application/json')){send(response,403,{error:'앱 화면에서 요청해 주세요.'});return;}
    const isAi=request.method==='POST'&&['/api/recognize','/api/generate'].includes(pathname);
    if(isAi&&aiBusy){send(response,409,{error:'다른 AI 요청이 진행 중입니다.'});return;}
    const controller=new AbortController(),cancel=()=>{if(!response.writableEnded)controller.abort();};
    if(isAi){aiBusy=true;request.once('aborted',cancel);response.once('close',cancel);}
    try{
      let result;
      const validate=fn=>{try{return fn();}catch(error){throw new StoreError(error.message);}};
      if(request.method==='GET'){
        if(pathname==='/api/status')result=await ai.status();
        else if(pathname==='/api/profiles')result={profiles:store.profiles()};
        else if(pathname==='/api/saved')result={recipes:store.list(validate(()=>identifier(url.searchParams.get('profile'))))};
        else if(pathname==='/api/stats')result=store.stats(validate(()=>identifier(url.searchParams.get('profile'))));
        else if(pathname==='/api/backup')result=store.export(validate(()=>identifier(url.searchParams.get('profile'))));
        else throw new StoreError('API를 찾지 못했습니다.',404);
      }else{
        const value=await bodyJson(request,pathname==='/api/import'?8*1024*1024:pathname==='/api/recognize'?4*1024*1024+2048:65536);
        if(pathname==='/api/recognize'){const image=validate(()=>imageInput(value?.image));result=await ai.recognize(image,{signal:controller.signal});}
        else if(pathname==='/api/generate'){const input=validate(()=>({ingredients:ingredients(value?.ingredients),options:options(value?.options)}));result=await ai.recipes(input,{signal:controller.signal});}
        else if(pathname==='/api/profiles')result={profile:store.createProfile(validate(()=>profileName(value?.name)))};
        else if(pathname==='/api/save')result=store.save(validate(()=>identifier(value?.profile)),validate(()=>recipe(value?.recipe)));
        else if(pathname==='/api/delete'){store.remove(validate(()=>identifier(value?.profile)),validate(()=>identifier(value?.id)));result={ok:true};}
        else if(pathname==='/api/cook'){store.cook(validate(()=>identifier(value?.profile)),validate(()=>identifier(value?.id)),value?.delta);result={ok:true};}
        else if(pathname==='/api/import')result=store.import(validate(()=>identifier(value?.profile)),validate(()=>backup(value?.backup)));
        else throw new StoreError('API를 찾지 못했습니다.',404);
      }
      if(!controller.signal.aborted)send(response,200,result);
    }catch(error){if(!response.destroyed&&!controller.signal.aborted)send(response,error instanceof AiError||error instanceof StoreError?error.status:500,{error:error instanceof AiError||error instanceof StoreError?error.message:'요청을 처리하지 못했습니다. 기존 자료를 보존하고 다시 시도해 주세요.',code:error instanceof AiError?error.code:'REQUEST_FAILED'});}
    finally{if(isAi){request.removeListener('aborted',cancel);response.removeListener('close',cancel);aiBusy=false;}}
  };
}
export function createAppServer({config=configuration(),store,ai=createAi(config)}){
  const server=http.createServer();server.on('request',createRequestHandler({store,ai,getPort:()=>server.address()?.port??config.port}));server.requestTimeout=30000;server.headersTimeout=15000;return server;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{loadProjectEnv();const config=configuration();await mkdir(path.join(root,'data'),{recursive:true});const store=createStore(path.join(root,'data','fridge.sqlite')),server=createAppServer({config,store});
    server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`Port ${config.port} is already in use. Stop the existing app or set FRIDGE_PORT.`:'Server failed: '+(error.code??'unknown'));store.close();process.exitCode=1;});
    server.listen(config.port,'127.0.0.1',()=>console.log(`Fridge Recipe: http://127.0.0.1:${config.port}\nPress Ctrl+C to stop.`));
    for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{server.close(()=>store.close());server.closeAllConnections();});
  }catch{console.error('Unable to start. Check Node.js version, .env settings and data directory. Existing data has not been reset.');process.exitCode=1;}
}
