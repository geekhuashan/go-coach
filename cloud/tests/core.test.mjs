import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {play,group,key,boardFor} from '../rules.mjs';
import {validateLesson,learning} from '../curriculum.mjs';
import {blank,lessonState,applyAction,sequenceNode,computerTurn,publicState,sgf} from '../game.mjs';
import {authenticated,makeSession,digest,encrypt,decrypt} from '../auth.mjs';
const catalog=JSON.parse(readFileSync(new URL('../builtin-lessons.json',import.meta.url)));
const profiles=[{id:'parent',name:'我'},{id:'child',name:'宝宝'}];
function ctx(extra={}){return {profileId:'parent',profiles,catalog,helped:[],runs:{},evidence:[],recent:[],learning:learning(catalog,[]),...extra};}
function action(s,a,c=ctx()){return applyAction(s,a,c);}
test('9 and 19 rules share captures, suicide, positional superko and SGF size',()=>{
 for(const size of [9,19]){const s=blank(size);s.board[0][0]=2;s.board[0][1]=1;const result=play(s.board,0,1,1);assert.equal(result.captured,1);assert.equal(result.board[0][0],0);assert.throws(()=>play(s.board,0,1,1,[key(result.board)]));assert.match(sgf(s),new RegExp(`SZ\\[${size}\\]`));}
 const b=blank().board;b[0][1]=2;b[1][0]=2;assert.throws(()=>play(b,0,0,1));
});
test('every authored tactical branch validates and can be solved without exposing its tree',()=>{
 for(const original of catalog.filter(l=>l.sequence)){
  const l=validateLesson(original,{trustedAuthored:true});let s=lessonState(l),context=ctx();let completed=false;
  for(let i=0;i<31&&!s.lesson_attempted;i++){const n=sequenceNode(s).children[0];const result=action(s,{type:'play',x:n.move[0],y:n.move[1]},context);s=result.state;if(result.event){assert.equal(result.event.correct,true);completed=true;}}
  assert.equal(completed,true,l.id);assert.equal(s.lesson_progress.status,'solved');assert.equal(publicState(s).lesson.tree,undefined);assert.equal(publicState(s).lesson.objective,undefined);
  if(l.objective.kind==='authored_solution')assert.match(s.assessment.summary,/参考答案/);
 }
});
test('unlisted legal moves do not grade as wrong and abandoning a sequence records help',()=>{
 const l=catalog.find(l=>l.sequence&&l.difficulty===5&&l.skill==='capture');let s=lessonState(l);const n=sequenceNode(s).children[0];let r=action(s,{type:'play',x:n.move[0],y:n.move[1]});assert.equal(r.event,null);assert.equal(r.state.moves.length,2);
 r=action(r.state,{type:'new',size:19,match_mode:'two_player',black_profile_id:'parent',white_profile_id:'child'});assert.ok(r.helped.includes(l.id));
 s=lessonState(l);const known=s.lesson.tree.children.map(c=>c.move.join(','));let alternative;for(let y=0;y<s.size&&!alternative;y++)for(let x=0;x<s.size&&!alternative;x++)if(!known.includes([x,y].join(',')))try{play(s.board,x,y,s.to_play);alternative={x,y};}catch{}
 r=action(s,{type:'play',...alternative});assert.equal(r.event,null);assert.equal(r.state.assessment.correct,null);assert.equal(r.state.lesson_progress.status,'unlisted');assert.ok(r.helped.includes(l.id));
});
test('undo returns sequence to learner decision and cannot retain a pending result',()=>{
 const l=catalog.find(l=>l.sequence&&l.skill==='capture');let s=lessonState(l),n=sequenceNode(s).children[0];s=action(s,{type:'play',x:n.move[0],y:n.move[1]}).state;s=action(s,{type:'undo'}).state;assert.equal(s.move_number,0);assert.equal(s.assisted,true);
 s=action(blank(),{type:'new',match_mode:'two_player'}).state;s=action(s,{type:'play',x:0,y:0}).state;s=action(s,{type:'propose_result',winner:'black'}).state;assert.ok(s.match.result_proposal);s=action(s,{type:'undo'}).state;assert.equal(s.match.result_proposal,undefined);assert.throws(()=>action(s,{type:'confirm_result'},ctx({profileId:'child'})));
});
test('two passes do not invent result; confirmation requires other participant; resign is explicit',()=>{
 let s=action(blank(),{type:'new',match_mode:'two_player'}).state;s=action(s,{type:'pass'}).state;s=action(s,{type:'pass'}).state;assert.equal(s.ended,true);assert.equal(s.match.result,undefined);s=action(s,{type:'propose_result',winner:'white'}).state;assert.throws(()=>action(s,{type:'confirm_result'}));s=action(s,{type:'confirm_result'},ctx({profileId:'child'})).state;assert.equal(s.match.result.winner,'white');assert.deepEqual(s.match.result.confirmed_by,['parent','child']);
 s=action(blank(),{type:'new',match_mode:'human_ai',human_color:2,size:19}).state;s=action(s,{type:'resign'}).state;assert.equal(s.match.result.winner,'black');
});
test('human-ai denies user move on computer turn; undo returns human decision',()=>{
 let s=action(blank(),{type:'new',match_mode:'human_ai',human_color:2,size:19}).state;assert.throws(()=>action(s,{type:'play',x:0,y:0}));s=action(s,{type:'ai_move'},ctx({aiMove:{x:3,y:3}})).state;s=action(s,{type:'play',x:15,y:15}).state;s=action(s,{type:'ai_move'},ctx({aiMove:{x:15,y:3}})).state;s=action(s,{type:'undo'}).state;assert.equal(s.to_play,2);assert.equal(s.move_number,1);
});
test('an off-answer sequence becomes a persistent KataGo playout with paired undo and passes',()=>{
 const l=catalog.find(l=>l.id==='ggg-easy-01');let s=lessonState(l),alternative;
 for(let y=0;y<s.size&&!alternative;y++)for(let x=0;x<s.size&&!alternative;x++)if(!l.tree.children.some(c=>c.move[0]===x&&c.move[1]===y))try{play(s.board,x,y,s.to_play);alternative={x,y};}catch{}
 let r=action(s,{type:'play',...alternative});s=r.state;assert.equal(r.event,null);assert.equal(s.lesson_playout,true);assert.equal(s.lesson_attempted,true);assert.equal(s.lesson_progress.status,'unlisted');assert.equal(s.to_play,3-s.initial_player);assert.equal(s.moves.length,1);assert.equal(computerTurn(s),true);
 const legalPoint=state=>{for(let y=0;y<state.size;y++)for(let x=0;x<state.size;x++)try{play(state.board,x,y,state.to_play,[key(state.board),...state.history.map(h=>key(h.board))]);return {x,y};}catch{}throw new Error('no legal point');};
 s=action(s,{type:'ai_move'},ctx({aiMove:legalPoint(s)})).state;assert.equal(s.lesson_progress.status,'exploring');assert.equal(s.moves.length,2);assert.equal(computerTurn(s),false);
 r=action(s,{type:'play',...legalPoint(s)});s=r.state;assert.equal(r.event,null);assert.equal(s.moves.length,3);assert.equal(computerTurn(s),true);
 s=action(s,{type:'ai_move'},ctx({aiMove:legalPoint(s)})).state;assert.equal(s.moves.length,4);s=action(s,{type:'undo'}).state;assert.equal(s.moves.length,2);assert.equal(s.to_play,s.initial_player);assert.equal(s.lesson_playout,true);
 s=action(s,{type:'pass'}).state;assert.equal(computerTurn(s),true);s=action(s,{type:'ai_move'},ctx({aiMove:{pass:true}})).state;assert.equal(s.ended,true);assert.equal(s.lesson_progress.status,'ended');
 s=action(s,{type:'undo'}).state;assert.equal(s.ended,false);assert.equal(s.passes,0);assert.equal(s.moves.length,2);assert.equal(s.to_play,s.initial_player);
 s=action(s,{type:'retry'}).state;assert.equal(s.lesson_playout,false);assert.equal(s.move_number,0);assert.equal(s.lesson_attempted,false);
});
test('a wrong one-move answer is recorded once, then continues without regrading',()=>{
 const l=catalog.find(l=>l.id==='escape-1-1');let s=lessonState(l),r=action(s,{type:'play',x:0,y:0});s=r.state;
 assert.equal(r.event?.correct,false);assert.equal(s.lesson_playout,true);assert.equal(computerTurn(s),true);
 s=action(s,{type:'ai_move'},ctx({aiMove:{x:1,y:0}})).state;r=action(s,{type:'play',x:2,y:0});s=r.state;assert.equal(r.event,null);assert.equal(s.assessment.correct,null);assert.equal(computerTurn(s),true);
 const correct=action(lessonState(l),{type:'play',x:2,y:4});assert.equal(correct.event.correct,true);assert.equal(correct.state.lesson_playout,true);assert.equal(correct.state.lesson_result.correct,true);assert.equal(correct.state.lesson_attempted,true);
});
test('undo clears playout state from legacy history snapshots',()=>{
 const l=catalog.find(l=>l.id==='escape-1-1');let s=action(lessonState(l),{type:'play',x:0,y:0}).state;
 delete s.history[0].lesson_playout;
 s=action(s,{type:'undo'}).state;
 assert.equal(s.lesson_playout,false);assert.equal(s.lesson_attempted,false);assert.equal(s.lesson_progress,undefined);assert.equal(s.move_number,0);
 const retried=action(s,{type:'play',x:2,y:4});assert.equal(retried.event.correct,true);assert.equal(retried.state.lesson_playout,true);assert.equal(retried.state.lesson_result.correct,true);
});
test('an invalid playout flag cannot bypass an unanswered or solved lesson',()=>{
 const l=catalog.find(l=>l.id==='escape-1-1');let s=lessonState(l);s.lesson_playout=true;
 assert.equal(computerTurn(s),false);let r=action(s,{type:'play',x:2,y:4});assert.equal(r.event.correct,true);assert.equal(r.state.lesson_playout,true);assert.equal(r.state.lesson_result.correct,true);
 r.state.lesson_playout=true;assert.equal(computerTurn(r.state),true);const continued=action(r.state,{type:'play',x:0,y:0});assert.equal(continued.event,null);assert.equal(continued.state.lesson_result.correct,true);
});
test('assisted first evidence cannot become independent by repeated correct attempts',()=>{
 const records=[1,2,3].map(i=>({lesson_id:`capture-1-${i}`,correct:true,assisted:true,attempt_no:1}));const stat=learning(catalog,records).skills.find(s=>s.id==='capture');assert.equal(stat.next_difficulty,1);assert.equal(stat.independent_attempts,0);
});
test('signed household session rejects tampering and foreign household; AES-GCM roundtrips',async()=>{
 const env={HOUSEHOLD_ID:'test',SESSION_SECRET:'unit-only-secret-material-32-characters-long'};const token=await makeSession(env),req=value=>new Request('https://go.example/api/state',{headers:{Cookie:'go_session='+value}});assert.equal(await authenticated(req(token),env),true);assert.equal(await authenticated(req(token+'x'),env),false);assert.equal(await authenticated(req(token),{...env,HOUSEHOLD_ID:'other'}),false);const encrypted=await encrypt('unit-only-api-key',env.SESSION_SECRET);assert.ok(!encrypted.includes('unit-only'));assert.equal(await decrypt(encrypted,env.SESSION_SECRET),'unit-only-api-key');await assert.rejects(decrypt(encrypted,env.SESSION_SECRET+'different'));
});
test('reference solution replays from initial board, restores unlisted move and cannot award XP',()=>{
 const l=catalog.find(l=>l.sequence&&l.size===19),initial=lessonState(l);let s=initial;
 let alternative;for(let y=0;y<s.size&&!alternative;y++)for(let x=0;x<s.size&&!alternative;x++)if(!l.tree.children.some(c=>c.move[0]===x&&c.move[1]===y))try{play(s.board,x,y,s.to_play);alternative={x,y};}catch{}
 const unlisted=action(s,{type:'play',...alternative});s=unlisted.state;let r=action(s,{type:'solution'},ctx({helped:unlisted.helped}));assert.equal(r.event,null);assert.equal(r.state.demo_step,1);assert.equal(r.state.moves.length,1);assert.ok(r.state.assisted);assert.ok(r.helped.includes(l.id));assert.equal(publicState(r.state)._demo_moves,undefined);assert.equal(publicState(r.state).lesson.tree,undefined);assert.ok(publicState(r.state).lesson.focus_bounds);
 while(r.state.demo_step<r.state.demo_total){r=action(r.state,{type:'demo_next'},ctx({helped:r.helped}));assert.equal(r.event,null);}
 r=action(r.state,{type:'restore_demo'},ctx({helped:r.helped}));assert.deepEqual(r.state.board,s.board);assert.equal(r.state.lesson_progress.status,'unlisted');assert.ok(r.state.assisted);
});
test('switching a partial sequence into review immediately includes and restarts that lesson',()=>{
 const l=catalog.find(l=>l.id==='tactic-short-ladder');let r=action(lessonState(l),{type:'play',x:l.tree.children[0].move[0],y:l.tree.children[0].move[1]});assert.equal(r.state.lesson_attempted,false);assert.equal(r.state.moves.length,2);
 r=action(r.state,{type:'practice_mode',mode:'review'});assert.equal(r.state.lesson.id,l.id);assert.equal(r.state.moves.length,0);assert.ok(r.helped.includes(l.id));assert.ok(r.state.assisted);
});
test('base variants are limited by family without deleting historical evidence or custom puzzles',async()=>{
 const {availableLesson,practice,recommend}=await import('../curriculum.mjs');const visible=catalog.filter(availableLesson);assert.equal(visible.length,492);
 for(const skill of ['escape','capture','connect','cut'])for(const [difficulty,count]of [[1,3],[2,5]])assert.equal(visible.filter(l=>l.family_id===`${skill}-${difficulty}`).length,count);
 assert.ok(availableLesson({id:'escape-1-9'}));assert.ok(availableLesson({id:'imported',family_id:'escape-1',variant:8}));assert.ok(availableLesson({id:'escape-1-8',sequence:true}));
 const evidence=[{lesson_id:'escape-1-8',correct:true,assisted:false,attempt_no:1}];const stats=learning(catalog,evidence);assert.equal(stats.independent_correct,1);assert.ok(catalog.find(l=>l.id==='escape-1-8'));
 assert.ok(availableLesson(recommend(catalog,evidence,stats,evidence,'escape-1-8')));
 const p=practice(ctx({evidence,helped:['escape-1-8']}),'escape-1-8','sequential',true);assert.equal(p.total,75);assert.equal(p.next_id,'escape-2-1');assert.equal(practice(ctx({helped:['escape-1-8']}),null,'review').review_count,0);
});
test('recent independent streaks reduce frequency, errors reinforce then rotate, and assistance cannot fake mastery',async()=>{
 const {recommend}=await import('../curriculum.mjs');const attempt=(id,correct,assisted=false)=>({lesson_id:id,correct,assisted,attempt_no:1});
 const wins=['escape-1-1','escape-1-2','escape-1-3'].map(id=>attempt(id,true));let r=recommend(catalog,wins,learning(catalog,wins),[...wins].reverse(),'escape-1-3');assert.notEqual(r.skill,'escape');assert.equal(r.adjustment.kind,'reduce_frequency');assert.match(r.reason,/连续做对3道不同题/);
 const losses=[attempt('escape-2-1',false),attempt('escape-2-2',false)];r=recommend(catalog,losses,learning(catalog,losses),[...losses].reverse(),'escape-2-2');assert.equal(r.skill,'escape');assert.equal(r.difficulty,1);assert.equal(r.adjustment.kind,'reinforce');assert.match(r.reason,/降低难度/);
 losses.push(attempt('escape-1-1',false));r=recommend(catalog,losses,learning(catalog,losses),[...losses].reverse(),'escape-1-1');assert.notEqual(r.skill,'escape');assert.equal(r.adjustment.kind,'rotate');
 const helped=wins.map(a=>({...a,assisted:true}));r=recommend(catalog,helped,learning(catalog,helped),[...helped].reverse());assert.notEqual(r.adjustment.kind,'reduce_frequency');assert.equal(learning(catalog,helped).independent_correct,0);
 const retried=wins.map(a=>({...a,attempt_no:2}));r=recommend(catalog,wins,learning(catalog,wins),[...retried].reverse());assert.equal(r.adjustment.kind,'reduce_frequency');
 const interleaved=wins.flatMap(a=>[{...a,correct:false},{...a,attempt_no:2}]);r=recommend(catalog,wins,learning(catalog,wins),[...interleaved].reverse());assert.notEqual(r.adjustment.kind,'reduce_frequency');
 const interruptedLosses=[{...wins[0],correct:false},{...wins[1],correct:false},wins[0],{...wins[0],correct:false},{...wins[0],lesson_id:'capture-1-1',correct:true}];r=recommend(catalog,wins,learning(catalog,wins),[...interruptedLosses].reverse());assert.notEqual(r.adjustment.kind,'reinforce');
 const repeated=[wins[0],wins[0],wins[0]];r=recommend(catalog,[wins[0]],learning(catalog,[wins[0]]),repeated);assert.notEqual(r.adjustment.kind,'reduce_frequency');
 r=recommend(catalog,[],learning(catalog,[]),[{lesson_id:'escape-1-1',correct:null}]);assert.equal(r.adjustment.kind,'balanced');assert.equal(r.skill,'escape');
});
test('concept-specific mastery leaves other capture concepts available',async()=>{
 const {recommend}=await import('../curriculum.mjs'),base=catalog.find(l=>l.sequence&&l.difficulty===3);const book=[1,2,3].map(n=>({...base,id:'edge-test-'+n,concept:'edge_chase'}));book.push({...base,id:'ladder-test',concept:'ladder'});
 const wins=book.slice(0,3).map(l=>({lesson_id:l.id,correct:true,assisted:false,attempt_no:1}));const stats=learning(book,wins);let r=recommend(book,wins,stats,[...wins].reverse());assert.equal(r.concept,'ladder');assert.equal(r.skill,'capture');assert.match(r.reason,/边线追吃/);assert.equal(r.adjustment.kind,'reduce_frequency');
});

