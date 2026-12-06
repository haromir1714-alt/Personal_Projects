import {validatePortfolio,categories,filterProjects,formatValue,metricChange,comparisonLayout,inquiryDraft} from './model.js';

const $=id=>document.getElementById(id);
const node=(tag,className,text)=>{
  const element=document.createElement(tag);
  if(className)element.className=className;
  if(text!==undefined)element.textContent=text;
  return element;
};
let portfolio,selectedCategory='',chartSerial=0,loading=false;
const dialog=$('case-dialog');

function comparisonChart(metric){
  const ns='http://www.w3.org/2000/svg';
  const svg=(tag,attributes={},text)=>{
    const element=document.createElementNS(ns,tag);
    for(const [key,value] of Object.entries(attributes))element.setAttribute(key,String(value));
    if(text!==undefined)element.textContent=text;
    return element;
  };
  const layout=comparisonLayout(metric),id=`comparison-${++chartSerial}`;
  const chart=svg('svg',{viewBox:'0 0 480 165',role:'img','aria-labelledby':`${id}-title ${id}-description`});
  chart.append(svg('title',{id:`${id}-title`},metric.label+' 전후 비교'));
  chart.append(svg('desc',{id:`${id}-description`},`개선 전 ${formatValue(metric.before,metric.unit)}, 개선 후 ${formatValue(metric.after,metric.unit)}. ${metricChange(metric).label}.`));
  layout.ticks.forEach((value,index)=>{
    const x=80+index*65;
    chart.append(svg('line',{x1:x,y1:18,x2:x,y2:124,class:'grid-line'}));
    chart.append(svg('text',{x,y:148,'text-anchor':'middle',class:'tick-label'},formatValue(value,metric.unit)));
  });
  layout.bars.forEach((bar,index)=>{
    const y=30+index*54;
    chart.append(svg('text',{x:65,y:y+20,'text-anchor':'end',class:'bar-label'},bar.label));
    chart.append(svg('rect',{x:80,y,width:bar.width,height:30,rx:4,class:`chart-bar chart-${index?'after':'before'}`}));
    chart.append(svg('text',{x:470,y:y+20,'text-anchor':'end',class:'value-label'},formatValue(bar.value,metric.unit)));
  });
  return chart;
}

function renderProfile(){
  const {profile,projects,demo}=portfolio;
  document.title=profile.name+' · 개발 프로젝트'+(demo?' · 예시':'');
  $('demo-banner').hidden=!demo;
  $('hero-sample-label').textContent=demo?'데모 지표':'프로젝트 지표';
  $('hero-chart-note').textContent=demo?'가상 수치로 실제 업무 성과를 나타내지 않습니다.':'동일 지표의 전후 수치입니다. 상대 변화율을 표시합니다.';
  $('brand-name').textContent=profile.name;
  $('footer-name').textContent=profile.name;
  $('footer-note').textContent=demo?'시험용 포트폴리오 · 프로젝트와 수치는 예시입니다.':'Development portfolio';
  $('hero-title').replaceChildren(document.createTextNode(profile.headline[0]),document.createElement('br'),node('span','accent',profile.headline[1]));
  $('hero-summary').textContent=profile.summary;
  $('profile-role').textContent=profile.role;
  $('about-text').textContent=profile.about;
  $('service-list').replaceChildren(...profile.services.map((service,index)=>{
    const item=node('div','service'),copy=node('div');copy.append(node('h3','',service.title),node('p','',service.description));
    item.append(node('span','service-number',String(index+1).padStart(2,'0')),copy);return item;
  }));
  const featured=projects.find(project=>project.id===portfolio.featuredProjectId),metric=featured.metrics[0];
  $('hero-chart-title').textContent=metric.label+'의 변화';
  $('hero-chart-subtitle').textContent=featured.brand;
  $('hero-chart').replaceChildren(comparisonChart(metric));
  $('hero-change').textContent=metricChange(metric).label;
  $('hero-metric-label').textContent=metric.label+' · 전후 상대 변화';
  $('project-count').textContent=projects.length.toString().padStart(2,'0');
  $('category-count').textContent=categories(projects).length.toString().padStart(2,'0');
  $('year-count').textContent=new Set(portfolio.achievements.map(item=>item.year)).size.toString().padStart(2,'0');
  $('achievement-list').replaceChildren(...[...portfolio.achievements].sort((a,b)=>b.year-a.year).map(item=>{
    const entry=node('li');entry.append(node('span','year',String(item.year)),node('h3','',item.title),node('p','',item.description));return entry;
  }));
  $('contact-email-display').value=profile.email;
  $('copy-email').disabled=false;$('prepare-inquiry').disabled=false;
}

