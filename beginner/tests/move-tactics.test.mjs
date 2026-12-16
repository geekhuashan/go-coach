import test from 'node:test';
import assert from 'node:assert/strict';
import '../../static/move-coach.js';
import '../../static/ladder-drill.js';
import '../../static/move-tactics.js';
import {lessons,startLesson,answer} from '../practice.mjs';
import {solution} from './solutions.mjs';

test('全部入门题落子前不生成走法讲解，数气作答也不生成走法',()=>{
 for(let index=0;index<lessons.length;index++){
  assert.deepEqual(MoveTactics.recent(startLesson(index)),[]);
  if(lessons[index].choices){
   const state=answer(startLesson(index),solution(index).actions[0]);
   assert.deepEqual(MoveTactics.recent(state),[]);
  }
 }
});

test('双打吃自动应手后保留黑白逐手讲解，终手提子标记对应最新棋盘',()=>{
 let state=answer(startLesson(15),{type:'play',x:3,y:0});
 const first=MoveTactics.recent(state);
 assert.match(first[0].title,/双/);
 assert.deepEqual(first.map(note=>note.move.color),[1,2]);
 assert.deepEqual(first.map(note=>note.number),[1,2]);
 assert.deepEqual(first[0].before,state.history[0].board);
 assert.deepEqual(first[0].board,state.history[1].board);
 assert.deepEqual(first[1].before,state.history[1].board);
 assert.deepEqual(first[1].board,state.board);
 state=answer(state,{type:'play',x:5,y:0});
 const last=MoveTactics.recent(state);
 assert.deepEqual(last.map(note=>note.move.color),[2,1]);
 assert.deepEqual(last.map(note=>note.number),[2,3]);
 assert.deepEqual(last.map(note=>[note.move.x,note.move.y]),[[1,0],[5,0]]);
 assert.ok(last.at(-1).marks.some(mark=>mark.x===4&&mark.y===0&&mark.label==='×'));
});

test('35 题全流程的历史与走法对齐，共享识别不改变棋盘或题目反馈',()=>{
 for(let index=0;index<lessons.length;index++){
  let state=startLesson(index);
  for(const action of solution(index).actions){
   state=answer(state,action);
   const before=structuredClone(state);
   assert.equal(state.history.length,state.moves.length);
   const notes=MoveTactics.recent(state);
   assert.equal(notes.length,Math.min(2,state.moves.length),lessons[index].title);
   assert.deepEqual(notes.map(note=>note.move),state.moves.slice(-2));
   for(const note of notes){
    assert.ok(note.title.length>0);
    assert.ok(note.text.length>0);
    assert.deepEqual(note.before,state.history[note.number-1].board);
    assert.deepEqual(note.board,state.history[note.number]?.board||state.board);
    assert.ok(note.marks.every(mark=>['△','气','×'].includes(mark.label)));
   }
   assert.deepEqual(state,before);
  }
 }
});