test('private book answers require verified provenance, replay legally and hide answer trees',()=>{
 const value={id:'private-book-test',title:'书题',prompt:'黑先',hint:'算应手',size:9,skill:'tsumego',sequence:true,difficulty:2,to_play:1,stones:[{x:0,y:0,color:2}],objective:{kind:'authored_solution'},source:{kind:'book',usage:'household_private',answer_verified:true,title:'手筋书',page:'12',problem:'001',note:'答案第40页'},tree:{children:[{move:[1,0],explanation:'作者正确解',result:'success',author_verdict:'correct',children:[]}]}};
 const clean=validateLesson(value);assert.deepEqual(clean.source,value.source);
 for(const field of ['usage','answer_verified','title','page','problem']){const bad=structuredClone(value);delete bad.source[field];assert.throws(()=>validateLesson(bad),field);}
 for(const [field,v] of [['answer_verified','true'],['answer_verified',1],['usage','public'],['title',' '],['page',null],['problem',false]]){const bad=structuredClone(value);bad.source[field]=v;assert.throws(()=>validateLesson(bad),field);}
 const illegal=structuredClone(value);illegal.tree.children[0].move=[0,0];assert.throws(()=>validateLesson(illegal));
 const unmarked=structuredClone(value);delete unmarked.tree.children[0].author_verdict;assert.throws(()=>validateLesson(unmarked));
 const initial=lessonState(clean);assert.equal(publicState(initial).lesson.tree,undefined);assert.equal(publicState(initial).lesson.objective,undefined);
 const result=action(initial,{type:'play',x:1,y:0},ctx({catalog:[clean]}));assert.equal(result.state.lesson_progress.status,'solved');assert.equal(result.event.correct,true);assert.match(result.state.assessment.summary,/参考答案/);assert.equal(publicState(result.state).lesson.tree,undefined);
});

