import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {teacherReplay,teacherResponse} from '../teacher-replay.mjs';
import {blank,lessonState,applyAction} from '../game.mjs';
import {play} from '../rules.mjs';
const lessons=JSON.parse(readFileSync(new URL('../builtin-lessons.json',import.meta.url)));

test('basic answer is legal, explained and leaves the exercise untouched',()=>{
 const state=lessonState(lessons.find(lesson=>lesson.id==='escape-1-1')),saved=structuredClone(state),replay=teacherReplay(state);
 assert.equal(replay.source,'rules');assert.equal(replay.steps.length,1);assert.deepEqual(replay.initial_board,state.board);
 const step=replay.steps[0];assert.deepEqual(step.move,{x:2,y:4,color:1});assert.deepEqual(step.board,play(state.board,2,4,1).board);assert.match(step.text,/解除打吃/);assert.ok(step.marks.length>=2);assert.deepEqual(state,saved);
});
test('reference sequence and model captions keep program-owned board and moves',()=>{
 const lesson=lessons.find(lesson=>lesson.tree),state=lessonState(lesson),replay=teacherReplay(state);assert.ok(replay.steps.length);
 const original=structuredClone(replay);const reply=teacherResponse(JSON.stringify({text:'从第一手看起。',steps:[{index:1,text:'先占住这一口气。',move:{x:18,y:18},board:[]}]}),replay);
 assert.equal(reply.text,'从第一手看起。');assert.equal(reply.replay.steps[0].text,'先占住这一口气。');assert.deepEqual(reply.replay.steps[0].move,original.steps[0].move);assert.deepEqual(reply.replay.steps[0].board,original.steps[0].board);
 assert.equal(teacherResponse('旧模型返回文字。',teacherReplay(state)).text,'旧模型返回文字。');
});
test('recent actual play reconstructs passes and rejects missing or inconsistent history',()=>{
 let state=blank();state=applyAction(state,{type:'play',x:2,y:2},{profileId:'parent'}).state;state=applyAction(state,{type:'pass'},{profileId:'parent'}).state;
 const replay=teacherReplay(state);assert.equal(replay.source,'history');assert.equal(replay.steps[1].move.pass,true);assert.deepEqual(replay.steps.at(-1).board,state.board);
 state.history=[];state.initial_board=null;assert.equal(teacherReplay(state),null);
});
test('selection uses a board mark without inventing a played move',()=>{
 const lesson={id:'selection',size:9,to_play:1,stones:[{x:2,y:2,color:2}],objective:{kind:'select_stones',targets:[[2,2]]}};
 const replay=teacherReplay(lessonState(lesson));assert.equal(replay.steps[0].move,null);assert.deepEqual(replay.steps[0].marks,[{x:2,y:2,label:'△'}]);
});

// A synthetic centre-board eye room, independent of any imported book diagram.
function eyeRoom(turn=0){
 const area=[[4,4],[4,3],[3,4],[5,4]],rotate=([x,y])=>{for(let i=0;i<turn;i++)[x,y]=[8-y,x];return [x,y];};
 const stones=[];
 for(let y=2;y<=5;y++)for(let x=2;x<=6;x++)if(!area.some(p=>p[0]===x&&p[1]===y)){const [a,b]=rotate([x,y]);stones.push({x:a,y:b,color:1});}
 const move=rotate(area[0]);
 return {id:'synthetic-eye-room',size:9,to_play:1,concept:'四格眼位',stones,sequence:true,objective:{kind:'authored_solution'},tree:{children:[{move,correct:true}]}};
}
function verifyFrames(initial,steps){
 let board=structuredClone(initial);
 for(const step of steps){
  if(step.move&&!step.move.pass)board=play(board,step.move.x,step.move.y,step.move.color).board;
  assert.deepEqual(step.board,board);
 }
}
test('all rotated four-point eye rooms use distinct explained marks and legal comparisons',()=>{
 for(let turn=0;turn<4;turn++){
  const lesson=eyeRoom(turn),replay=teacherReplay(lessonState(lesson));
  assert.equal(replay.version,2);
  const labels=replay.steps[0].marks.filter(mark=>/^眼\d+$/.test(mark.label)).map(mark=>mark.label);
  assert.deepEqual(labels,['眼1','眼2','眼3']);assert.equal(replay.steps[0].legend.length,3);
  assert.match(replay.summary,/没有气/);assert.doesNotMatch(replay.summary,/乙/);
  assert.equal(replay.examples.length,3);
  const check=replay.examples.find(example=>example.title.includes('填进'));
  assert.equal(check.steps.length,3);assert.ok(check.steps.every(step=>step.move===null));
  for(const example of replay.examples){assert.ok(example.outcome);verifyFrames(example.initial_board,example.steps);}
 }
});
test('a white eye room identifies black as the side that cannot fill',()=>{
 const lesson=eyeRoom();
 lesson.to_play=2;
 for(const stone of lesson.stones)stone.color=2;
 const replay=teacherReplay(lessonState(lesson));
 assert.match(replay.summary,/白棋这一手后/);
 assert.match(replay.summary,/黑棋现在填进这些点都没有气，也提不掉白子/);
});
test('old duplicate eye labels are repaired and model captions cannot replace those checked facts',()=>{
 const lesson=eyeRoom(),move={x:4,y:4,color:1};
 const old={version:1,steps:[{move,text:'把它分成了三处，看看乙。',marks:[{x:4,y:3,label:'眼'},{x:3,y:4,label:'乙'},{x:5,y:4,label:'乙'}]}],summary:['旧说明'],demos:[]};
 const saved=structuredClone(old),replay=teacherReplay(lessonState(lesson),old);
 const result=teacherResponse(JSON.stringify({text:'不可靠的三只眼说明',steps:[{index:1,text:'第19行E列'}]}),replay);
 assert.equal(result.text,replay.summary);assert.equal(result.replay.steps[0].text,replay.summary);assert.deepEqual(old,saved);
 const asked=teacherResponse(JSON.stringify({text:'这里先解释你问的那一颗。',steps:[]}),replay,'我问的是哪一颗？');
 assert.equal(asked.text,'这里先解释你问的那一颗。');
});
test('basic mistakes expose rule facts and conditional opponent play stays legal',()=>{
 const basic=teacherReplay(lessonState(lessons.find(lesson=>lesson.id==='escape-1-1')));
 assert.ok(basic.examples.length);assert.match(basic.examples[0].outcome,/打吃/);
 for(const example of basic.examples)verifyFrames(example.initial_board,example.steps);
 const sequence=teacherReplay(lessonState(lessons.find(lesson=>lesson.tree)));
 assert.ok(sequence.examples.length);for(const example of sequence.examples)verifyFrames(example.initial_board,example.steps);
});
test('selection explanations with saved null moves retain their checked board marks',()=>{
 const lesson={id:'synthetic-selection',size:9,to_play:1,stones:[{x:2,y:2,color:2}],skill:'capture',objective:{kind:'select_stones',targets:[[2,2]]}};
 const replay=teacherReplay(lessonState(lesson),{steps:[{move:null,text:'目标棋子在标记处。',marks:[{x:2,y:2,label:'△'}]}]});
 assert.equal(replay.steps[0].move,null);assert.equal(replay.steps[0].text,'目标棋子在标记处。');
});
