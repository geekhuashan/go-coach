import test from 'node:test';
import assert from 'node:assert/strict';
import {foundationLessons,foundationExplanation} from '../foundation.mjs';
import {builtinLessons,lessonListItem} from '../catalog.mjs';
import {boardFor,group,play} from '../rules.mjs';
import {grade,practice,recommend,publicLesson} from '../curriculum.mjs';
import {applyAction,lessonState} from '../game.mjs';
import {lessonCoach} from '../lesson-coach.mjs';
import {studyPath,STUDY_PATHS} from '../study-path.mjs';

const original={id:'book-241',source:{kind:'book',title:STUDY_PATHS[0].title,problem:'241'}};
const catalog=[original,...foundationLessons.slice().reverse()];
const ids=foundationLessons.map(item=>item.id);
const steps=['数气与提子','连接','分断','双打吃','制造双打吃','征吃','制造征吃'];
test('warmup and six ordered stages are optional, independent of the printed book',()=>{
 assert.equal(new Set(ids).size,35);
 assert.equal(builtinLessons.filter(item=>ids.includes(item.id)).length,35);
 assert.equal(recommend(catalog,[],{},[],null,[]).id,original.id);
 assert.equal(practice({catalog},original.id).total,1);
 for(const [index,lesson] of foundationLessons.entries()){
  for(const shown of [lessonListItem(lesson),publicLesson(lesson)]){
   assert.equal(shown.study_path.role,'foundation');
   assert.equal(shown.study_path.chapter,steps[Math.floor(index/5)]);
   assert.equal(shown.study_path.number,index%5+1);
   assert.ok(!shown.objective&&!shown.tree);
  }
  const completed=ids.slice(0,index+1),next=ids[index+1]||original.id;
  assert.equal(recommend(catalog,[],{},[],lesson.id,completed).id,next);
  const progress=practice({catalog,completed},lesson.id,'sequential',true);
  assert.equal(progress.next_id,next);
  assert.equal(progress.study_path.role,studyPath(catalog.find(item=>item.id===next)).role);
  if(index<34)assert.equal(progress.completed,index+1);
 }
 assert.equal(practice({catalog,completed:[ids[0],ids[5]]},ids[5],'recommended',true).next_id,ids[6]);
 assert.equal(practice({catalog,completed:[ids[0],ids[5]]},ids[5],'recommended',true).completed,2);
});
test('counting uses group liberties, with visual explanations after both answers',()=>{
 for(const lesson of foundationLessons.slice(0,3)){
  const explanation=foundationExplanation(lesson),count=group(boardFor(lesson),...lesson.objective.targets[0]).liberties.length;
  assert.ok(lesson.choices.some(choice=>choice.id===String(count)));
  for(const choice of lesson.choices){
   const {state}=applyAction(lessonState(lesson),{type:'submit_answer',answer:choice.id},{explanation});
   assert.equal(state.assessment.correct,Number(choice.id)===count);
   assert.equal(state.marks.length,count);
   assert.ok(lessonCoach(state,explanation).text.includes(`${count}口气`));
  }
 }
});
test('every one-move task has one legal answer and shows the actual mistake',()=>{
 for(const lesson of foundationLessons.slice(3,15)){
  const board=boardFor(lesson),targets=lesson.objective.targets;
  assert.equal(board.flat().filter(Boolean).length,lesson.stones.length);
  assert.ok(lesson.stones.every(stone=>group(board,stone.x,stone.y).liberties.length>0));
  const joined=position=>targets.every(([col,row])=>group(position,...targets[0]).stones.some(([x,y])=>x===col&&y===row));
  if(lesson.skill!=='capture')assert.ok(!joined(board));
  const answers=[],whiteConnections=[];
  for(let row=0;row<9;row++)for(let column=0;column<9;column++){
   if(board[row][column])continue;
   if(lesson.skill==='cut'){
    let result;
    try{result=play(board,column,row,2);}catch{}
    if(result&&joined(result.board))whiteConnections.push([column,row]);
   }
   let result;
   try{result=play(board,column,row,1);}catch{continue;}
   const move={x:column,y:row,color:1};
   if(grade(lesson,board,result.board,move,result.captured).correct)answers.push([column,row]);
   else if(lesson.skill==='cut')assert.ok(joined(play(result.board,...lesson.objective.point,2).board));
  }
  assert.equal(answers.length,1,lesson.title);
  if(lesson.skill==='cut')assert.deepEqual(answers,whiteConnections);
  for(const [x,y] of [answers[0],[8,0]]){
   const {state}=applyAction(lessonState(lesson),{type:'play',x,y},{});
   const coach=lessonCoach(state);
   assert.equal(coach.text,state.assessment.explanation);
   if(!state.assessment.correct){
    assert.ok(coach.replay.examples.length);
    if(lesson.skill==='cut')assert.ok(joined(coach.replay.steps[1].board));
   }
  }
 }
});
test('sequence feedback narrates the specific automatic reply and shows alternate moves without false grading',()=>{
 for(const lesson of foundationLessons.filter(lesson=>lesson.sequence)){
  const explanation=foundationExplanation(lesson),[x,y]=lesson.tree.children[0].move;
  const {state}=applyAction(lessonState(lesson),{type:'play',x,y},{explanation});
  assert.equal(lessonCoach(state).text,state.assessment.explanation);
  const other=applyAction(lessonState(lesson),{type:'play',x:8,y:8},{explanation}).state;
  assert.equal(other.assessment.correct,null);
  const coach=lessonCoach(other,explanation);
  assert.match(coach.text,/口气/);
  assert.equal(coach.replay.examples[0].steps[0].text,lesson.tree.children[0].explanation);
 }
});