test('private book stone-selection problems hide targets and grade exact sets without moves',()=>{
 const value={id:'private-selection-test',title:'选择白子',prompt:'找出需要逃跑的白子。',hint:'先数气。',size:9,skill:'escape',sequence:false,difficulty:1,to_play:1,stones:[{x:1,y:1,color:1},{x:2,y:1,color:2},{x:3,y:1,color:2}],marks:[{x:1,y:1,label:'▲'}],objective:{kind:'select_stones',targets:[[2,1]]},source:{kind:'book',usage:'household_private',answer_verified:true,title:'手筋书',page:'71',problem:'385'}};
 const clean=validateLesson(value),visible=publicState(lessonState(clean));assert.equal(clean.sequence,false);assert.equal(clean.tree,undefined);assert.equal(visible.lesson.objective,undefined);assert.equal(visible.lesson.interaction,'select_stones');assert.equal(visible.lesson.selection_color,2);assert.deepEqual(visible.lesson.marks,[{x:1,y:1,label:'▲'}]);
 let initial=lessonState(clean);assert.throws(()=>action(initial,{type:'play',x:0,y:0},ctx({catalog:[clean]})),/点选白子/);assert.throws(()=>action(initial,{type:'submit_selection',points:[[2,1],[2,1]]},ctx({catalog:[clean]})),/重复/);
 let result=action(initial,{type:'submit_selection',points:[[3,1]]},ctx({catalog:[clean]}));assert.equal(result.event.correct,false);assert.equal(result.event.move,null);assert.equal(result.state.lesson_progress.status,'failed');assert.equal(result.state.lesson_playout,true);assert.equal(result.state.lesson_result.correct,false);assert.deepEqual(result.state.marks,[{x:1,y:1,label:'▲'},{x:3,y:1,label:'已选'}]);
 result=action(result.state,{type:'retry'},ctx({catalog:[clean]}));assert.equal(result.state.lesson_attempted,false);assert.deepEqual(result.state.marks,[{x:1,y:1,label:'▲'}]);
 result=action(result.state,{type:'submit_selection',points:[[2,1]]},ctx({catalog:[clean]}));assert.equal(result.event.correct,true);assert.equal(result.state.lesson_progress.status,'solved');assert.deepEqual(result.state.marks,[{x:1,y:1,label:'▲'},{x:2,y:1,label:'△'}]);assert.equal(publicState(result.state).lesson.objective,undefined);
 for(const change of ['source','marks','tree']){const bad=structuredClone(value);if(change==='source')bad.source.answer_verified=false;else if(change==='marks')bad.marks=[{x:2,y:1,label:'△'}];else bad.tree={children:[]};assert.throws(()=>validateLesson(bad));}
});

