import test from 'node:test';
import assert from 'node:assert/strict';
import {ingredients,options,recipe,generatedRecipes,recognition,backup,filterRecipes,profileName} from '../public/model.js';
import {inspectImage} from '../public/image.js';
import {imageInput} from '../server/images.mjs';
import {input,recipe as example,image,PNG} from './fixtures.mjs';

test('재료 이름·수량을 정규화하고 빈 입력·중복·초과를 거부한다',()=>{
  assert.deepEqual(ingredients([{name:' 달걀 '.normalize('NFD'),quantity:' 2개 '}]),[{name:'달걀',quantity:'2개'}]);
  for(const value of [[],[{name:'',quantity:'1'}],[{name:'a',quantity:'1'},{name:'A',quantity:'2'}],Array.from({length:31},(_,i)=>({name:'재료'+i,quantity:'1'}))])assert.throws(()=>ingredients(value));
  assert.deepEqual(ingredients([],{allowEmpty:true}),[]);
});
test('빈 사진 인식 결과와 모르는 수량을 허용한다',()=>{
  assert.deepEqual(recognition({ingredients:[],note:'식재료가 보이지 않습니다.'}).ingredients,[]);
  assert.throws(()=>recognition({ingredients:[],note:''}));
});
test('요리 옵션의 종류·난이도·시간·인분 범위를 검사한다',()=>{
  assert.deepEqual(options(input().options),input().options);
  for(const change of [{maxMinutes:0},{maxMinutes:121},{servings:0},{servings:7},{difficulty:'없는분류'},{cuisine:'unknown'}])assert.throws(()=>options({...input().options,...change}));
});
test('레시피와 추정 열량의 필수 내용을 검사한다',()=>{
  assert.deepEqual(recipe(example()),example());assert.equal(recipe({...example(),kcalPerServing:null}).kcalPerServing,null);
  for(const change of [{steps:[]},{ingredients:[]},{minutes:0},{servings:8},{kcalPerServing:-1},{tips:['x'.repeat(301)]}])assert.throws(()=>recipe({...example(),...change}));
});
test('보유 여부를 모델 주장 대신 확인한 재료 이름으로 계산한다',()=>{
  const value=example();value.ingredients[2].available=true;
  const result=generatedRecipes({recipes:[value]},input())[0];assert.equal(result.ingredients[2].available,false);
  assert.equal(result.ingredients[0].available,true);
});
test('시간·인분·종류·난이도 불일치와 무관한 요리를 거부한다',()=>{
  for(const change of [{minutes:31},{servings:3},{cuisine:'양식'},{difficulty:'어려움'},{ingredients:[{name:'감자',quantity:'1개'}]}])assert.throws(()=>generatedRecipes({recipes:[{...example(),...change}]},input()));
  assert.throws(()=>generatedRecipes({recipes:[]},input()));
});
test('저장 레시피를 제목·재료로 검색한다',()=>{
  const records=[{recipe:example()}];assert.equal(filterRecipes(records,' 대파 '.normalize('NFD')).length,1);assert.equal(filterRecipes(records,'없는검색').length,0);assert.equal(records.length,1);
});
test('백업 항목·횟수와 프로필 이름을 검사한다',()=>{
  assert.equal(backup({version:1,profileName:'내 주방',recipes:[{recipe:example(),cookedCount:2}]}).recipes.length,1);
  assert.throws(()=>backup({version:2,profileName:'내 주방',recipes:[]}));assert.throws(()=>backup({version:1,profileName:'내 주방',recipes:[{recipe:example(),cookedCount:-1}]}));assert.throws(()=>profileName(' '));
});
test('PNG 헤더를 확인하고 MIME·인코딩·파일 끝을 검사한다',()=>{
  assert.deepEqual(inspectImage(Buffer.from(PNG,'base64')),{width:1,height:1,mime:'image/png'});assert.deepEqual(imageInput(image()),image());
  for(const value of [{mime:'image/jpeg',base64:PNG},{mime:'image/png',base64:'https://example.org/image.png'},{mime:'image/png',base64:'data:image/png;base64,'+PNG},{mime:'image/png',base64:Buffer.from('not an image').toString('base64')}])assert.throws(()=>imageInput(value));
  assert.throws(()=>imageInput({...image(),base64:Buffer.from(PNG,'base64').subarray(0,40).toString('base64')}));
});
test('큰 픽셀 수와 SVG를 이미지로 사용하지 않는다',()=>{
  const bytes=Buffer.from(PNG,'base64');bytes.writeUInt32BE(20000,16);assert.throws(()=>inspectImage(bytes));
  assert.throws(()=>inspectImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')));
});
test('JPEG 크기 헤더를 읽고 잘린 끝과 과도한 전송 크기를 거부한다',()=>{
  // 압축 영상 복원이 아닌 JPEG 헤더 파서의 합성 바이트 검사다.
  const bytes=Buffer.from([255,216,255,224,0,4,0,0,255,192,0,17,8,1,224,2,128,3,1,17,0,2,17,1,3,17,1,255,217]);
  assert.deepEqual(inspectImage(bytes),{width:640,height:480,mime:'image/jpeg'});
  assert.equal(imageInput({mime:'image/jpeg',base64:bytes.toString('base64')}).mime,'image/jpeg');
  assert.throws(()=>imageInput({mime:'image/jpeg',base64:bytes.subarray(0,-2).toString('base64')}));
  const wide=Buffer.from(bytes);wide.writeUInt16BE(1700,15);assert.throws(()=>imageInput({mime:'image/jpeg',base64:wide.toString('base64')}));
});
