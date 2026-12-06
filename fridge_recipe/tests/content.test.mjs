import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8'),app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
test('화면 ID·레이블·내부 링크와 앱의 DOM 참조를 확인한다',()=>{
  const ids=[...html.matchAll(/\bid="([^"]+)"/gu)].map(match=>match[1]);assert.equal(ids.length,new Set(ids).size);
  for(const match of html.matchAll(/(?:href="#|for=")([^"]+)"/gu))assert.ok(ids.includes(match[1]),match[1]);
  for(const match of html.matchAll(/aria-(?:labelledby|describedby|controls)="([^"]+)"/gu))for(const id of match[1].split(' '))assert.ok(ids.includes(id)||id==='detail-title',id);
  for(const match of app.matchAll(/\$\('([^']+)'\)/gu))assert.ok(ids.includes(match[1]),match[1]);
});