test('sequential books continue across chapters without mixing catalogs or clearing evidence',async()=>{
 const {practice}=await import('../curriculum.mjs');
 const base=catalog.find(l=>!l.sequence&&available(l));function available(l){return l.id==='escape-1-1';}
 const book=[10,2,1].map(n=>({...structuredClone(base),id:`private-${n}`,source:{kind:'book',title:'我的手筋书',problem:String(n)},concept:n===10?'第二章':'第一章'}));
 const other={...base,id:'other-book',source:{kind:'book',title:'别的书',problem:'1'}};
 const c=ctx({catalog:[base,other,...book],runs:{_practice_mode:'sequential'},completed:['private-1','private-2'],evidence:[{lesson_id:'private-1',correct:true,assisted:true}]});const original=structuredClone(c);
 let p=practice(c,'private-2','sequential',true);assert.equal(p.total,3);assert.equal(p.completed,2);assert.equal(p.current_index,2);assert.equal(p.next_id,'private-10');assert.equal(p.book_title,'我的手筋书');assert.equal(p.chapter,'第一章');assert.deepEqual(c,original);
 let r=action(lessonState(book.find(l=>l.id==='private-2')),{type:'next_lesson'},c);assert.equal(r.state.lesson.id,'private-10');assert.equal(r.state.lesson.concept,'第二章');assert.deepEqual(c,original);
 c.completed.push('private-10');r=action(r.state,{type:'next_lesson'},c);assert.equal(r.state.lesson.id,'private-10');assert.match(r.state.message,/已导入的题目全部完成/);assert.equal(practice(c,'private-10').book_complete,true);
 assert.equal(practice(c,base.id).total,1);assert.equal(practice(c,base.id).book_title,undefined);
 for(const mode of ['recommended','review']){p=practice(c,'private-10',mode);assert.equal(p.total,5);assert.equal(p.book_title,undefined);}
});
test('sequential curriculum does not jump into Go Game Guru, which continues by difficulty',async()=>{
 const {availableLesson,practice}=await import('../curriculum.mjs');
 const original=catalog.filter(l=>availableLesson(l)&&l.source?.kind!=='licensed'&&l.source?.kind!=='book');
 let p=practice(ctx(),'tactic-two-stone-ladder','sequential',true);
 assert.equal(p.total,original.length);assert.equal(p.next_id?.startsWith('tactic-'),true);assert.equal(p.book_title,undefined);assert.notEqual(p.next_id?.startsWith('ggg-'),true);
 p=practice(ctx({completed:original.map(l=>l.id)}),'tactic-two-stone-ladder','sequential',true);
 assert.equal(p.next_id,null);assert.equal(p.remaining,0);
 const r=action(lessonState(catalog.find(l=>l.id==='tactic-two-stone-ladder')),{type:'next_lesson'},ctx({runs:{_practice_mode:'sequential'},completed:original.map(l=>l.id)}));
 assert.equal(r.state.lesson.id,'tactic-two-stone-ladder');assert.match(r.state.message,/本轮题目已全部通关/);
 p=practice(ctx(),'ggg-easy-140','sequential',true);
 assert.equal(p.book_title,'Go Game Guru Weekly Go Problems');assert.equal(p.chapter,'基础');assert.equal(p.next_id,'ggg-intermediate-01');assert.equal(p.total,417);
});
