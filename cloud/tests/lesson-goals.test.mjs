import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {applyAction,lessonState,sequenceNode,publicState} from '../game.mjs';
import {builtinLessons} from '../catalog.mjs';
import {group,key,play} from '../rules.mjs';
import {lessonCoach} from '../lesson-coach.mjs';
import {reviewPosition,ruleReview,setReview} from '../lesson-review.mjs';
import {goalProof} from '../lesson-goals.mjs';

const stones=(points,color)=>points.map(([x,y])=>({x,y,color}));
const leaf=move=>({move,correct:true,children:[]});
function gate(size=9,color=1){
 return {id:'test-alternatives',size,to_play:color,skill:'tsumego',concept:'闷吃',difficulty:1,sequence:true,
  stones:[...stones([[1,0],[2,0],[3,0],[1,2],[2,2],[3,2]],color),...stones([[2,1]],3-color)],
  objective:{kind:'authored_solution',targets:[]},tree:{children:[leaf([1,1])]}};
}
const answer=(state,x,y,ctx={})=>applyAction(state,{type:'play',x,y},ctx);

test('both directions solve a gate in either color and board size, replaying the actual move',()=>{
 for(const size of [9,19])for(const color of [1,2]){
  const initial=lessonState(gate(size,color));
  for(const column of [1,3]){
   const {state,event,helped}=answer(initial,column,1);
   assert.equal(state.lesson_progress.status,'solved');
   assert.equal(state.lesson_playout,true);
   assert.equal(event.correct,true);
   assert.equal(event.assisted,false);
   assert.deepEqual(helped,[]);
   assert.equal(publicState(state).lesson.tree,undefined);
   assert.equal(state.moves.length,1);
   assert.doesNotThrow(()=>answer(state,0,0));
   if(column===1)continue;
   const {replay,text}=lessonCoach(state);
   assert.match(text,/提子/);
   assert.deepEqual(replay.steps.map(step=>step.move.x),[3,1,0]);
   let board=initial.board;
   const seen=[key(board)];
   for(const step of replay.steps){
    board=play(board,step.move.x,step.move.y,step.move.color,seen).board;
    seen.push(key(board));assert.deepEqual(step.board,board);
   }
   assert.equal(board[1][2],0);
   assert.equal(state.board[1][2],3-color);
  }
  assert.equal(answer(initial,3,1,{helped:[initial.lesson.id]}).event.assisted,true);
 }
});

test('a countercapture, wrong target, or ambiguous target cannot prove a gate',()=>{
 const counter=gate();
 counter.stones.push(...stones([[0,0],[0,2],[1,3],[2,3],[3,3],[4,0],[4,1],[4,2]],2));
 const result=answer(lessonState(counter),3,1);
 assert.ok(play(result.state.board,1,1,2).captured>0);
 const wrong=gate();
 wrong.stones.push(...stones([[8,8]],2));
 wrong.objective={kind:'capture',targets:[[8,8]]};
 const ambiguous=gate();
 ambiguous.stones.push(...stones([[0,1]],2),...stones([[0,0]],1));
 const marked=gate();
 marked.stones.push(...stones([[8,8]],2));
 marked.marks=[{x:8,y:8,label:'▲'}];
 for(const attempt of [result,answer(lessonState(wrong),3,1),answer(lessonState(ambiguous),3,1),answer(lessonState(marked),3,1)]){
  assert.equal(attempt.event,null);
  assert.equal(attempt.state.assessment.correct,null);
  assert.equal(attempt.state.lesson_progress.status,'unlisted');
 }
});

test('a long forced chase proves the intended capture without playing out the learner’s board',()=>{
 const lesson=builtinLessons.find(item=>item.id==='original-diverse-edge-turn');
 const initial=lessonState(lesson);
 assert.ok(!lesson.tree.children.some(child=>child.move[0]===2&&child.move[1]===0));
 const {state,event}=answer(initial,2,0);
 assert.equal(event.correct,true);
 assert.equal(event.assisted,false);
 assert.equal(state.moves.length,1);
 const {replay}=lessonCoach(state);
 assert.ok(replay.steps.length>3);
 let board=initial.board;
 const seen=[key(board)];
 for(const step of replay.steps){
  const {x,y,color}=step.move;
  board=play(board,x,y,color,seen).board;
  seen.push(key(board));
  assert.deepEqual(step.board,board);
 }
 assert.ok(lesson.objective.targets.every(([x,y])=>state.board[y][x]===2&&board[y][x]===0));
});

test('a previously captured and replaced stone cannot establish a fresh inferred target',()=>{
 const initial=lessonState(gate());
 const {state}=answer(initial,3,1);
 const earlier=play(state.board,1,1,1).board;
 state.history.unshift({board:earlier});
 assert.equal(goalProof(state,initial.lesson.tree),null);
});

