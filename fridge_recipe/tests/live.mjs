import {readFile} from 'node:fs/promises';
import {loadProjectEnv,configuration} from '../server/config.mjs';
import {createAi} from '../server/ollama.mjs';
import {inspectImage} from '../public/image.js';
try{
  loadProjectEnv();const ai=createAi(configuration()),status=await ai.status();
  for(const kind of ['vision','text'])console.log(`${kind.toUpperCase()}_MODEL ${status[kind].ready?'READY':'NOT_READY'} ${status[kind].model}`);
  if(!status.text.ready)throw new Error(status.text.message);
  const result=await ai.recipes({ingredients:[{name:'달걀',quantity:'2개'},{name:'대파',quantity:'조금'}],options:{cuisine:'한식',difficulty:'쉬움',maxMinutes:30,servings:2}});
  console.log('LIVE_TEXT_OK recipes='+result.recipes.length);
  const imageFile=process.argv[2];
  if(imageFile){if(!status.vision.ready)throw new Error(status.vision.message);const bytes=await readFile(imageFile),info=inspectImage(bytes),recognized=await ai.recognize({mime:info.mime,base64:bytes.toString('base64')});console.log('LIVE_VISION_RESPONSE_OK ingredient_count='+recognized.ingredients.length);}
  else console.log('VISION_INFERENCE_NOT_TESTED: provide a JPEG/PNG path (1600px and 3MB max), or verify photo upload in the app.');
}catch(error){console.error('LIVE_CHECK_FAILED '+error.message);process.exitCode=1;}
