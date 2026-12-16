import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAction,lessonState} from '../game.mjs';
import {lessonCoach} from '../lesson-coach.mjs';
import {teacherReplay} from '../teacher-replay.mjs';
import '../../static/move-coach.js';
import '../../static/move-tactics.js';
import '../../static/visual-teacher.js';

// A small synthetic enclosure along the top of a 9x9 board.
function exercise(owner) {
  const stones = [];
  for (const [y,row] of ['X..OX','XXO.X','XXXXX'].entries()) {
    for (const [col,stone] of [...row].entries()) {
      if (stone !== '.') stones.push({x:col+2,y,color:stone === 'X' ? owner : 3-owner});
    }
  }
  const last = {move:[5,1],correct:true,children:[]};
  const reply = {move:[3,0],children:[last]};
  return lessonState({id:'practice-order',concept:'做眼综合运用',sequence:true,size:9,
    objective:{kind:'authored_solution'},to_play:owner,stones,tree:{children:[{move:[4,0],children:[reply]}]}});
}

const play = (state,x,y) => applyAction(state,{type:'play',x,y},{}).state;
const respond = (state,x,y) => applyAction(state,{type:'ai_move'},{aiMove:{x,y}}).state;

// Two isolated stones, each with a liberty on the same intersection.
function gate(owner) {
  const stones = [[4,5],[7,4],[6,5],[3,3],[5,3]].map(([x,y])=>({x,y,color:owner}));
  for (const x of [4,6]) stones.push({x,y:4,color:3-owner});
  const seal = {move:[3,4],correct:true,children:[]};
  const answer = {move:[6,3],children:[seal]};
  return lessonState({id:'gate-order',concept:'制造闷吃',sequence:true,size:9,
    objective:{kind:'authored_solution'},to_play:owner,stones,tree:{children:[{move:[5,4],children:[answer]}]}});
}

test('a reversed pair only completes a problem after the reply and the actual result are checked',()=>{
  for (const owner of [1,2]) {
    const initial = gate(owner);
    const swapped = play(initial,3,4);
    assert.equal(swapped.assessment.correct,null);
    const extension = {x:4,y:3,color:3-owner};
    const take = {x:4,y:2,color:owner};
    const notes = {demos:[{from:'after',frames:[{move:extension},{move:take}]}]};
    const coach = lessonCoach(swapped,notes);
    assert.equal(coach.replay.examples[0].steps.length,5);
    const order = coach.order;
    assert.equal(order.steps.length,3);
    const demo = VisualTeacher.orderLesson(order,swapped.moves);
    assert.match(demo.tip,/F5.*3 子.*3 口气/);
    assert.equal(VisualTeacher.orderLesson(order,[{x:2,y:2,color:owner}]),null);
    const connected = respond(swapped,5,4);
    const blocked = applyAction(connected,{type:'play',x:4,y:3},{});
    assert.equal(blocked.event,null);
    assert.equal(blocked.state.lesson_playout,true);
    assert.deepEqual(demo.steps.at(-1).results[0].frame.board,connected.board);

    const sameReply = respond(swapped,6,3);
    const completed = applyAction(sameReply,{type:'play',x:5,y:4},{});
    assert.equal(completed.state.assessment.proof.kind,'transposition');
    assert.equal(completed.event.correct,true);
    assert.equal(completed.event.assisted,true);
    assert.equal(completed.state.lesson_playout,false);
    assert.deepEqual(completed.state.board,play(play(initial,5,4),3,4).board);
    assert.deepEqual(lessonCoach(completed.state).replay.steps.map(step=>step.move),completed.state.moves);
    assert.throws(()=>play(completed.state,8,8),/本轮练习已结束/);
    const ignored = respond(swapped,8,8);
    assert.equal(play(ignored,5,4).assessment.proof.kind,'forced_capture');
    assert.equal(play(ignored,0,1).assessment.correct,null);
  }
});

test('the same attack points do not prove a trap if the last liberty is an exit',()=>{
  const start = gate(1);
  const escaped = play(respond(play(start,3,4),4,3),5,4);
  assert.equal(escaped.assessment.correct,null);
  const saved = respond(escaped,4,2);
  assert.equal(play(saved,8,8).assessment.correct,null);
  const lost = respond(escaped,0,0);
  const capture = play(lost,4,2);
  assert.equal(capture.assessment.proof.kind,'capture');
  assert.equal(capture.lesson_playout,false);
  const ambiguous = gate(1);
  ambiguous.lesson.marks=[{x:6,y:4,label:'△'}];
  const other = play(ambiguous,3,4);
  assert.equal(lessonCoach(other)?.order,undefined);
  assert.equal(play(respond(other,8,8),5,4).assessment.correct,null);
});

test('a premature double atari explains the counter before and after a reply without grading the example',()=>{
  for (const owner of [1,2]) {
    const initial = exercise(owner);
    assert.equal(lessonCoach(initial),null);
    const played = play(initial,5,1);
    const replied = respond(played,4,0);
    const taken = play(replied,3,0);
    for (const state of [played,replied,taken,respond(taken,8,7)]) {
      const saved = structuredClone(state);
      const lesson = VisualTeacher.orderLesson(lessonCoach(state).order,state.moves);
      assert.match(lesson.tip,/F8.*E9 连起来.*D9.*两只眼.*E9 扑.*D9.*隔开/);
      assert.deepEqual(lesson.steps.slice(0,4).map(frame=>frame.tactic),['双打吃','连接','提子','扑']);
      const [direct,reference] = lesson.steps.at(-1).results.map(item=>item.frame);
      assert.deepEqual(direct.board,taken.board);
      assert.equal(direct.board[0][4],0);
      assert.equal(reference.board[0][4],owner);
      assert.equal(reference.marks.filter(mark=>mark.label.startsWith('眼')).length,3);
      assert.equal(state.assessment.correct,null);
      assert.deepEqual(state,saved);
    }
    assert.equal(lessonCoach(play(replied,8,7))?.order,undefined);
    const alternate = respond(played,3,0);
    assert.match(VisualTeacher.orderLesson(lessonCoach(alternate).order,alternate.moves).tip,/对手没下 E9/);
    assert.equal(lessonCoach(play(alternate,4,0))?.order,undefined);
  }
});

test('only the attempted move or a matching guided trial can open the order comparison',()=>{
  const state = exercise(1);
  const reference = teacherReplay(state);
  const first = play(state,4,0);
  const solved = play(first,5,1);
  assert.equal(solved.assessment.correct,true);
  for (const position of [first,solved,play(state,8,7)]) {
    assert.equal(lessonCoach(position)?.order,undefined);
    assert.equal(VisualTeacher.orderLesson(reference,position.moves),null);
  }
  const guide = VisualTeacher.guide(reference,state,true);
  const trial = [{x:5,y:1,color:1}];
  assert.equal(VisualTeacher.orderLesson(guide.orderSource,trial).steps.length,9);
  reference.continuation[1].board[0][4] = 0;
  assert.equal(VisualTeacher.orderLesson(guide.orderSource,trial),null);
});
