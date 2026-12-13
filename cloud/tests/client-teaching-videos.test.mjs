import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../../static/app.js',import.meta.url),'utf8');
const declarations=[...source.matchAll(/^(?:async )?function (\w+)\(/gm)];
const code=name=>{const i=declarations.findIndex(m=>m[1]===name);return source.slice(declarations[i].index,declarations[i+1]?.index??source.length);};
const constant=name=>source.match(new RegExp(`^const ${name}=[\\s\\S]*?\\n\\};?$|^const ${name}=.*;$`,'m'))[0];
const videos=JSON.parse(readFileSync(new URL('../../static/teaching-videos.json',import.meta.url),'utf8'));
const studyPathSource=readFileSync(new URL('../study-path.mjs',import.meta.url),'utf8');
const chapters=vm.runInNewContext('('+studyPathSource.match(/^const chapters=(\{[\s\S]*?\n\});$/m)[1]+')');
const c=vm.createContext({});
vm.runInContext([constant('chapterVideoConcepts').replace(/^const /,'var '),code('course'),code('review'),code('lessonCourse').split('const chapterVideoConcepts=')[0],code('videoTags'),code('problemTeachingVideos'),code('relatedTeachingVideos'),code('renderPickerVideos')].join('\n'),c);
const related=lesson=>Array.from(c.relatedTeachingVideos(lesson,videos),v=>v.id);
const concepts=id=>videos.find(v=>v.id===id).concepts;
const answers=(book,number)=>Array.from(c.problemTeachingVideos({study_path:{id:book,role:'main',number}},videos),v=>v.id);

test('each foundation stage pins its own clear demonstration, never a numbered solution or adjacent technique',()=>{
 for(const [chapter,id] of Object.entries({'数气与提子':'chen-2','连接':'wang-23','分断':'intro-049','双打吃':'intro-061','制造双打吃':'intro-103','征吃':'chen-12','制造征吃':'wang-04'})){
  const lesson={study_path:{role:'foundation',id:'beginner-tesuji',chapter,number:1},concept:'门吃',skill:'capture'};
  const picks=c.relatedTeachingVideos(lesson,[...videos].reverse());
  assert.equal(picks[0].id,id);
  assert.ok(picks.every(clip=>clip.teacher&&clip.width>=1000&&clip.height>=660&&(!clip.problems||clip.preview===chapter)));
  assert.equal(c.problemTeachingVideos(lesson,videos).length,0);
  assert.equal(c.relatedTeachingVideos(lesson,videos.filter(clip=>!picks.includes(clip))).length,0);
 }
});

test('闷吃 and 制造闷吃 have separate lessons and never fall back to 门吃 or 打吃',()=>{
 for(const [chapter,ids,bvid] of [
  ['闷吃',['andy-smother','smother-v1'],'BV1AJ4m1V7gL'],
  ['制造闷吃',['zhou-make-smother','make-smother-v1'],'BV15c411Z7yv']
 ]){
  const lesson={concept:'门吃',skill:'tsumego',study_path:{id:'beginner-tesuji',role:'main',chapter}};
  assert.deepEqual(related(lesson),ids);
  assert.deepEqual(related({concept:chapter}),ids);
  const [main,animation]=c.relatedTeachingVideos(lesson,[...videos].reverse());
  assert.deepEqual([main.id,animation.id],ids);
  assert.equal(main.url,`https://www.bilibili.com/video/${bvid}/`);
  assert.ok(main.title.includes(chapter)&&!main.supplement&&animation.original);
  assert.ok(main.teacher&&main.focus&&main.focus_seconds>0&&main.focus_seconds<main.duration_seconds);
  assert.ok(main.height>=720&&main.width>=1100);
  if(chapter==='闷吃')assert.ok(main.start_at_focus&&main.focus_seconds===212);
  assert.deepEqual(Array.from(c.relatedTeachingVideos(lesson,videos.filter(video=>!video.teacher)),video=>video.id),[animation.id]);
 }
 for(const chapter of ['门吃','关门吃']){
  for(const lesson of [{concept:chapter},{concept:'叫吃',study_path:{id:'beginner-tesuji',role:'main',chapter}}]){
   assert.deepEqual(related({...lesson,skill:'tsumego'}).sort(),['chen-10','gate','peiqi-7']);
  }
 }
 for(const concept of ['打吃','叫吃']){
  const ids=related({concept});
  assert.ok(ids.length&&ids.every(id=>concepts(id).includes('atari')));
 }
 assert.deepEqual(answers('beginner-tesuji',241),[]);
});

test('book and chapter pin the lesson before ranking, even for identically named chapters',()=>{
 const expected={
  'beginner-tesuji':'andy-smother zhou-make-smother chen-11 wang-05 sha-02 atari-capture chen-14 wang-06 chen-15 wang-07 chen-16 chenchen-first-line chenchen-second-line chenchen-third-line wang-26 sha-11',
  'intermediate-tesuji':'race-two race-extend-liberties race-three chen-40 gu-63 chen-38 sha-35 chen-62 chen-63 chen-66 chen-67 chen-53 race-two chen-41 wang-23 wang-24 kaodan wide-ladder',
  'beginner-life':'chen-30 wang-13 wang-14 eyes chen-30 wang-14 gu-50 sha-08 gu-42 gu-43 chen-33 sha-37 wang-18 wang-19 wang-17 sha-37 chen-31'
 };
 for(const [id,rows] of Object.entries(chapters)){
  const first=expected[id].split(' ');
  assert.equal(first.length,rows.length);
  rows.forEach(([chapter,number],index)=>{
   const lesson={study_path:{role:'main',id,chapter,number},concept:'门吃'};
   const match=c.lessonCourse(lesson);
   const picks=Array.from(c.relatedTeachingVideos(lesson,[...videos].reverse()));
   assert.deepEqual(picks.map(video=>video.id),Array.from(match.ids),chapter);
   assert.equal(picks[0].id,first[index],chapter);
   assert.ok(match.prompt&&picks.every(video=>!video.problems));
   assert.deepEqual(Array.from(c.relatedTeachingVideos(lesson,[])),[]);
  });
 }
 const byNumber=(id,chapter,number)=>related({study_path:{role:'main',id,chapter,number}})[0];
 for(const [number,video] of [[420,'atari-capture'],[421,'wang-26'],[445,'sha-11'],[457,'wang-26']])assert.equal(byNumber('beginner-tesuji','杀棋',number),video);
 for(const [number,video] of [[303,'gu-43'],[304,'gu-44'],[307,'gu-43'],[312,'gu-44']])assert.equal(byNumber('beginner-life','五格六格眼位',number),video);
 assert.deepEqual(related({study_path:{role:'extra'},skill:'tsumego'}),[]);
});

test('missing printed problems have separate video previews that cannot change the active exercise',()=>{
 const elements=new Map(),played=[];
 c.$=id=>{
  if(!elements.has(id))elements.set(id,{dataset:{},replaceChildren(...items){this.items=items;}});
  return elements.get(id);
 };
 c.textEl=(tag,textContent)=>({tag,textContent});
 c.teachingVideos=videos;
 c.state={lesson:{id:'six'}};
 c.openTeachingVideo=video=>played.push(video.id);
 const chapter={items:[{study_path:{role:'main',id:'beginner-tesuji',chapter:'闷吃',number:241}}]};
 c.renderPickerVideos({id:'beginner-tesuji',chapters:[chapter]},chapter);
 assert.equal(c.$('picker-intro').dataset.gap,'yes');
 const previews=c.$('picker-intro-list').items;
 assert.equal(previews.length,16);
 assert.match(previews[0].textContent,/1–6.*连接/);
 previews[0].onclick();c.$('picker-video').onclick();
 assert.deepEqual(played,['intro-001','andy-smother']);
 for(const number of [25,30,43,48,109,240])assert.deepEqual(answers('beginner-tesuji',number),[]);
 assert.deepEqual(answers('beginner-tesuji',1),['intro-001']);
 c.renderPickerVideos({id:'beginner-life',chapters:[chapter]},chapter);
 assert.equal(c.$('picker-intro').dataset.gap,'');
 const shapes={items:[303,304].map(number=>({id:number===304?'six':'five',study_path:{id:'beginner-life',role:'main',chapter:'五格六格眼位',number}}))};
 c.renderPickerVideos({id:'beginner-life',chapters:[shapes]},shapes);
 c.$('picker-video').onclick();
 assert.equal(played.at(-1),'gu-44');
});

test('every chapter of the three books has an explicit video mapping backed by the catalog',()=>{
 const known=new Set(videos.flatMap(v=>v.concepts));
 for(const [book,list] of Object.entries(chapters))for(const [chapter] of list){
  const mapped=c.chapterVideoConcepts[chapter];
  assert.ok(Array.isArray(mapped),`${book} · ${chapter} 没有视频映射`);
  for(const concept of mapped)assert.ok(known.has(concept),`${chapter} 映射的 ${concept} 没有视频`);
  const ids=related({concept:chapter,skill:'tsumego'});
  assert.equal(ids.length>0,mapped.length>0,`${chapter} 推荐数量与映射不符`);
  for(const id of ids)assert.ok(concepts(id).some(x=>mapped.includes(x)),`${chapter} 推荐了无关视频 ${id}`);
 }
});
test('a 做眼 problem no longer falls back to unrelated tsumego videos',()=>{
 const ids=related({concept:'做眼',skill:'tsumego'});
 assert.equal(ids.length,3);assert.ok(ids.every(id=>concepts(id).includes('make_eyes')));assert.ok(!ids.includes('net'));
 assert.ok(related({concept:'破眼',skill:'tsumego'}).every(id=>concepts(id).includes('destroy_eyes')));
 assert.deepEqual(related({concept:'综合运用',skill:'tsumego'}),[]);
});
test('specific concepts stay separate and only untagged lessons use skill fallback',()=>{
 for(const [topic,id] of [['二气杀二气','race-two'],['三气杀三气','race-three'],['制造倒扑','wang-06'],['制造枷吃','wang-05']]){
  assert.deepEqual(related({concept:topic,skill:'tsumego'}),[id]);
 }
 assert.ok(related({skill:'escape'}).length>0);
 assert.ok(related({skill:'tsumego'}).every(id=>concepts(id).some(x=>['life_shapes','eyes'].includes(x))));
});
test('catalog entries are unique and play only from the private video route',()=>{
 assert.equal(new Set(videos.map(v=>v.id)).size,videos.length);
 for(const v of videos){
  assert.equal(v.playback_url,`/api/videos/${v.id}${v.original?'':'-hd'}.mp4`);
  if(!v.original)assert.ok(Math.min(v.width,v.height)>=390&&Math.max(v.width,v.height)>=640,v.id);
  if(v.original){assert.equal(v.url,undefined);assert.equal(v.author,'小棋老师');}
  else assert.match(v.url,/^https:\/\/www\.bilibili\.com\/video\/BV\w+\/(\?p=\d+)?$/);
  if(v.problems){assert.ok(Object.hasOwn(chapters,v.book));assert.ok(v.problems[0]<=v.problems[1]);assert.deepEqual(v.concepts,[]);}else assert.ok(v.concepts.length>0);
 }
});
test('per-problem explanations match only their own book and problem, never by concept',()=>{
 assert.ok(answers('intermediate-tesuji',1).length>0);
 for(let n=1;n<=768;n++)if(n!==421)assert.ok(answers('intermediate-tesuji',n).length>0,`第二本第 ${n} 题没有逐题讲解`);
 assert.deepEqual(answers('beginner-life',65),[]);assert.ok(answers('beginner-life',403).length>0);
 assert.deepEqual(answers('beginner-tesuji',403),[]);
 assert.deepEqual(Array.from(c.problemTeachingVideos({study_path:{id:'intermediate-tesuji',role:'supplement',number:5}},videos)),[]);
 for(const [chapter] of Object.values(chapters).flat())for(const id of related({concept:chapter,skill:'tsumego'}))assert.ok(!videos.find(v=>v.id===id).problems,`${chapter} 按概念推荐了逐题讲解 ${id}`);
});

test('videos play in the app both standalone and behind a gateway that prefixes quoted root paths',()=>{
 // The same rewrite xixi's /go/ gateway applies to the app's scripts and catalog.
 const prefix=text=>text.replace(/(["'`])(\/(?!\/)[^"'`\r\n]*?)\1/g,(m,q,path)=>`${q}/go${path}${q}`);
 for(const [script,catalog] of [[code('teachingPlaybackUrl'),videos],[prefix(code('teachingPlaybackUrl')),JSON.parse(prefix(JSON.stringify(videos)))]]){
  const v=vm.createContext({URL,location:{origin:'https://family.example'}});vm.runInContext(script,v);
  assert.equal(catalog.filter(video=>v.teachingPlaybackUrl(video)).length,catalog.length);
  assert.equal(v.teachingPlaybackUrl({playback_url:'https://other.example/api/videos/x.mp4'}),null);
  assert.equal(v.teachingPlaybackUrl({playback_url:catalog[0].playback_url.replace('.mp4','.mp4?x=1')}),null);
 }
});