test('full-board symmetry supports multi-move continuation but respects marks, directions and distant stones',()=>{
 const puzzle=gate();
 puzzle.concept='综合运用';
 puzzle.stones=[...stones([[4,2]],1),...stones([[4,3]],2)];
 puzzle.tree={children:[{move:[3,3],children:[{move:[3,2],children:[leaf([3,4])]}]}]};
 const first=answer(lessonState(puzzle),5,3);
 assert.equal(first.event,null);
 assert.equal(first.state.lesson_progress.status,'playing');
 assert.deepEqual(first.state.last_move,{x:5,y:2});
 assert.deepEqual(sequenceNode(first.state).children[0].move,[5,4]);
 assert.equal(answer(first.state,5,4).event.correct,true);
 assert.equal(applyAction(first.state,{type:'undo'},{}).state.moves.length,0);
 for(const override of [{marks:[{x:3,y:2,label:'▲'}]},{prompt:'找左边的要点'},{stones:[...puzzle.stones,{x:1,y:8,color:2}]}]){
  assert.equal(answer(lessonState({...puzzle,...override}),5,3).state.lesson_progress.status,'unlisted');
 }
});

test('a real connection or two separate eyes suffice without matching the stored point',()=>{
 const puzzle=gate();
 puzzle.concept='连接';
 puzzle.stones=stones([[2,2],[3,3]],1);
 puzzle.tree={children:[leaf([2,3])]};
 assert.equal(answer(lessonState(puzzle),3,2).state.assessment.proof.kind,'connection');
 puzzle.concept='做完整眼';
 puzzle.stones=stones([[0,1],[1,1],[2,1],[3,1],[4,1],[4,0]],1);
 puzzle.tree={children:[leaf([2,0])]};
 puzzle.stones.push(...stones([[1,0]],1));
 const live=answer(lessonState(puzzle),3,0);
 assert.equal(live.state.assessment.proof.kind,'life');
 assert.equal(answer(lessonState(puzzle),8,8).event,null);
});

test('every direct bridge counts for identification, without confusing it with blocking every route',()=>{
 const lessons=builtinLessons.filter(lesson=>lesson.family_id==='cut-2');
 assert.equal(lessons.length,8);
 for(const lesson of lessons){
  const start=lessonState(lesson);
  const blocks=lesson.objective.targets.map(point=>group(start.board,...point));
  const shared=blocks[0].liberties.filter(point=>blocks.every(block=>block.liberties.some(other=>String(other)===String(point))));
  assert.equal(shared.length,2);
  for(const point of shared){
   const {event,state}=answer(start,...point);
   assert.equal(event.correct,true);assert.match(state.assessment.explanation,/还可以/);
   const strict=structuredClone(start);strict.lesson.objective.kind='cut';
   assert.equal(answer(strict,...point).event.correct,false);
  }
 }
});

test('old pending moves can be verified without engine calls, and playout completion stays assisted',()=>{
 const previous=gate();
 previous.concept='未标注';
 const pending=answer(lessonState(previous),3,1).state;
 pending.lesson.concept='闷吃';
 const review=ruleReview(pending,reviewPosition(pending));
 assert.equal(review.source,'rules');
 setReview(pending,review);
 assert.equal(pending.lesson_playout,true);
 assert.equal(pending.assessment.correct,true);
 const capture=gate();
 capture.objective={kind:'capture',targets:[[2,1]]};
 const waiting=answer(lessonState(capture),8,8).state;
 const reply=applyAction(waiting,{type:'ai_move'},{aiMove:{pass:true}}).state;
 const attack=answer(reply,3,1);
 assert.equal(attack.event,null);
 const again=applyAction(attack.state,{type:'ai_move'},{aiMove:{pass:true}}).state;
 const done=answer(again,1,1);
 assert.equal(done.event.correct,true);assert.equal(done.event.assisted,true);
 assert.equal(done.state.lesson_playout,true);
 assert.doesNotThrow(()=>answer(done.state,0,1));
});

test('only an actual failure plays the wrong-answer sound',()=>{
 const source=readFileSync(new URL('../../static/app.js',import.meta.url),'utf8');
 const code=source.match(/^function playResultSound\([\s\S]*?^\}/m)[0];
 const played=[];
 const sound=vm.runInNewContext(code+'\nplayResultSound',{playSound:value=>played.push(value)});
 const base={mode:'lesson',lesson:{id:'demo',sequence:true},revision:1};
 for(const [status,expected] of [['unlisted','stone'],['solved','right'],['failed','wrong']]){
  sound(base,{...base,revision:2,lesson_progress:{status}},'play');
  assert.deepEqual(played.splice(0),[expected]);
 }
});
