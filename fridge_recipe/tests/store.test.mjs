import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {unlink} from 'node:fs/promises';
import {createStore} from '../server/store.mjs';
import {recipe} from './fixtures.mjs';

function setup(t){const store=createStore();t.after(()=>store.close());return store;}
test('프로필을 만들고 같은 이름과 빈 이름을 거부한다',t=>{
  const store=setup(t),profile=store.createProfile(' 내 주방 ');assert.equal(profile.name,'내 주방');assert.equal(store.profiles().length,1);assert.throws(()=>store.createProfile('내 주방'));assert.throws(()=>store.createProfile(''));
});
test('레시피를 중복 없이 프로필별로 저장한다',t=>{
  const store=setup(t),a=store.createProfile('주방 A'),b=store.createProfile('주방 B');
  const first=store.save(a.id,recipe());assert.equal(first.duplicate,false);assert.equal(store.save(a.id,recipe()).id,first.id);assert.equal(store.list(a.id).length,1);assert.equal(store.list(b.id).length,0);
});
test('다른 프로필의 레시피를 변경하거나 삭제하지 않는다',t=>{
  const store=setup(t),a=store.createProfile('주방 A'),b=store.createProfile('주방 B'),saved=store.save(a.id,recipe());
  assert.throws(()=>store.remove(b.id,saved.id));assert.throws(()=>store.cook(b.id,saved.id,1));assert.equal(store.list(a.id).length,1);
});
test('요리 횟수·취소와 대시보드 통계를 계산한다',t=>{
  const store=setup(t),profile=store.createProfile('주방'),saved=store.save(profile.id,recipe());
  store.cook(profile.id,saved.id,1);store.cook(profile.id,saved.id,1);store.cook(profile.id,saved.id,-1);
  const stats=store.stats(profile.id);assert.equal(stats.saved,1);assert.equal(stats.cooked,1);assert.equal(stats.frequent.length,3);
  store.cook(profile.id,saved.id,-1);assert.throws(()=>store.cook(profile.id,saved.id,-1));assert.throws(()=>store.cook(profile.id,saved.id,9));
});
test('레시피 삭제 후 통계가 감소한다',t=>{
  const store=setup(t),profile=store.createProfile('주방'),saved=store.save(profile.id,recipe());store.remove(profile.id,saved.id);assert.equal(store.stats(profile.id).saved,0);assert.equal(store.stats(profile.id).cooked,0);
});
test('백업을 합치고 중복 요리 횟수는 더 큰 값으로 보존한다',t=>{
  const store=setup(t),profile=store.createProfile('주방');
  const data={version:1,profileName:'백업',recipes:[{recipe:recipe(),cookedCount:3}]};assert.equal(store.import(profile.id,data).added,1);assert.equal(store.import(profile.id,data).added,0);
  data.recipes[0].cookedCount=1;store.import(profile.id,data);assert.equal(store.stats(profile.id).cooked,3);assert.equal(store.export(profile.id).recipes[0].cookedCount,3);
});
test('잘못된 백업을 기존 기록에 부분 적용하지 않는다',t=>{
  const store=setup(t),profile=store.createProfile('주방');store.save(profile.id,recipe());
  assert.throws(()=>store.import(profile.id,{version:1,profileName:'백업',recipes:[{recipe:{...recipe(),title:'다른 요리'},cookedCount:1},{recipe:{},cookedCount:0}]}));assert.equal(store.list(profile.id).length,1);
});
test('가져오기 중 저장 한도를 넘으면 앞선 추가도 롤백한다',t=>{
  const store=setup(t),profile=store.createProfile('주방');
  for(let i=0;i<499;i++)store.save(profile.id,{...recipe(),title:'보관 요리 '+i});
  const data={version:1,profileName:'백업',recipes:[{recipe:{...recipe(),title:'추가 요리 A'},cookedCount:1},{recipe:{...recipe(),title:'추가 요리 B'},cookedCount:2}]};
  assert.throws(()=>store.import(profile.id,data));assert.equal(store.list(profile.id).length,499);assert.equal(store.stats(profile.id).cooked,0);
});
test('프로필 이름에 SQL처럼 보이는 텍스트가 있어도 쿼리로 실행하지 않는다',t=>{
  const store=setup(t);store.createProfile("주방'); DROP TABLE profiles; --");assert.equal(store.profiles().length,1);
});
test('SQLite 파일을 닫고 다시 열어 기록을 복원한다',async()=>{
  const file=path.join(tmpdir(),'fridge-store-test-'+randomUUID()+'.sqlite');let store;
  try{store=createStore(file);const profile=store.createProfile('보관 주방');store.save(profile.id,recipe());store.close();store=null;
    store=createStore(file);assert.equal(store.profiles()[0].name,'보관 주방');assert.equal(store.list(profile.id).length,1);
  }finally{store?.close();await unlink(file);}
});
