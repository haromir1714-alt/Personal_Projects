import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const files=new Map([['/',['index.html','text/html']],['/index.html',['index.html','text/html']],['/styles.css',['styles.css','text/css']],['/app.js',['app.js','text/javascript']],['/model.js',['model.js','text/javascript']],['/api.js',['api.js','text/javascript']],['/locations.js',['locations.js','text/javascript']],['/icon.svg',['icon.svg','image/svg+xml']]]);
export function createAppServer() {
  const server=http.createServer(async(request,response)=>{
    const port=server.address()?.port;
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('Cache-Control','no-store');
    response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src https://api.open-meteo.com https://geocoding-api.open-meteo.com https://hacker-news.firebaseio.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    if(![`127.0.0.1:${port}`,`localhost:${port}`].includes(request.headers.host)){response.writeHead(403).end('Forbidden');return;}
    if(!['GET','HEAD'].includes(request.method)){response.writeHead(405,{Allow:'GET, HEAD'}).end('Method not allowed');return;}
    let asset;try{asset=files.get(decodeURIComponent(new URL(request.url,'http://127.0.0.1').pathname));}catch{response.writeHead(400).end('Bad request');return;}
    if(!asset){response.writeHead(404).end('Not found');return;}
    try {const bytes=await readFile(path.join(root,asset[0]));response.writeHead(200,{'Content-Type':asset[1]+'; charset=utf-8'});response.end(request.method==='HEAD'?undefined:bytes);}
    catch{response.writeHead(500).end('Unable to read application file');}
  });
  return server;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.START_PAGE_PORT??5182);
  if(!Number.isInteger(port)||port<1024||port>65535){console.error('START_PAGE_PORT must be an integer from 1024 to 65535.');process.exitCode=1;}
  else {const server=createAppServer();server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`Port ${port} is already in use. Stop the existing server or set START_PAGE_PORT.`:`Server error: ${error.code??error.message}`);process.exitCode=1;});server.listen(port,'127.0.0.1',()=>console.log(`Personal Start Page: http://127.0.0.1:${port}\nPress Ctrl+C to stop.`));for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close());}
}
