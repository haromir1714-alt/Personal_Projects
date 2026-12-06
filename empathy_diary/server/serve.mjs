import http from 'node:http';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {configuration,loadProjectEnv} from './config.mjs';
import {createOllamaClient,OllamaError} from './ollama.mjs';
import {diaryText} from '../public/model.js';

const publicRoot=fileURLToPath(new URL('../public/',import.meta.url));
const assets=new Map([['/',['index.html','text/html']],['/index.html',['index.html','text/html']],['/styles.css',['styles.css','text/css']],['/app.js',['app.js','text/javascript']],['/model.js',['model.js','text/javascript']],['/icon.svg',['icon.svg','image/svg+xml']]]);
function json(response,status,value){response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(value));}
async function readBody(request){
  let size=0;const chunks=[];
  const input=typeof request.iterator==='function'?request.iterator({destroyOnReturn:false}):request;
  for await(const chunk of input){size+=chunk.length;if(size>32768){request.resume?.();throw new OllamaError('BODY_TOO_LARGE','일기 요청이 너무 큽니다.',413);}chunks.push(chunk);}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}
  catch{throw new OllamaError('INVALID_INPUT','요청 JSON 형식이 올바르지 않습니다.',400);}
}
export function createRequestHandler({client,getPort}){
  let busy=false;
  return async function handle(request,response){
    response.setHeader('Cache-Control','no-store');response.setHeader('X-Content-Type-Options','nosniff');response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const port=getPort(),hosts=[`127.0.0.1:${port}`,`localhost:${port}`];
    if(!hosts.includes(request.headers.host)){json(response,403,{error:'허용하지 않는 호스트입니다.'});return;}
    let pathname;
    try{pathname=decodeURIComponent(new URL(request.url,'http://127.0.0.1').pathname);}catch{json(response,400,{error:'잘못된 경로입니다.'});return;}
    if(pathname==='/api/status'){
      if(request.method!=='GET'){json(response,405,{error:'GET 요청만 지원합니다.'});return;}
      try{json(response,200,await client.status());}catch{json(response,503,{error:'연결 상태를 확인하지 못했습니다.'});}return;
    }
    if(pathname==='/api/analyze'){
      if(request.method!=='POST'){json(response,405,{error:'POST 요청만 지원합니다.'});return;}
      const origin='http://'+request.headers.host;
      if(request.headers.origin!==origin||request.headers['x-diary-client']!=='1'||request.headers['content-type']?.split(';')[0].trim()!=='application/json'){
        json(response,403,{error:'앱 화면에서 분석을 요청해 주세요.'});return;
      }
      if(busy){json(response,409,{error:'다른 분석이 진행 중입니다. 잠시 후 다시 시도해 주세요.'});return;}
      busy=true;const controller=new AbortController();
      const cancel=()=>{if(!response.writableEnded)controller.abort();};
      request.once('aborted',cancel);response.once('close',cancel);
      try{
        const body=await readBody(request);
        let input;try{input=diaryText(body?.text);}catch(error){throw new OllamaError('INVALID_INPUT',error.message,400);}
        const result=await client.analyze(input,{signal:controller.signal});
        if(!controller.signal.aborted)json(response,200,result);
      }catch(error){
        if(!response.destroyed&&!controller.signal.aborted)json(response,error instanceof OllamaError?error.status:500,{code:error instanceof OllamaError?error.code:'INTERNAL_ERROR',error:error instanceof OllamaError?error.message:'분석을 완료하지 못했습니다. 일기를 보관했으니 다시 시도해 주세요.'});
      }finally{request.removeListener('aborted',cancel);response.removeListener('close',cancel);busy=false;}
      return;
    }
    if(!['GET','HEAD'].includes(request.method)){response.writeHead(405,{Allow:'GET, HEAD'}).end('Method not allowed');return;}
    const asset=assets.get(pathname);if(!asset){response.writeHead(404).end('Not found');return;}
    try{const bytes=await readFile(path.join(publicRoot,asset[0]));response.writeHead(200,{'Content-Type':asset[1]+'; charset=utf-8'}).end(request.method==='HEAD'?undefined:bytes);}
    catch{response.writeHead(500).end('Unable to read application file');}
  };
}
export function createAppServer({config=configuration(),client=createOllamaClient(config)}={}){
  const server=http.createServer();
  server.on('request',createRequestHandler({client,getPort:()=>server.address()?.port??config.port}));
  server.requestTimeout=15000;server.headersTimeout=10000;
  return server;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    loadProjectEnv();const config=configuration(),server=createAppServer({config});
    server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`Port ${config.port} is already in use. Stop the other server or set DIARY_PORT.`:`Server error: ${error.code??'unknown'}`);process.exitCode=1;});
    server.listen(config.port,'127.0.0.1',()=>console.log(`Empathy Diary: http://127.0.0.1:${config.port}\nModel: ${config.model}\nPress Ctrl+C to stop.`));
    for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{server.close();server.closeAllConnections();});
  }catch(error){console.error(error.message);process.exitCode=1;}
}
