import test from 'node:test';
import assert from 'node:assert/strict';
import '../../static/move-coach.js';
import '../../static/visual-teacher.js';

const teacher=globalThis.VisualTeacher;
const empty=size=>Array.from({length:size},()=>Array(size).fill(0));
function capture(){
 const board=empty(9);
 board[0][1]=board[1][0]=board[2][1]=1;
 board[1][1]=2;
 const move={x:2,y:1,color:1};
 const trial=teacher.practice(board,1);
 return {board,move,trial,after:trial.tryAt(move).board};
}

test('a beginner counts liberties once, without a total or answer on entry',()=>{
 const board=empty(19);
 board[0][0]=board[0][1]=board[1][0]=2;
 const lesson=teacher.lesson({board,to_play:1},'simple');
 assert.equal(lesson.counter.start.marks.length,3);
 assert.doesNotMatch(lesson.counter.start.heading,/\d/);
 const point={x:1,y:1};
 assert.match(lesson.counter.tap({x:2,y:2}).text,/斜角/);
 assert.equal(lesson.counter.tap(point).marks.length,4);
 assert.match(lesson.counter.tap(point).text,/数过/);
 assert.equal(lesson.counter.tap({x:0,y:2}).complete,false);
 const result=lesson.counter.tap({x:2,y:0});
 assert.equal(result.complete,true);
 assert.match(result.heading,/3 口气/);
 assert.deepEqual(result.marks.slice(3).map(mark=>mark.order),[1,2,3]);
});

test('alternate moves start from the same position and respect capture, suicide and repetition',()=>{
 const {board,move,trial,after}=capture();
 assert.equal(after[1][1],0);
 assert.equal(trial.tryAt({x:7,y:7}).board[1][1],2);
 assert.equal(board[1][2],0);
 assert.equal(trial.tryAt({x:1,y:1}),null);
 assert.match(teacher.practice(board,1,[after]).tryAt(move).text,/重复/);
 assert.match(teacher.practice(after,2).tryAt({x:1,y:1}).text,/没有气/);
});

test('the question marker selects the intended group even when an adjacent stone has as few liberties',()=>{
 const board=empty(9);
 board[0][4]=2;
 board[0][5]=1;
 const marks=[{x:5,y:0,label:'▲'}];
 const lesson=teacher.lesson({board,marks,to_play:1},'simple');
 assert.match(lesson.counter.start.heading,/黑棋/);
 assert.deepEqual(lesson.counter.start.marks,[{x:5,y:0,label:'△'}]);
 assert.deepEqual(lesson.counter.show().marks.slice(1).map(mark=>[mark.x,mark.y]),[[6,0],[5,1]]);
});

test('the initial, played and comparison boards remain separate and mark removed stones',()=>{
 const {board,move,after}=capture();
 const line={size:9,initial_board:board,steps:[{move,board:after,text:'堵气。'}]};
 const source={...line,examples:[{...line,title:'另一条'}]};
 const saved=structuredClone(source);
 const state={board:after,to_play:2,lesson_coach:{replay:source}};
 const replay=teacher.lesson(state,'why');
 assert.equal(replay.steps.length,2);
 assert.equal(replay.examples[0].steps.length,2);
 assert.equal(replay.steps[0].marks[0].label,'↓');
 assert.deepEqual(replay.steps[1].marks[0],{x:1,y:1,label:'×'});
 assert.match(replay.steps[1].heading,/提走 1 子/);
 const practice=teacher.lesson(state,'try');
 assert.equal(practice.trial.tryAt({x:0,y:0}).move.color,1);
 assert.deepEqual(source,saved);
});

test('local engine variations skip I, alternate colors and stop at illegal moves',()=>{
 const board=empty(19);
 const line=teacher.candidateLine({board,toPlay:2},{move:'J19',pv:['J19','T1','J19','D4']});
 assert.equal(line.steps.length,2);
 assert.equal(line.steps[0].board[0][8],2);
 assert.equal(line.steps[1].board[18][18],1);
 assert.deepEqual(board,empty(19));
 assert.equal(teacher.candidateLine({board,toPlay:2},{move:'I6'}).steps.length,0);
});

test('a question without a replay does not invent moves or suggest an answer',()=>{
 const {board}=capture();
 for(const mode of ['ask','why','try']){
  const {steps}=teacher.lesson({board,to_play:1},mode);
  assert.deepEqual(steps[0].marks,[]);
  assert.equal(steps[0].move,undefined);
 }
});