function renderFilters(){
  $('category-filters').replaceChildren(...['',...categories(portfolio.projects)].map(category=>{
    const button=node('button','filter-button',category||'전체');button.type='button';
    button.setAttribute('aria-pressed',String(category===selectedCategory));
    button.addEventListener('click',()=>{
      selectedCategory=category;
      for(const sibling of $('category-filters').children)sibling.setAttribute('aria-pressed',String(sibling===button));
      renderProjects();
    });
    return button;
  }));
}

function renderProjects(){
  if(!portfolio)return;
  const projects=filterProjects(portfolio.projects,{category:selectedCategory,query:$('project-query').value});
  $('project-result').textContent=`총 ${portfolio.projects.length}개 중 ${projects.length}개 프로젝트`;
  $('no-results').hidden=projects.length!==0;
  $('project-grid').replaceChildren(...projects.map(project=>{
    const card=node('article','project-card');
    const art=node('div',`project-art ${project.visual}`);art.setAttribute('aria-hidden','true');
    art.append(node('span','art-tagline',project.tagline),node('strong','art-brand',project.brand.split(' · ')[0]),node('span','art-decoration'));
    const body=node('div','project-body'),meta=node('div','project-meta');
    meta.append(node('span','category',project.category),node('span','project-year',String(project.year)));
    if(portfolio.demo)meta.append(node('span','demo-label','가상 사례'));
    const footer=node('div','project-footer'),metric=project.metrics[0];
    const kpi=node('div','project-kpi');kpi.append(node('strong','',metricChange(metric).label),node('small','',metric.label));
    const button=node('button','case-button','사례 보기 ↗');button.type='button';button.dataset.projectId=project.id;
    button.setAttribute('aria-label',project.title+' 사례 보기');button.setAttribute('aria-haspopup','dialog');
    button.addEventListener('click',()=>openProject(project));
    footer.append(kpi,button);body.append(meta,node('h3','',project.title),node('p','project-summary',project.summary),footer);
    card.append(art,body);return card;
  }));
}

function detailSection(title,content){
  const section=node('section','case-detail-section');section.append(node('h3','',title),content);return section;
}
function openProject(project){
  const content=[node('h2','case-dialog-title',project.title),node('p','case-dialog-subtitle',`${project.brand} · ${project.category} · ${project.year}`)];
  content[0].id='case-dialog-title';
  if(portfolio.demo)content.push(node('p','case-demo-note','개발 포트폴리오 표시를 확인하는 시험용 사례입니다. 아래 수치는 실제 측정 결과가 아닙니다.'));
  content.push(detailSection('담당 역할',node('p','',project.role)),detailSection('해결하려던 문제',node('p','',project.problem)));
  const actions=node('ol');actions.append(...project.actions.map(action=>node('li','',action)));
  content.push(detailSection('진행한 일',actions));
  for(const metric of project.metrics){
    const box=node('section','case-metric'),chart=node('div','comparison-chart');chart.append(comparisonChart(metric));
    box.append(node('h3','',metric.label),chart);
    const table=node('table','metric-table'),caption=node('caption','sr-only',metric.label+' 수치 비교');
    const header=node('tr');for(const label of ['개선 전','개선 후','상대 변화']){const th=node('th','',label);th.scope='col';header.append(th);}
    const row=node('tr');for(const value of [formatValue(metric.before,metric.unit),formatValue(metric.after,metric.unit),metricChange(metric).label])row.append(node('td','',value));
    const thead=node('thead'),tbody=node('tbody');thead.append(header);tbody.append(row);table.append(caption,thead,tbody);
    box.append(table,node('p','metric-change',metric.goal==='higher'?'높을수록 좋은 지표입니다.':'낮을수록 좋은 지표입니다.'));content.push(box);
  }
  content.push(detailSection('정리와 배운 점',node('p','',project.learning)));
  $('case-dialog-body').replaceChildren(...content);dialog.showModal();dialog.scrollTop=0;
}
$('close-case').addEventListener('click',()=>dialog.close());
$('project-query').addEventListener('input',renderProjects);
$('reset-filters').addEventListener('click',()=>{selectedCategory='';$('project-query').value='';renderFilters();renderProjects();$('project-query').focus();});

