import test from 'node:test';
import assert from 'node:assert/strict';
import {play as rulePlay,key} from '../rules.mjs';
import '../../static/move-coach.js';
import '../../static/ladder-drill.js';
import '../../static/move-tactics.js';
import '../../static/visual-teacher.js';

const {boardKey} = GoBoardRules;
const black = (x,y) => ({x,y,color:1});
const white = (x,y) => ({x,y,color:2});

function position(rows, size=9) {
  return Array.from({length:size},(_,y)=>Array.from({length:size},(_,x)=>Number(rows[y]?.[x] || 0)));
}

function game(board, moves) {
  const history = [];
  for (const move of moves) {
    history.push({board});
    if (!move.pass) board = rulePlay(board,move.x,move.y,move.color,history.map(h=>key(h.board))).board;
  }
  return {board,history,moves};
}

function read(board, move) {
  return MoveTactics.recent(game(board,[move]))[0];
}

test('门吃需要长出后仍被打吃，能逃或能反提时不能报门吃',()=>{
  const move = black(0,2);
  const gate = position(['0000','0110','0200','0110']);
  const note = read(gate,move);
  assert.equal(note.title,'门吃');
  assert.deepEqual(note.line,[white(2,2),black(3,2)]);
  const caught = game(gate,[move,...note.line]);
  assert.deepEqual(caught.board[2].slice(0,4),[1,0,0,1]);
  const escape = position(['0000','0100','0200','0100']);
  assert.equal(read(escape,move).title,'打吃');
  const counter = position(['0000','2110','0200','0110']);
  assert.notEqual(read(counter,move).title,'门吃');
  const countered = game(counter,[move,white(0,3)]);
  assert.equal(GoBoardRules.block(countered.board,{x:1,y:2}).liberties.length,2);
  const banned = new Set([boardKey(caught.board)]);
  assert.notEqual(MoveTactics.describe(gate,note.board,move,banned).title,'门吃');
});

test('角部倒扑分清送子、对方提子和实际回提，黑白、旋转和镜像都能识别',()=>{
  for (const size of [9,19]) for (const color of [1,2]) for (let symmetry=0;symmetry<8;symmetry++) {
    function point(x,y,stone) {
      if (symmetry>=4) x=size-1-x;
      for(let i=0;i<symmetry%4;i++) [x,y]=[size-1-y,x];
      return {x,y,color:stone===1?color:3-color};
    }
    const board = position([],size);
    for (const [x,y,c] of [[1,0,2],[1,1,2],[2,0,1],[2,1,1],[0,2,1],[1,2,1]]) {
      const p=point(x,y,c);
      board[p.y][p.x]=p.color;
    }
    const move=point(0,0,1),take=point(0,1,2);
    const note=read(board,move);
    assert.match(note.title,/扑.*可倒扑/);
    assert.deepEqual(note.line,[take,move]);
    const sequence=game(board,[move,take,move]);
    const actual=MoveTactics.recent(sequence);
    assert.equal(actual[0].title,'提子 · 小心倒扑');
    assert.equal(actual[1].title,'倒扑');
    assert.equal(actual[1].marks.filter(mark=>mark.label==='×').length,3);
    assert.equal(MoveTactics.describe(actual[1].before,actual[1].board,move).title,'提子');
    const seen=new Set([boardKey(sequence.board)]);
    assert.doesNotMatch(MoveTactics.describe(board,note.board,move,seen).title,/倒扑/);
    assert.equal(seen.size,1);
  }
});

test('普通扑、单纯自紧气、提劫和普通提子各有依据',()=>{
  assert.equal(read(position(['021','202','101']),black(1,1)).title,'扑');
  const ordinary=position(['0000','0020','0202']);
  const poor=read(ordinary,black(2,2));
  assert.equal(poor.title,'只剩一口气');
  assert.equal(read(position(['021','210']),black(0,0)).title,'提劫');
  assert.equal(read(position(['021','010']),black(0,0)).title,'提子');
});

test('两块棋共用一口气时提示可连接，实际回复不会被旧气点覆盖',()=>{
  const board=position(['00000','01010','02020','01010']);
  const state=game(board,[black(2,2)]);
  const first=MoveTactics.recent(state)[0];
  assert.equal(first.title,'双打吃');
  assert.equal(first.marks.filter(mark=>mark.label==='气').length,2);
  const common=position(['00100','00210','12000','01000']);
  const shared=game(common,[black(2,2),white(1,1)]);
  const [attack,reply]=MoveTactics.recent(shared);
  assert.equal(attack.title,'双打吃');
  assert.equal(attack.marks.filter(mark=>mark.label==='气').length,1);
  assert.equal(reply.title,'连接');
  assert.ok(reply.marks.every(mark=>mark.label!=='气'||!reply.board[mark.y][mark.x]));
});

test('逐手回看使用真实局面，举例合法且不写入原局，前后手不一致时不推测',()=>{
  const board=position(['021','021','110']);
  const state=game(board,[black(0,0)]),original=structuredClone(state);
  const notes=MoveTactics.recent(state);
  const plain=VisualTeacher.tacticReplay(notes,0,state.history,false);
  assert.equal(plain.steps.length,2);
  const replay=VisualTeacher.tacticReplay(notes,0,state.history,true);
  assert.deepEqual(replay.steps.map(s=>s.phase),['落子前','落子后','后续举例','后续举例']);
  assert.equal(replay.steps.at(-1).tactic,'倒扑');
  assert.deepEqual(replay.steps.at(-1).board,game(board,[black(0,0),white(0,1),black(0,0)]).board);
  assert.deepEqual(state,original);
  assert.deepEqual(MoveTactics.recent({...state,history:[]}),[]);
  assert.deepEqual(MoveTactics.recent({...state,board}),[]);
  const passed=game(board,[black(0,0),{color:2,pass:true}]);
  assert.equal(MoveTactics.recent(passed).at(-1).title,'停一手');
  assert.equal(MoveTactics.describe(board,state.board,black('0',0)),null);
});

test('试下和跟练都说明同一手，落子前只给线索',()=>{
  const board=position(['021','021','110']);
  const move=black(0,0);
  const trial=VisualTeacher.practice(board,1).tryAt(move);
  assert.match(trial.heading,/倒扑/);
  const guide=VisualTeacher.guide({size:9,initial_board:board,steps:[{board:trial.board,move}]},
    {lesson:{},initial_player:1,moves:[]},true);
  assert.doesNotMatch(guide.steps[0].text,/A9/);
  assert.equal(guide.steps[1].tactic,'扑 · 可倒扑');
  assert.equal(guide.steps[1].text,read(board,move).text);
});
