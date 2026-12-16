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