function closeMenu(){ $('main-nav').dataset.open='false';$('menu-toggle').setAttribute('aria-expanded','false'); }
$('menu-toggle').addEventListener('click',()=>{
  const open=$('main-nav').dataset.open!=='true';$('main-nav').dataset.open=String(open);$('menu-toggle').setAttribute('aria-expanded',String(open));
});
$('main-nav').addEventListener('click',event=>{if(event.target.closest('a'))closeMenu();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&$('main-nav').dataset.open==='true'){closeMenu();$('menu-toggle').focus();}});

$('copy-email').addEventListener('click',async()=>{
  if(!portfolio)return;
  try{await navigator.clipboard.writeText(portfolio.profile.email);$('copy-status').textContent='이메일 주소를 복사했습니다.';}
  catch{$('contact-email-display').focus();$('contact-email-display').select();$('copy-status').textContent='자동 복사를 사용할 수 없습니다. 선택한 주소를 Ctrl+C로 복사해 주세요.';}
});
const inquiryFields=['name','email','message'];
$('inquiry-form').addEventListener('input',()=>{
  $('inquiry-preview').hidden=true;$('compose-email').removeAttribute('href');$('draft-body').value='';$('draft-subject').textContent='';
  $('inquiry-error').textContent='';for(const field of inquiryFields)$('inquiry-'+field).removeAttribute('aria-invalid');
});
$('inquiry-form').addEventListener('submit',event=>{
  event.preventDefault();if(!portfolio)return;
  try{
    const input=Object.fromEntries(inquiryFields.map(field=>[field,$('inquiry-'+field).value]));
    const draft=inquiryDraft(portfolio.profile.email,input);
    $('inquiry-error').textContent='';for(const field of inquiryFields)$('inquiry-'+field).removeAttribute('aria-invalid');
    $('draft-subject').textContent=draft.subject;$('draft-body').value=draft.body;$('compose-email').href=draft.url;
    $('inquiry-preview').hidden=false;$('draft-body').focus();
  }catch(error){
    $('inquiry-preview').hidden=true;$('inquiry-error').textContent=error.message;
    const field=$('inquiry-'+error.field);if(field){field.setAttribute('aria-invalid','true');field.focus();}
  }
});

async function loadPortfolio(){
  if(loading)return;loading=true;$('retry-load').disabled=true;
  try{
    const response=await fetch('/content.json',{cache:'no-store'});if(!response.ok)throw new Error('자료를 읽을 수 없습니다.');
    portfolio=validatePortfolio(await response.json());selectedCategory='';$('project-query').value='';
    renderProfile();renderFilters();renderProjects();$('load-error').hidden=true;
  }catch{
    portfolio=undefined;$('load-error').hidden=false;$('hero-summary').textContent='포트폴리오 자료를 불러오지 못했습니다.';
    $('project-result').textContent='자료를 불러오지 못했습니다.';$('copy-email').disabled=true;$('prepare-inquiry').disabled=true;
  }finally{loading=false;$('retry-load').disabled=false;}
}
$('retry-load').addEventListener('click',loadPortfolio);
loadPortfolio();
