export const PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
export const image=()=>({mime:'image/png',base64:PNG});
export const input=()=>({ingredients:[{name:'달걀',quantity:'2개'},{name:'대파',quantity:'조금'}],options:{cuisine:'한식',difficulty:'쉬움',maxMinutes:30,servings:2}});
export const recipe=()=>({title:'달걀 대파 볶음',description:'간단하게 만드는 따뜻한 한 끼 예시입니다.',cuisine:'한식',difficulty:'쉬움',minutes:15,servings:2,kcalPerServing:220,ingredients:[{name:'달걀',quantity:'2개',available:true},{name:'대파',quantity:'조금',available:true},{name:'식용유',quantity:'1작은술',available:false}],steps:['재료를 확인하고 씻은 대파를 썰어 준비합니다.','팬에 식용유를 두르고 달걀과 대파를 충분히 익힙니다.'],tips:['취향에 맞게 간을 조절합니다.']});
export const recognition=()=>({ingredients:[{name:'달걀',quantity:'확인 필요'},{name:'대파',quantity:'확인 필요'}],note:'테스트용 합성 응답입니다. 실제 인식 결과가 아닙니다.'});
export const detail=(vision=true)=>({capabilities:vision?['completion','vision']:['completion'],details:{format:'gguf'},thinking:{values:[false]}});
