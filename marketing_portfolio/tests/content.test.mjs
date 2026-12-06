import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validatePortfolio} from '../model.js';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
const html=await read('index.html'),app=await read('app.js'),data=validatePortfolio(JSON.parse(await read('content.json')));

test('샘플 프로필과 성과를 데모로 표시하고 예약된 예시 이메일을 사용한다',()=>{
  assert.equal(data.demo,true);assert.equal(data.profile.email,'hello@example.com');
  assert.equal(data.profile.name,'시험용 포트폴리오');
  assert.match(html,/프로필·프로젝트·측정 수치·연락처는 모두 시험용 예시입니다/u);
  assert.ok(data.projects.every(project=>project.brand.includes('시험용 예제')));
  assert.equal(new Set(data.achievements.map(item=>item.year)).size,3);
});
test('정적 내부 링크와 레이블의 대상이 존재하고 ID가 유일하다',()=>{
  const ids=[...html.matchAll(/\bid="([^"]+)"/gu)].map(match=>match[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const match of html.matchAll(/(?:href="#|for=")([^"]+)"/gu))assert.ok(ids.includes(match[1]),match[1]);
  for(const match of html.matchAll(/aria-(?:labelledby|describedby|controls)="([^"]+)"/gu)){
    for(const id of match[1].split(' '))assert.ok(ids.includes(id)||id==='case-dialog-title',id);
  }
});
test('앱이 사용하는 정적 DOM 요소가 모두 존재한다',()=>{
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/gu)].map(match=>match[1]));
  for(const match of app.matchAll(/\$\('([^']+)'\)/gu))assert.ok(ids.has(match[1]),match[1]);
});
