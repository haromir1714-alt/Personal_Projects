import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validatePortfolio,validateMetric,validEmail,categories,filterProjects,metricChange,comparisonLayout,formatValue,validateInquiry,inquiryDraft} from '../model.js';

const source=JSON.parse(await readFile(new URL('../content.json',import.meta.url),'utf8'));
const content=()=>structuredClone(source);
const sample=(overrides={})=>({label:'전환율',before:1.8,after:3.6,unit:'%',goal:'higher',...overrides});
const inquiry={name:'시험 사용자',email:'visitor@example.org',message:'안녕하세요.\n협업을 문의합니다.'};

test('실제 콘텐츠를 검증하고 외부 객체와 분리한다',()=>{
  const original=content(),result=validatePortfolio(original);
  assert.equal(result.projects.length,4);assert.equal(result.profile.email,'hello@example.com');
  original.projects[0].actions[0]='changed';assert.notEqual(result.projects[0].actions[0],'changed');
});
test('프로젝트 ID 중복·잘못된 대표 프로젝트를 거부한다',()=>{
  let input=content();input.projects[1].id=input.projects[0].id;assert.throws(()=>validatePortfolio(input));
  input=content();input.featuredProjectId='missing';assert.throws(()=>validatePortfolio(input));
});
test('지원하지 않는 형식·잘못된 자료 구조를 거부한다',()=>{
  for(const value of [null,{}, {...content(),version:2},{...content(),demo:'yes'},{...content(),projects:[]},{...content(),achievements:null}])assert.throws(()=>validatePortfolio(value));
});
test('필수 텍스트·연도·시각 유형·배열 범위를 검사한다',()=>{
  const mutations=[v=>v.profile.name='',v=>v.profile.headline=['one'],v=>v.projects[0].year=1.5,v=>v.projects[0].visual='unknown',v=>v.projects[0].actions=[],v=>v.projects[0].metrics=[],v=>v.projects[0].title='x\u0000',v=>v.achievements[0].year=2400,v=>v.profile.services=[]];
  for(const mutate of mutations){const input=content();mutate(input);assert.throws(()=>validatePortfolio(input));}
});
test('한글을 정규화하고 표시용 HTML 문자열을 텍스트로 유지한다',()=>{
  const input=content();input.profile.name='광주'.normalize('NFD');input.projects[0].title='<img src=x onerror=alert(1)>';
  const result=validatePortfolio(input);assert.equal(result.profile.name,'광주');assert.equal(result.projects[0].title,input.projects[0].title);
});
test('분야 목록과 필터 순서를 원본 순서로 유지한다',()=>{
  const projects=validatePortfolio(content()).projects;
  assert.deepEqual(categories(projects),['웹 개발','백엔드','개발 도구']);
  assert.deepEqual(filterProjects(projects,{category:'개발 도구'}).map(p=>p.id),['test-dashboard','log-analyzer']);
  assert.equal(projects.length,4);
});
test('한글·영문 검색과 분야 조건을 함께 적용한다',()=>{
  const projects=validatePortfolio(content()).projects;
  assert.equal(filterProjects(projects,{query:' task '})[0].id,'task-web');
  assert.equal(filterProjects(projects,{query:'테스트'.normalize('NFD'),category:'개발 도구'}).length,2);
  assert.equal(filterProjects(projects,{query:'없는키워드'}).length,0);
  assert.equal(filterProjects(projects,{query:'TASK',category:'개발 도구'}).length,0);
  assert.equal(filterProjects(projects,{query:'   '}).length,4);
  assert.throws(()=>filterProjects(projects,{query:'a'.repeat(101)}));
});
test('증감률과 목표 방향을 구분한다',()=>{
  assert.deepEqual(metricChange(sample()),{label:'100% 증가',percent:100,improved:true});
  assert.deepEqual(metricChange(sample({before:18500,after:12950,goal:'lower'})),{label:'30% 감소',percent:-30,improved:true});
  assert.equal(metricChange(sample({goal:'lower'})).improved,false);
  assert.equal(metricChange(sample({after:1.8})).label,'변화 없음');
});
test('0 기준값을 무한대 증가로 표시하지 않는다',()=>{
  assert.deepEqual(metricChange(sample({before:0})),{label:'신규 측정',percent:null,improved:null});
  assert.equal(metricChange(sample({before:0,after:0})).label,'변화 없음');
  assert.equal(metricChange(sample({before:Number.MIN_VALUE,after:1})).label,'변화율 계산 범위 초과');
});
test('음수·문자열·무한대·과도한 지표값을 거부한다',()=>{
  for(const before of [-1,'10',NaN,Infinity,1e13])assert.throws(()=>validateMetric(sample({before})));
  assert.throws(()=>validateMetric(sample({goal:'unknown'})));
});
test('차트의 막대는 축 범위 안에 있고 0·극소값도 유한하다',()=>{
  for(const metric of [sample(),sample({before:18500,after:12950}),sample({before:0,after:0}),sample({before:Number.MIN_VALUE,after:Number.MIN_VALUE}),sample({before:1e12,after:1e12})]){
    const layout=comparisonLayout(metric);assert.ok(Number.isFinite(layout.maximum)&&layout.maximum>0);
    assert.equal(layout.ticks.length,5);assert.equal(layout.ticks[0],0);
    for(const bar of layout.bars)assert.ok(Number.isFinite(bar.width)&&bar.width>=0&&bar.width<=260);
  }
  assert.equal(formatValue(12950,'원'),'12,950원');
});
test('문의 입력을 정규화하고 여러 줄 본문을 보존한다',()=>{
  assert.deepEqual(validateInquiry({...inquiry,name:'  시험 사용자  ',message:' 안녕하세요.\r\n협업을 문의합니다. '}),inquiry);
});
test('문의 오류에 수정할 필드를 지정한다',()=>{
  for(const [field,value] of [['name',''],['name','x'.repeat(61)],['name','name\r\nBcc: evil@example.org'],['email','bad'],['message',' '],['message','x'.repeat(2001)],['message','hello\u0000']]){
    assert.throws(()=>validateInquiry({...inquiry,[field]:value}),error=>error.field===field);
  }
});
test('받는 주소의 쿼리·헤더 삽입을 거부한다',()=>{
  for(const email of ['hello@example.com?bcc=other@example.org','hello@example.com\r\nBcc:other@example.org','x@','hello example.com'])assert.throws(()=>validEmail(email));
  assert.throws(()=>inquiryDraft('invalid',inquiry));
});
test('메일 제목과 본문의 특수문자를 각각 인코딩한다',()=>{
  const input={...inquiry,name:'시험 & 사용자',message:'내용 &bcc=other@example.org #+?\n<script>문자</script>'};
  const draft=inquiryDraft('hello@example.com',input),url=new URL(draft.url);
  assert.equal(url.protocol,'mailto:');assert.equal(url.pathname,'hello@example.com');
  assert.equal(url.searchParams.size,2);assert.equal(url.searchParams.get('subject'),'프로젝트 문의 · 시험 & 사용자');
  assert.equal(url.searchParams.get('body'),draft.body);assert.ok(draft.body.endsWith(input.message));
});
test('이메일 로컬 부분의 특수문자가 메일 URL 구조를 바꾸지 않는다',()=>{
  const recipient='hello?bcc=other&x#tag@example.com',url=new URL(inquiryDraft(recipient,inquiry).url);
  assert.equal(decodeURIComponent(url.pathname),recipient);assert.equal(url.hash,'');
  assert.deepEqual([...url.searchParams.keys()],['subject','body']);
});
