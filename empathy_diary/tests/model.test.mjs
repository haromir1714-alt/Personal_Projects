import test from 'node:test';
import assert from 'node:assert/strict';
import {diaryText,validateAnalysis,validateEntries,encodeJournal,decodeJournal,loadJournal,saveJournal,writeEntry,attachAnalysis,filterEntries,MAX_BACKUP_BYTES} from '../public/model.js';
import {analysis,entry,created,later,memoryStorage} from './fixtures.mjs';

test('일기 공백·줄바꿈·한글을 정규화한다',()=>{
  assert.equal(diaryText(' 오늘\r\n 기쁨 '.normalize('NFD')),'오늘\n 기쁨');
  for(const value of ['',null,' '.repeat(20),'x'.repeat(4001),'문장\u0000'])assert.throws(()=>diaryText(value));
});
test('지원 감정과 공감 응답의 필수 필드를 검사한다',()=>{
  assert.deepEqual(validateAnalysis(analysis()),analysis());
  for(const value of [{...analysis(),emotion:'unknown'},{...analysis(),emotion:'toString'},{...analysis(),summary:''},{...analysis(),message:'x'.repeat(1201)},{...analysis(),suggestion:null}])assert.throws(()=>validateAnalysis(value));
});
test('새 기록을 추가하고 기존 기록의 생성 시각을 유지한다',()=>{
  const first=writeEntry([],'첫 일기',{id:'first',now:created});
  const changed=writeEntry(first,'수정 일기',{id:'first',now:later});
  assert.equal(changed.length,1);assert.equal(changed[0].createdAt,created);assert.equal(changed[0].updatedAt,later);assert.equal(first[0].text,'첫 일기');
});
test('본문 수정은 기존 분석을 지우고 같은 본문 저장은 보존한다',()=>{
  const entries=[entry({analysis:analysis(),analyzedAt:later,model:'test-model'})];
  assert.ok(writeEntry(entries,entries[0].text,{id:'entry-1',now:later})[0].analysis);
  const changed=writeEntry(entries,'다른 이야기',{id:'entry-1',now:later})[0];assert.equal(changed.analysis,null);assert.equal(changed.model,null);
});
test('분석 결과는 요청 당시 본문과 일치할 때만 붙인다',()=>{
  const original=[entry()],result=attachAnalysis(original,'entry-1',original[0].text,analysis(),'test-model',later);
  assert.equal(result[0].analysis.emotion,'joy');assert.equal(original[0].analysis,null);
  assert.throws(()=>attachAnalysis(original,'missing',original[0].text,analysis(),'test-model',later));
  assert.throws(()=>attachAnalysis(original,'entry-1','다른 본문',analysis(),'test-model',later));
});
test('중복 ID·잘못된 시각·용량 초과를 거부한다',()=>{
  for(const value of [[entry(),entry()],[entry({createdAt:'yesterday'})],[entry({createdAt:'2026-02-30T12:00:00.000Z'})],[entry({createdAt:later,updatedAt:created})],Array.from({length:501},(_,i)=>entry({id:'id-'+i}))])assert.throws(()=>validateEntries(value));
});
test('일기와 분석 결과를 백업에서 복원한다',()=>{
  const entries=[entry({analysis:analysis(),model:'test-model',analyzedAt:later})];
  assert.deepEqual(decodeJournal(encodeJournal(entries)),entries);assert.deepEqual(decodeJournal(null),[]);
});
test('잘못된 JSON·버전·비정상 항목과 큰 백업을 거부한다',()=>{
  for(const raw of ['{broken','null','{"version":2,"entries":[]}','{"version":1,"entries":[{}]}','x'.repeat(MAX_BACKUP_BYTES+1)])assert.throws(()=>decodeJournal(raw));
});
test('손상된 저장 자료는 그대로 두고 쓰기를 잠글 수 있는 상태를 반환한다',()=>{
  const storage=memoryStorage('{broken'),result=loadJournal(storage);
  assert.ok(result.error);assert.equal(result.raw,'{broken');assert.equal(storage.value(),'{broken');
});
test('저장소 읽기 거부를 정상 빈 목록과 구분한다',()=>{
  const result=loadJournal({getItem(){throw new Error('denied');}});assert.ok(result.error);assert.equal(result.raw,undefined);
  assert.equal(loadJournal(memoryStorage()).error,null);
});
test('저장 성공 후 재시작 시 기록을 읽는다',()=>{
  const storage=memoryStorage(),raw=saveJournal(storage,[entry()],null);
  assert.equal(raw,storage.value());assert.deepEqual(loadJournal(storage).entries,[entry()]);
});
test('다른 탭의 변경을 덮어쓰지 않는다',()=>{
  const storage=memoryStorage(),raw=saveJournal(storage,[entry()],null);
  assert.throws(()=>saveJournal(storage,[],null),/다른 탭/u);assert.equal(storage.value(),raw);
});
test('용량·권한 오류가 나면 원래 저장 자료를 보존한다',()=>{
  const original=encodeJournal([entry()]);
  const storage={getItem:()=>original,setItem(){throw new Error('quota');}};
  assert.throws(()=>saveJournal(storage,[],original),/quota/u);assert.equal(storage.getItem(),original);
});
test('시간순·감정·정규화 검색을 결합한다',()=>{
  const entries=[entry(),entry({id:'later',text:'테스트를 마쳤다.',createdAt:later,updatedAt:later,analysis:analysis(),model:'test-model',analyzedAt:later})];
  assert.deepEqual(filterEntries(entries).map(item=>item.id),['later','entry-1']);
  assert.equal(filterEntries(entries,{sort:'oldest'})[0].id,'entry-1');
  assert.equal(filterEntries(entries,{emotion:'pending'}).length,1);
  assert.equal(filterEntries(entries,{query:'테스트'.normalize('NFD'),emotion:'joy'})[0].id,'later');
  assert.equal(filterEntries(entries,{query:'없는검색'}).length,0);assert.equal(entries[0].id,'entry-1');
});
