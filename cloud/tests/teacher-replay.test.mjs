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
