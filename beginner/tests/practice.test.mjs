import test from 'node:test';
import assert from 'node:assert/strict';
import {lessons,chapters,readProgress,startLesson,answer,turnText,nextHint,nextIndex,libertyGuide} from '../practice.mjs';
import {captureGoalComplete,sequenceNode} from '../../cloud/game.mjs';
import {boardFor,group,play,coord} from '../../cloud/rules.mjs';
import {solution,singleMoves} from './solutions.mjs';

test('公开范围只有七关 35 道原创，数气说明先于作答',()=>{
 assert.equal(lessons.length,35);
 assert.equal(new Set(lessons.map(lesson=>lesson.id)).size,35);
 assert.deepEqual(chapters,['数气与提子','连接','分断','双打吃','制造双打吃','征吃','制造征吃']);
 chapters.forEach(chapter=>assert.equal(lessons.filter(lesson=>lesson.path.chapter===chapter).length,5));
 for(const lesson of lessons){
  assert.equal(lesson.source.kind,'original');
  assert.equal(lesson.size,9);
  assert.equal(lesson.to_play,1);
 }
 assert.match(libertyGuide,/空交叉点/);
 assert.match(libertyGuide,/斜着不算/);
 assert.match(libertyGuide,/只数一次/);
});

test('数气三题逐选项判题，错误可重练且全部气点可核对',()=>{
 for(let index=0;index<3;index++){
  const lesson=lessons[index];
  const count=group(boardFor(lesson),...lesson.objective.targets[0]).liberties.length;
  assert.equal(String(count),solution(index).actions[0].answer);
  for(const choice of lesson.choices){
   const state=answer(startLesson(index),{type:'submit_answer',answer:choice.id});
   assert.equal(state.assessment.correct,Number(choice.id)===count);
   assert.equal(state.marks.length,count);
   assert.throws(()=>answer(state,{type:'submit_answer',answer:String(count)}),/已结束/);
   assert.equal(startLesson(index).lesson_attempted,false);
  }
 }
});

test('全部 12 道单手题的合法落点只有预期答案能通过',()=>{
 for(let index=3;index<15;index++){
  const lesson=lessons[index],board=boardFor(lesson),correct=[];
  for(let vertical=0;vertical<9;vertical++){
   for(let horizontal=0;horizontal<9;horizontal++){
    try{play(board,horizontal,vertical,1);}catch{continue;}
    const state=answer(startLesson(index),{type:'play',x:horizontal,y:vertical});
    assert.equal(state.lesson_attempted,true,lesson.title);
    if(state.assessment.correct)correct.push([horizontal,vertical]);
   }
  }
  assert.deepEqual(correct,[singleMoves[index-3]],lesson.title);
 }
});

test('全部多手分支合法，白棋自动应手、黑棋持续行动，终点实际提子',()=>{
 let leaves=0;
 function visit(state){
  const node=sequenceNode(state);
  for(const child of node.children){
   const replies=child.children||[];
   for(let replyIndex=0;replyIndex<Math.max(1,replies.length);replyIndex++){
    const branch=structuredClone(state);
    branch._branch_seed=replies.length
     ?(replyIndex-Math.floor((state.moves.length+1)/2)+replies.length)%replies.length:0;
    const next=answer(branch,{type:'play',x:child.move[0],y:child.move[1]});
    const added=next.moves.slice(state.moves.length);
    assert.equal(added[0].color,1);
    if(next.assessment.correct){
     assert.equal(captureGoalComplete(next),true,next.lesson.title);
     assert.match(turnText(next),/本题完成/);
     leaves++;
    }else{
     assert.equal(added.length,2,next.lesson.title);
     assert.equal(added[1].color,2);
     assert.deepEqual([added[1].x,added[1].y],replies[replyIndex].move);
     assert.equal(next.to_play,1);
     assert.match(turnText(next),/你执黑.*白棋已自动下在/);
     const expected=sequenceNode(next).children[0].move;
     assert.match(nextHint(next).text,new RegExp(coord(...expected)));
     visit(next);
    }
   }
  }
 }
 for(let index=15;index<lessons.length;index++)visit(startLesson(index));
 assert.ok(leaves>100,`已检查 ${leaves} 个终点`);
});

test('多手提示跟着当前节点变化，提示和初始数据都不被修改',()=>{
 const state=startLesson(15),before=structuredClone(state);
 const first=nextHint(state);
 assert.match(first.text,/D9/);
 const next=answer(state,{type:'play',x:3,y:0});
 const second=nextHint(next);
 assert.match(second.text,/F9/);
 assert.notEqual(first.text,second.text);
 assert.deepEqual(state,before);
 assert.deepEqual(nextHint(startLesson(15)),first);
});

test('未收录落点保留棋盘、暂停而不判错或完成，非法落子不破坏原状态',()=>{
 for(let index=15;index<lessons.length;index++){
  const initial=startLesson(index),before=structuredClone(initial);
  const state=answer(initial,{type:'play',x:8,y:8});
  assert.equal(state.assessment.correct,null);
  assert.equal(state.lesson_progress.status,'unlisted');
  assert.equal(state.board[8][8],1);
  assert.match(turnText(state),/暂不判对错/);
  assert.throws(()=>answer(state,{type:'play',x:8,y:7}),/现在轮到电脑/);
  assert.deepEqual(initial,before);
 }
 assert.throws(()=>answer(startLesson(3),{type:'play',x:4,y:4}),/已经有棋子/);
 assert.throws(()=>answer(startLesson(0),{type:'play',x:0,y:0}),/选项/);
 assert.throws(()=>answer(startLesson(3),{type:'new'}),/只支持/);
 assert.throws(()=>startLesson(-1),/找不到/);
});

test('全 35 题实际完成，下一题、跳题和末题补练不漏题',()=>{
 const done=new Set();
 for(let index=0;index<lessons.length;index++){
  let state=startLesson(index);
  for(const action of solution(index).actions)state=answer(state,action);
  assert.equal(state.assessment.correct,true,lessons[index].title);
  done.add(lessons[index].id);
  assert.equal(nextIndex(index,done),index===34?0:index+1);
 }
 assert.equal(done.size,35);
 done.delete(lessons[12].id);
 assert.equal(nextIndex(34,done),12);
});

test('损坏、非对象及过期存储安全回退，完成题号去重并只接受公开 ID',()=>{
 for(const text of [null,'{','null','[]','0','true','"hello"','{"done":1}']){
  const saved=readProgress(text);
  assert.equal(saved.done.size,0);
  assert.equal(saved.current,0);
 }
 const saved=readProgress(JSON.stringify({done:[lessons[0].id,lessons[0].id,'unknown',null],current:lessons[6].id}));
 assert.deepEqual([...saved.done],[lessons[0].id]);
 assert.equal(saved.current,6);
 assert.equal(readProgress('{"current":"unknown"}').current,0);
});
