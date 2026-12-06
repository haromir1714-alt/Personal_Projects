import {loadEnvFile} from 'node:process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const DEFAULT_MODEL='qwen3:4b-instruct-2507-q4_K_M';
export function loadProjectEnv(){const file=fileURLToPath(new URL('../.env',import.meta.url));if(existsSync(file))loadEnvFile(file);}
export function configuration(env=process.env){
  const port=Number(env.DIARY_PORT??5184),timeout=Number(env.DIARY_TIMEOUT_MS??120000);
  if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('DIARY_PORT는 1024~65535의 정수여야 합니다.');
  if(!Number.isInteger(timeout)||timeout<1000||timeout>300000)throw new Error('DIARY_TIMEOUT_MS는 1000~300000의 정수여야 합니다.');
  const base=new URL(env.OLLAMA_BASE_URL??'http://127.0.0.1:11434');
  if(base.protocol!=='http:'||base.hostname!=='127.0.0.1'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw new Error('Ollama 주소는 http://127.0.0.1:포트 형식만 지원합니다.');
  const model=env.DIARY_MODEL??DEFAULT_MODEL;
  if(typeof model!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,159}$/u.test(model)||/cloud/iu.test(model))throw new Error('DIARY_MODEL에는 다운로드한 로컬 모델 이름을 지정해 주세요. cloud 모델은 지원하지 않습니다.');
  return {port,timeout,baseURL:base.origin,model};
}
