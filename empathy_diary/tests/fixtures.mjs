export const created='2026-01-01T12:00:00.000Z';
export const later='2026-01-02T12:00:00.000Z';
export const analysis=()=>({emotion:'joy',summary:'작은 목표를 달성한 하루였어요.',message:'차근차근 해낸 일이 뿌듯하게 느껴질 수 있겠어요. 오늘의 노력을 잠깐 돌아봐도 좋겠어요.',suggestion:'오늘 잘한 일 하나를 짧게 적어 볼까요?'});
export const entry=(overrides={})=>({id:'entry-1',text:'오늘 계획한 코드를 완성해서 기뻤다.',createdAt:created,updatedAt:created,analysis:null,analyzedAt:null,model:null,...overrides});
export function memoryStorage(initial=null){
  let value=initial;return {getItem:()=>value,setItem:(_key,next)=>{value=next;},value:()=>value};
}
export const modelDetail=()=>({capabilities:['completion'],details:{format:'gguf'},thinking:{values:[false]}});
