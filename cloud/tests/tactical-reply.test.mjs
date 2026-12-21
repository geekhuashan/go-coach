import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAction,lessonState,lessonTacticalReply} from '../game.mjs';

function custom(stones){
 return lessonState({id:'custom',title:'局部应手测试',prompt:'观察刚才落下的棋。',size:9,sequence:false,to_play:1,stones,marks:[]});
}

test('KataGo reply captures the learner group when one move can take it',()=>{
 const state=applyAction(custom([
  {x:0,y:1,color:2},{x:1,y:0,color:2},{x:2,y:1,color:2}
 ]),{type:'play',x:1,y:1},{}).state;
 const reply=lessonTacticalReply(state);
 assert.deepEqual(reply,{x:1,y:2,captured:1,priority:101,reply_reason:'capture_last_group'});
});

test('KataGo reply gives atari when capture is not available yet',()=>{
 const state=applyAction(custom([
  {x:0,y:1,color:2},{x:1,y:0,color:2}
 ]),{type:'play',x:1,y:1},{}).state;
 const reply=lessonTacticalReply(state);
 assert.equal(reply.reply_reason,'atari_last_group');
 assert.deepEqual([reply.x,reply.y],[2,1]);
});

test('a solved lesson does not force a tactical reply on a later move',()=>{
 const state=applyAction(custom([
  {x:0,y:1,color:2},{x:1,y:0,color:2},{x:2,y:1,color:2}
 ]),{type:'play',x:1,y:1},{}).state;
 state.lesson_result={correct:true,summary:'题目完成'};
 assert.equal(lessonTacticalReply(state),null);
});
