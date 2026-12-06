export const STORAGE_KEY='personal-projects:empathy-diary:v1';
export const MAX_ENTRIES=500;
export const MAX_TEXT=4000;
export const MAX_BACKUP_BYTES=8*1024*1024;
export const EMOTIONS=Object.freeze({joy:'기쁨',calm:'평온',sad:'슬픔',worried:'걱정',angry:'화남',tired:'지침',mixed:'복합적인 감정'});

function text(value,max,{multiline=false}={}){
  if(typeof value!=='string')throw new Error('문자열 형식이 필요합니다.');
  const normalized=value.normalize('NFC').replace(/\r\n?/gu,'\n').trim();
  const invalid=multiline?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u:/[\u0000-\u001f\u007f]/u;
  if(!normalized||normalized.length>max||invalid.test(normalized))throw new Error('내용의 길이나 형식이 올바르지 않습니다.');
  return normalized;
}
export function diaryText(value){
  try{return text(value,MAX_TEXT,{multiline:true});}
  catch{throw new Error('일기를 1~4,000자로 작성해 주세요.');}
}
export function validateAnalysis(value){
  if(!value||!Object.hasOwn(EMOTIONS,value.emotion))throw new Error('감정 분석 결과 형식이 올바르지 않습니다.');
  return {emotion:value.emotion,summary:text(value.summary,300),message:text(value.message,1200,{multiline:true}),suggestion:text(value.suggestion,300)};
}
function timestamp(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)throw new Error('기록 시각이 올바르지 않습니다.');
  return value;
}
export function validateEntries(value){
  if(!Array.isArray(value)||value.length>MAX_ENTRIES)throw new Error('일기 목록 형식이 올바르지 않습니다.');
  const ids=new Set();
  return value.map(entry=>{
    if(!entry||typeof entry.id!=='string'||!/^[a-zA-Z0-9-]{1,80}$/u.test(entry.id)||ids.has(entry.id))throw new Error('일기 ID가 올바르지 않습니다.');
    ids.add(entry.id);
    const createdAt=timestamp(entry.createdAt),updatedAt=timestamp(entry.updatedAt);
    if(updatedAt<createdAt)throw new Error('수정 시각이 올바르지 않습니다.');
    const analysis=entry.analysis===null?null:validateAnalysis(entry.analysis);
    const analyzedAt=analysis?timestamp(entry.analyzedAt):null;
    const model=analysis?text(entry.model,160):null;
    return {id:entry.id,text:diaryText(entry.text),createdAt,updatedAt,analysis,analyzedAt,model};
  });
}
export function decodeJournal(raw){
  if(raw===null)return [];
  if(typeof raw!=='string'||new TextEncoder().encode(raw).byteLength>MAX_BACKUP_BYTES)throw new Error('백업 파일은 8MB 이하만 지원합니다.');
  const data=JSON.parse(raw);
  if(!data||data.version!==1)throw new Error('지원하지 않는 일기 저장 형식입니다.');
  return validateEntries(data.entries);
}
export function encodeJournal(entries){
  const raw=JSON.stringify({version:1,entries:validateEntries(entries)});
  if(new TextEncoder().encode(raw).byteLength>MAX_BACKUP_BYTES)throw new Error('저장 용량을 초과했습니다. 백업 후 오래된 기록을 정리해 주세요.');
  return raw;
}
export function loadJournal(storage){
  let raw;
  try{raw=storage.getItem(STORAGE_KEY);return {entries:decodeJournal(raw),raw,error:null};}
  catch{return {entries:[],raw,error:'저장된 일기를 읽지 못했습니다. 기존 자료를 덮어쓰지 않도록 저장을 중단했습니다.'};}
}
export function saveJournal(storage,entries,expectedRaw){
  const raw=encodeJournal(entries);
  if(storage.getItem(STORAGE_KEY)!==expectedRaw)throw new Error('다른 탭에서 일기가 변경되었습니다. 현재 입력을 복사한 뒤 새로고침해 주세요.');
  storage.setItem(STORAGE_KEY,raw);
  return raw;
}
export function writeEntry(entries,input,{id,now}){
  const source=validateEntries(entries),existing=source.find(entry=>entry.id===id);
  const value=diaryText(input);timestamp(now);
  if(existing&&existing.text===value)return source;
  const entry={id,text:value,createdAt:existing?.createdAt??now,updatedAt:now,analysis:null,analyzedAt:null,model:null};
  return validateEntries(existing?source.map(item=>item.id===id?entry:item):[entry,...source]);
}
export function attachAnalysis(entries,id,sourceText,result,model,now){
  const source=validateEntries(entries),existing=source.find(entry=>entry.id===id);
  if(!existing||existing.text!==sourceText)throw new Error('분석 대상 일기가 변경되었거나 삭제되었습니다.');
  return validateEntries(source.map(entry=>entry.id===id?{...entry,analysis:validateAnalysis(result),analyzedAt:now,model}:entry));
}
export function filterEntries(entries,{query='',emotion='',sort='newest'}={}){
  if(typeof query!=='string'||query.length>100)throw new Error('검색어는 100자 이내로 입력해 주세요.');
  const term=query.normalize('NFC').trim().toLocaleLowerCase('ko-KR');
  return entries.filter(entry=>(!term||entry.text.toLocaleLowerCase('ko-KR').includes(term))&&(!emotion||(emotion==='pending'?!entry.analysis:entry.analysis?.emotion===emotion)))
    .sort((a,b)=>sort==='oldest'?a.createdAt.localeCompare(b.createdAt):b.createdAt.localeCompare(a.createdAt));
}
