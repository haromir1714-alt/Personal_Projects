import {loadEnvFile} from 'node:process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
export function loadProjectEnv(){const file=fileURLToPath(new URL('../.env',import.meta.url));if(existsSync(file))loadEnvFile(file);}
export function configuration(env=process.env){
  const port=Number(env.FRIDGE_PORT??5185),timeout=Number(env.FRIDGE_TIMEOUT_MS??180000);
  if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('FRIDGE_PORT는 1024~65535의 정수여야 합니다.');
  if(!Number.isInteger(timeout)||timeout<1000||timeout>300000)throw new Error('FRIDGE_TIMEOUT_MS는 1000~300000의 정수여야 합니다.');
  const url=new URL(env.OLLAMA_BASE_URL??'http://127.0.0.1:11434');
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('Ollama 주소는 http://127.0.0.1:포트 형식만 지원합니다.');
  const models={vision:env.FRIDGE_VISION_MODEL??'qwen3-vl:4b',text:env.FRIDGE_TEXT_MODEL??'qwen3:4b-instruct-2507-q4_K_M'};
  for(const name of Object.values(models))if(typeof name!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,159}$/u.test(name)||/cloud/iu.test(name))throw new Error('다운로드한 로컬 모델 이름만 지정할 수 있습니다.');
  return {port,timeout,baseURL:url.origin,models};
}
