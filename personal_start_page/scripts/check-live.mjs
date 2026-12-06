import {createApiClient} from '../api.js';
import {DEFAULT_SETTINGS} from '../model.js';
const api=createApiClient();
let failed=false;
for(const [name,task] of [['날씨',()=>api.weather(DEFAULT_SETTINGS.location)],['도시 검색',()=>api.cities('목포')],['뉴스',()=>api.news()]]){
  try{const result=await task();console.log(`PASS ${name}: ${Array.isArray(result)?result.length+' cities':result.items?result.items.length+' stories':result.temperature+' C'}`);}
  catch(error){failed=true;console.error(`FAIL ${name}: ${error.cause?.code??error.message}`);}
}
if(failed)process.exitCode=1;
