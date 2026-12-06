export const CUISINES=['상관없음','한식','중식','일식','양식','기타'];
export const DIFFICULTIES=['상관없음','쉬움','보통','어려움'];
export const MAX_IMAGE_BYTES=3*1024*1024;
export const MAX_BACKUP_BYTES=8*1024*1024;
export function text(value,max=100){
  if(typeof value!=='string')throw new Error('텍스트 형식이 올바르지 않습니다.');
  const result=value.normalize('NFC').trim();
  if(!result||result.length>max||/[\u0000-\u001f\u007f]/u.test(result))throw new Error('내용의 길이나 형식이 올바르지 않습니다.');
  return result;
}
function integer(value,min,max){if(!Number.isInteger(value)||value<min||value>max)throw new Error('숫자 범위가 올바르지 않습니다.');return value;}
export function profileName(value){return text(value,40);}
export function identifier(value){const result=text(value,80);if(!/^[a-zA-Z0-9-]+$/u.test(result))throw new Error('식별자가 올바르지 않습니다.');return result;}
export function ingredients(value,{allowEmpty=false}={}){
  if(!Array.isArray(value)||value.length>30||(!allowEmpty&&!value.length))throw new Error('재료를 1~30개 입력해 주세요.');
  const names=new Set();
  return value.map(item=>{
    if(!item)throw new Error('재료 형식이 올바르지 않습니다.');
    const name=text(item.name,60),key=name.toLocaleLowerCase('ko-KR');
    if(names.has(key))throw new Error('같은 이름의 재료가 중복되어 있습니다.');names.add(key);
    return {name,quantity:text(item.quantity,60)};
  });
}
export function recognition(value){
  if(!value||typeof value!=='object')throw new Error('재료 인식 결과 형식이 올바르지 않습니다.');
  return {ingredients:ingredients(value.ingredients,{allowEmpty:true}),note:text(value.note,400)};
}
export function options(value){
  if(!value||!CUISINES.includes(value.cuisine)||!DIFFICULTIES.includes(value.difficulty))throw new Error('요리 종류와 난이도를 확인해 주세요.');
  return {cuisine:value.cuisine,difficulty:value.difficulty,maxMinutes:integer(value.maxMinutes,5,120),servings:integer(value.servings,1,6)};
}
export function recipe(value){
  if(!value||!CUISINES.slice(1).includes(value.cuisine)||!DIFFICULTIES.slice(1).includes(value.difficulty))throw new Error('레시피 분류 형식이 올바르지 않습니다.');
  if(!Array.isArray(value.ingredients)||value.ingredients.length<1||value.ingredients.length>30||!Array.isArray(value.steps)||value.steps.length<1||value.steps.length>12||!Array.isArray(value.tips)||value.tips.length>4)throw new Error('레시피 내용 형식이 올바르지 않습니다.');
  const seen=new Set();
  return {title:text(value.title,100),description:text(value.description,400),cuisine:value.cuisine,difficulty:value.difficulty,minutes:integer(value.minutes,1,180),servings:integer(value.servings,1,6),kcalPerServing:value.kcalPerServing===null?null:integer(value.kcalPerServing,1,5000),
    ingredients:value.ingredients.map(item=>{const name=text(item?.name,60),key=name.toLocaleLowerCase('ko-KR');if(seen.has(key))throw new Error('레시피 재료가 중복되어 있습니다.');seen.add(key);if(typeof item.available!=='boolean')throw new Error('재료 보유 정보가 올바르지 않습니다.');return {name,quantity:text(item.quantity,60),available:item.available};}),
    steps:value.steps.map(item=>text(item,600)),tips:value.tips.map(item=>text(item,300))};
}
export function generatedRecipes(value,input){
  const inventory=ingredients(input.ingredients),settings=options(input.options),names=new Set(inventory.map(item=>item.name.toLocaleLowerCase('ko-KR')));
  if(!value||!Array.isArray(value.recipes)||value.recipes.length<1||value.recipes.length>3)throw new Error('추천 레시피 형식이 올바르지 않습니다.');
  return value.recipes.map(item=>{
    if(!Array.isArray(item?.ingredients))throw new Error('추천 재료 형식이 올바르지 않습니다.');
    const result=recipe({...item,ingredients:item.ingredients.map(ingredient=>({...ingredient,available:names.has(text(ingredient?.name,60).toLocaleLowerCase('ko-KR'))}))});
    if(result.minutes>settings.maxMinutes||result.servings!==settings.servings||(settings.cuisine!=='상관없음'&&result.cuisine!==settings.cuisine)||(settings.difficulty!=='상관없음'&&result.difficulty!==settings.difficulty))throw new Error('레시피가 선택한 시간·인분·종류·난이도 조건에 맞지 않습니다.');
    if(!result.ingredients.some(item=>item.available))throw new Error('입력한 재료를 사용하지 않는 레시피입니다.');
    return result;
  });
}
export function filterRecipes(records,query=''){
  if(typeof query!=='string'||query.length>100)throw new Error('검색어는 100자 이내로 입력해 주세요.');
  const term=query.normalize('NFC').trim().toLocaleLowerCase('ko-KR');
  return records.filter(record=>!term||[record.recipe.title,...record.recipe.ingredients.map(item=>item.name)].join(' ').toLocaleLowerCase('ko-KR').includes(term));
}
export function backup(value){
  if(!value||value.version!==1||!Array.isArray(value.recipes)||value.recipes.length>500)throw new Error('지원하지 않는 레시피 백업 형식입니다.');
  return {version:1,profileName:profileName(value.profileName),recipes:value.recipes.map(item=>({recipe:recipe(item?.recipe),cookedCount:integer(item.cookedCount,0,10000)}))};
}
