const text=(value,max=1000)=>{
  if(typeof value!=='string')throw new Error('문자열이 필요합니다.');
  const result=value.normalize('NFC').trim();
  if(!result||result.length>max||/[\u0000-\u001f\u007f]/u.test(result))throw new Error('텍스트 형식이 올바르지 않습니다.');
  return result;
};
export function validEmail(value){
  const email=text(value,254);
  if(!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/u.test(email))throw new Error('이메일 주소를 확인해 주세요.');
  return email;
}
export function validateMetric(value){
  if(!value||!['higher','lower'].includes(value.goal))throw new Error('지표 목표가 올바르지 않습니다.');
  for(const key of ['before','after'])if(typeof value[key]!=='number'||!Number.isFinite(value[key])||value[key]<0||value[key]>1e12)throw new Error('지표 값이 올바르지 않습니다.');
  return {label:text(value.label,80),before:value.before,after:value.after,unit:text(value.unit,10),goal:value.goal};
}
export function validatePortfolio(value){
  if(!value||value.version!==1||typeof value.demo!=='boolean')throw new Error('지원하지 않는 포트폴리오 형식입니다.');
  const profile=value.profile;
  if(!profile||!Array.isArray(profile.headline)||profile.headline.length!==2||!Array.isArray(profile.services)||profile.services.length<1||profile.services.length>6)throw new Error('프로필 형식이 올바르지 않습니다.');
  if(!Array.isArray(value.projects)||value.projects.length<1||value.projects.length>30||!Array.isArray(value.achievements)||value.achievements.length>20)throw new Error('프로젝트 목록 형식이 올바르지 않습니다.');
  const ids=new Set();
  const projects=value.projects.map(project=>{
    if(!project||typeof project.id!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(project.id)||project.id.length>60||ids.has(project.id))throw new Error('프로젝트 ID가 올바르지 않습니다.');
    ids.add(project.id);
    if(!Number.isInteger(project.year)||project.year<1900||project.year>2200||!['growth','brand','content','research'].includes(project.visual)||!Array.isArray(project.actions)||project.actions.length<1||project.actions.length>8||!Array.isArray(project.metrics)||project.metrics.length<1||project.metrics.length>4)throw new Error('사례 데이터 형식이 올바르지 않습니다.');
    return {id:project.id,title:text(project.title,120),brand:text(project.brand,100),category:text(project.category,30),year:project.year,visual:project.visual,tagline:text(project.tagline,100),summary:text(project.summary,500),role:text(project.role,200),problem:text(project.problem),actions:project.actions.map(action=>text(action)),learning:text(project.learning),metrics:project.metrics.map(validateMetric)};
  });
  const featuredProjectId=text(value.featuredProjectId,60);if(!ids.has(featuredProjectId))throw new Error('대표 프로젝트가 없습니다.');
  return {version:1,demo:value.demo,profile:{name:text(profile.name,60),role:text(profile.role,100),headline:profile.headline.map(line=>text(line,120)),summary:text(profile.summary,600),about:text(profile.about,1000),email:validEmail(profile.email),services:profile.services.map(service=>({title:text(service.title,80),description:text(service.description,400)}))},featuredProjectId,projects,
    achievements:value.achievements.map(item=>{if(!Number.isInteger(item.year)||item.year<1900||item.year>2200)throw new Error('성과 연도가 올바르지 않습니다.');return {year:item.year,title:text(item.title,120),description:text(item.description,500)};})};
}
export function categories(projects){return [...new Set(projects.map(project=>project.category))];}
export function filterProjects(projects,{category='',query=''}={}){
  if(typeof query!=='string'||query.length>100)throw new Error('검색어는 최대 100자까지 입력할 수 있습니다.');
  const term=query.normalize('NFC').trim().toLocaleLowerCase('ko-KR');
  return projects.filter(project=>(!category||project.category===category)&&(!term||[project.title,project.brand,project.category,project.summary,...project.actions].join(' ').toLocaleLowerCase('ko-KR').includes(term)));
}
export function formatNumber(value){return new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2}).format(value);}
export function formatValue(value,unit){return formatNumber(value)+unit;}
export function metricChange(metric){
  const value=validateMetric(metric);
  if(value.before===0)return {label:value.after===0?'변화 없음':'신규 측정',percent:null,improved:null};
  const percent=(value.after-value.before)/value.before*100;
  if(!Number.isFinite(percent))return {label:'변화율 계산 범위 초과',percent:null,improved:null};
  const improved=percent===0?null:(value.goal==='higher'?percent>0:percent<0);
  return {label:percent===0?'변화 없음':formatNumber(Math.abs(percent))+'% '+(percent>0?'증가':'감소'),percent,improved};
}
export function comparisonLayout(metric){
  const value=validateMetric(metric),largest=Math.max(value.before,value.after);
  const magnitude=largest===0?1:(10**Math.floor(Math.log10(largest))||Number.MIN_VALUE);
  const rounded=Math.ceil(largest/magnitude/0.5)*magnitude*0.5;
  const maximum=largest===0?1:Math.max(largest,Number.isFinite(rounded)?rounded:largest);
  return {maximum,ticks:Array.from({length:5},(_,i)=>maximum*i/4),bars:[{label:'변경 전',value:value.before,width:value.before/maximum*260},{label:'변경 후',value:value.after,width:value.after/maximum*260}]};
}
export function validateInquiry(value){
  let name,email,message;
  try{name=text(value?.name,60);}catch{throw Object.assign(new Error('이름을 60자 이내로 입력해 주세요.'),{field:'name'});}
  try{email=validEmail(value?.email);}catch{throw Object.assign(new Error('이메일 주소를 확인해 주세요.'),{field:'email'});}
  if(typeof value?.message!=='string')throw Object.assign(new Error('문의 내용을 입력해 주세요.'),{field:'message'});
  message=value.message.normalize('NFC').replace(/\r\n?/gu,'\n').trim();
  if(!message||message.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(message))throw Object.assign(new Error('문의 내용을 2,000자 이내로 입력해 주세요.'),{field:'message'});
  return {name,email,message};
}
export function inquiryDraft(recipient,input){
  const to=validEmail(recipient),value=validateInquiry(input);
  const subject='프로젝트 문의 · '+value.name;
  const body=['이름: '+value.name,'회신 이메일: '+value.email,'',value.message].join('\r\n');
  const address=encodeURIComponent(to).replace(/%40/gu,'@');
  return {subject,body,url:'mailto:'+address+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body)};
}
