import {loadProjectEnv,configuration} from '../server/config.mjs';
import {createOllamaClient} from '../server/ollama.mjs';
// 합성 문장으로 실제 로컬 모델 연결을 검사한다. 사용자의 저장 일기를 읽지 않는다.
try{
  loadProjectEnv();const client=createOllamaClient(configuration()),status=await client.status();
  if(!status.ready)throw new Error(status.message);
  console.log('LOCAL_MODEL_READY '+status.model);
  const result=await client.analyze('오늘 계획했던 작은 코딩 연습을 마쳐서 뿌듯했다.');
  console.log('LIVE_ANALYSIS_OK emotion='+result.analysis.emotion);
}catch(error){console.error('LIVE_CHECK_FAILED '+error.message);process.exitCode=1;}
