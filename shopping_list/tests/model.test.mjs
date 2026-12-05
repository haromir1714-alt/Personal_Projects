import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, normalizeName, createItem, loadList, saveList, encodeList, decodeList } from '../model.js';

const sample = (id = 'sample-1') => ({ id, name:'우유', purchased:false, createdAt:'2026-12-05T00:00:00.000Z' });
const memoryStorage = () => {
  const values = new Map();
  return { getItem:key => values.get(key) ?? null, setItem:(key,value) => values.set(key, value) };
};

test('상품명은 정규화하고 공백·제어 문자·길이 초과를 거부한다', () => {
  assert.equal(normalizeName('  우유  '), '우유');
  assert.equal(normalizeName('사과'), '사과');
  for (const value of ['', ' \t ', 'a'.repeat(81), '우유\n사과', null, 123]) assert.throws(() => normalizeName(value));
  assert.equal(normalizeName('가'.repeat(80)).length, 80);
});
test('저장·재로딩 후 이름·순서·구매 여부가 유지된다', () => {
  const storage = memoryStorage();
  const items = [sample(), {...sample('sample-2'), name:'사과', purchased:true}];
  assert.equal(saveList(storage, items), true);
  assert.deepEqual(loadList(storage), {items, mode:'ready', raw:encodeList(items)});
  assert.deepEqual(decodeList(null), []);
});
test('손상 데이터·미지원 버전·중복 ID는 원문을 덮어쓰지 않는다', () => {
  const storage = memoryStorage();
  for (const raw of ['{broken', '{}', '{"version":2,"items":[]}', JSON.stringify({version:1,items:[sample(),sample()]}), JSON.stringify({version:1,items:[{...sample(),purchased:'yes'}]})]) {
    storage.setItem(STORAGE_KEY, raw);
    const result = loadList(storage);
    assert.equal(result.mode,'corrupt');
    assert.equal(result.raw,raw);
    assert.equal(storage.getItem(STORAGE_KEY),raw);
  }
});
test('저장 접근 거부와 저장 용량 초과를 성공으로 처리하지 않는다', () => {
  const denied = {getItem(){throw new Error('SecurityError');},setItem(){throw new Error('QuotaExceededError');}};
  assert.equal(loadList(denied).mode, 'unavailable');
  assert.equal(loadList(null).mode, 'unavailable');
  assert.equal(saveList(denied,[sample()]),false);
});
test('저장값의 대형 목록·잘못된 날짜·ID·제어 문자를 거부한다', () => {
  for (const item of [{...sample(),createdAt:'invalid'},{...sample(),id:'../escape'},{...sample(),name:'a\u0000b'}]) assert.throws(() => encodeList([item]));
  const items = Array.from({length:500},(_,i) => sample(`sample-${i}`));
  assert.equal(decodeList(encodeList(items)).length,500);
  assert.throws(() => createItem('초과',items,'extra',sample().createdAt));
  assert.throws(() => encodeList([...items,sample('extra')]));
});
test('HTML처럼 보이는 상품도 데이터로만 보존한다', () => {
  const item = createItem('<img src=x onerror=alert(1)>',[],'literal',sample().createdAt);
  assert.equal(decodeList(encodeList([item]))[0].name,item.name);
});
