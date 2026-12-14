import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {play, group, key} from '../rules.mjs';

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL('../../static/move-coach.js', import.meta.url), 'utf8'), context);
const explain = input => JSON.parse(JSON.stringify(context.MoveCoach.explain(input)));
const empty = (size = 9) => Array.from({length:size}, () => Array(size).fill(0));
function position(stones, size = 9, color = 1) {
  const board = empty(size);
  for (const [x,y,stone] of stones) board[y][x] = color === 1 ? stone : 3 - stone;
  return board;
}
function move(before, x, y, color = 1, history = []) {
  const after = play(before, x, y, color, history.map(key)).board;
  return {before, after, x, y, color, history};
}
function contract(result, size = 9) {
  assert.deepEqual(Object.keys(result).sort(), ['better','hint','marks','retry','text','title']);
  for (const field of ['title','text','hint']) {
    assert.equal(typeof result[field], 'string');
    assert.match(result[field], /[\u4e00-\u9fff]/);
  }
  assert.equal(typeof result.retry, 'boolean');
  assert.equal(result.retry, result.better !== null);
  for (const point of [...result.marks, ...(result.better ? [result.better] : [])]) {
    assert.deepEqual(Object.keys(point).sort(), ['x','y']);
    assert.ok(Number.isInteger(point.x) && point.x >= 0 && point.x < size);
    assert.ok(Number.isInteger(point.y) && point.y >= 0 && point.y < size);
  }
  assert.equal(new Set(result.marks.map(point => `${point.x},${point.y}`)).size, result.marks.length);
}
const singleCapture = [[1,1,2],[0,1,1],[2,1,1],[1,0,1]];
const koShape = [...singleCapture,[0,2,2],[2,2,2],[1,3,2]];
const snapbackShape = [
  [0,0,2],[0,1,1],[1,1,1],[2,0,2],[2,1,2],[0,2,2],[1,2,2]
];

test('classic script works without DOM, imports, network or engine dependencies', () => {
  assert.deepEqual(Object.keys(context.MoveCoach), ['explain']);
  for (const size of [9,19]) for (const color of [1,2]) {
    const input = move(empty(size), size - 1, size - 1, color);
    const snapshot = structuredClone(input);
    const result = explain(input);
    contract(result, size);
    assert.match(result.text, new RegExp(`${color === 1 ? '黑棋' : '白棋'}落在 ${size === 9 ? 'J' : 'T'}1`));
    assert.match(result.text, /2 口气/);
    assert.equal(result.retry, false);
    assert.deepEqual(input, snapshot);
  }
});

test('captures and missed captures work for both colors on 9 and 19 lines', () => {
  for (const size of [9,19]) for (const color of [1,2]) {
    const board = position(singleCapture, size, color);
    const captured = explain(move(board, 1, 2, color));
    assert.equal(captured.title, '提子');
    assert.match(captured.text, /提掉了[黑白]棋 1 子/);
    assert.match(captured.text, new RegExp(`B${size - 1}`));
    assert.equal(captured.better, null);
    const input = move(board, size - 1, size - 1, color);
    const missed = explain(input);
    contract(missed, size);
    assert.equal(missed.retry, true);
    assert.deepEqual(missed.better, {x:1,y:2});
    assert.match(missed.hint, new RegExp(`B${size - 2}`));
    const trial = play(board, missed.better.x, missed.better.y, color, [key(board)]);
    assert.equal(trial.captured, 1);
    assert.ok(group(trial.board, missed.better.x, missed.better.y).liberties.length >= 2);
    assert.match(missed.text, /不表示原走法错误/);
  }
});

test('multi-stone capture and shared liberty captures count real removed stones once', () => {
  const board = position([[0,0,2],[1,0,2],[2,0,1],[0,1,1]]);
  const result = explain(move(board, 1, 1));
  assert.match(result.text, /提掉了白棋 2 子/);
  const shared = position([[1,0,2],[0,1,2],[2,0,1],[1,1,1],[0,2,1]]);
  assert.match(explain(move(shared, 0, 0)).text, /提掉了白棋 2 子/);
});

test('atari and double atari count chains rather than individual touching stones', () => {
  for (const color of [1,2]) {
    const board = position([[1,1,2],[0,1,1],[1,0,1]], 9, color);
    const atari = explain(move(board, 2, 1, color));
    assert.equal(atari.title, '打吃');
    const double = position([[1,0,2],[3,0,2],[0,0,1],[3,1,1]], 9, color);
    const result = explain(move(double, 2, 0, color));
    assert.equal(result.title, '双打吃');
    assert.match(result.text, /2 块互不相连/);
    assert.match(result.text, /B9.*B8.*D9.*E9/);
    assert.equal(result.retry, false);
    const chain = position([[1,1,2],[2,1,2],[1,0,1],[2,0,1],[0,1,1],[3,1,1]], 9, color);
    assert.equal(explain(move(chain, 1, 2, color)).title, '打吃');
  }
});

test('escape by extension and by capture is described without claiming unconditional life', () => {
  for (const color of [1,2]) {
    const threatened = position(singleCapture.map(([x,y,stone]) => [x,y,3 - stone]), 9, color);
    const escape = explain(move(threatened, 1, 2, color));
    assert.equal(escape.title, '暂时解除打吃');
    assert.match(escape.text, /从 1 口气变为 3 口气/);
    assert.match(escape.text, /不代表已经做活/);
    assert.equal(escape.retry, false);
    const captureRescue = position([[0,0,1],[1,0,2],[2,0,1]], 9, color);
    const result = explain(move(captureRescue, 1, 1, color));
    assert.match(result.text, /提掉了.*1 子/);
    assert.match(result.text, /暂时解除了打吃/);
  }
});

test('existing threatened chains stay factual and suppress sacrifice accusations or retry', () => {
  const board = position(singleCapture.map(([x,y,stone]) => [x,y,3 - stone]));
  const result = explain(move(board, 8, 8));
  assert.equal(result.title, '还有棋块被打吃');
  assert.match(result.text, /仍剩 1 口气/);
  assert.match(result.text, /不判断是否应当弃子/);
  assert.equal(result.retry, false);
  assert.equal(result.better, null);
});

test('self atari warns only about verified immediate capture and never mandates retry', () => {
  const board = position([[0,0,1],[1,1,2],[0,2,2]]);
  const input = move(board, 0, 1);
  const result = explain(input);
  assert.equal(result.title, '自紧气');
  assert.match(result.text, /白棋下一手可合法/);
  assert.match(result.text, /不判定走错/);
  assert.equal(result.retry, false);
  const reply = play(input.after, 1, 0, 2);
  const forbidden = explain({...input, history:[reply.board]});
  assert.match(forbidden.text, /直接占这口气的提子不合法/);
  assert.doesNotMatch(forbidden.text, /下一手可合法/);
});

test('immediate ko recapture and older positional superko are excluded from suggestions', () => {
  for (const size of [9,19]) for (const color of [1,2]) {
    const before = position(singleCapture, size, color);
    const forbidden = play(before, 1, 2, color).board;
    const result = explain(move(before, size - 1, size - 1, color, [forbidden]));
    assert.equal(result.retry, false);
    const koBefore = position(koShape, size, color);
    const koAfter = play(koBefore, 1, 2, color).board;
    const recapture = explain({
      before:koAfter, after:koBefore, x:1, y:1, color:3 - color, history:[koBefore]
    });
    assert.match(recapture.text, /打劫或全局同形禁着/);
    assert.equal(recapture.better, null);
    const koOpportunity = explain(move(koBefore, size - 1, size - 1, color));
    assert.equal(koOpportunity.retry, false);
    const olderHistory = [forbidden, empty(size)];
    assert.equal(explain(move(before, size - 1, size - 1, color, olderHistory)).retry, false);
    const koCapture = explain(move(koBefore, 1, 2, color, [koBefore]));
    assert.match(koCapture.text, /直接占这口气的提子不合法/);
    assert.doesNotMatch(koCapture.text, /下一手可合法/);
  }
});

test('snapback and throw-in shapes do not become missed capture recommendations', () => {
  for (const color of [1,2]) {
    const board = position(snapbackShape, 9, color);
    const capture = play(board, 1, 0, color);
    assert.equal(capture.captured, 1);
    const recapture = play(capture.board, 0, 0, 3 - color);
    assert.ok(recapture.captured > capture.captured);
    const missed = explain(move(board, 8, 8, color));
    assert.equal(missed.retry, false);
    const played = explain(move(board, 1, 0, color));
    assert.equal(played.retry, false);
    assert.match(played.text, /倒扑或劫争/);
    const throwIn = position([[0,1,2],[2,1,2],[1,0,2]], 9, color);
    const sacrifice = explain(move(throwIn, 1, 1, color));
    assert.equal(sacrifice.retry, false);
    assert.match(sacrifice.text, /弃子/);
  }
});

test('suicide, occupied points, malformed history and mismatched after stay neutral', () => {
  const board = position([[0,1,2],[1,0,2]]);
  for (const input of [
    undefined, null, {}, {before:empty(13),after:empty(13),x:0,y:0,color:1},
    {before:board,after:board,x:0,y:0,color:1},
    {before:board,after:board,x:0,y:1,color:1},
    {before:board,after:board,x:-1,y:0,color:1},
    {before:board,after:board,x:0,y:0,color:3},
    {...move(empty(),4,4),history:[{board:empty()}]},
    {...move(empty(),4,4),history:[empty(19)]},
    {...move(empty(),4,4),history:null},
    {...move(empty(),4,4),after:empty()},
    {...move(empty(),4,4),before:Array(9)},
    {...move(empty(),4,4),after:empty().map(() => Array(9))}
  ]) {
    const result = explain(input);
    contract(result);
    assert.equal(result.retry, false);
    assert.equal(result.better, null);
  }
  const dead = position([[0,0,2],[1,0,1],[0,1,1]]);
  assert.match(explain({before:dead,after:dead,x:8,y:8,color:1}).text, /已经没有气/);
});

test('retry candidates are legal and improve immediate capture under supplied history', () => {
  for (const color of [1,2]) for (const size of [9,19]) {
    for (const transform of [
      (x,y) => [x,y], (x,y) => [size - 1 - x,y],
      (x,y) => [y,size - 1 - x], (x,y) => [size - 1 - y,x]
    ]) {
      const stones = singleCapture.map(([x,y,stone]) => [...transform(x,y),stone]);
      const before = position(stones, size, color);
      const [x,y] = transform(size - 1,size - 1);
      const input = move(before,x,y,color), result = explain(input);
      assert.equal(result.retry, true);
      const candidate = play(before,result.better.x,result.better.y,color,[key(before)]);
      assert.ok(candidate.captured > play(before,x,y,color).captured);
      assert.ok(group(candidate.board,result.better.x,result.better.y).liberties.length >= 2);
      assert.ok(result.marks.some(point => point.x === result.better.x && point.y === result.better.y));
    }
  }
});

test('a tactical move or an endangered friendly chain suppresses competing capture advice', () => {
  const tactical = position([
    ...singleCapture, [5,5,2],[4,5,1],[5,4,1]
  ]);
  const result = explain(move(tactical,6,5));
  assert.match(result.text, /最后一口气/);
  assert.equal(result.retry, false);
  const threatened = position([
    ...singleCapture, [5,5,1],[4,5,2],[6,5,2],[5,4,2]
  ]);
  const unrescued = explain(move(threatened,8,8));
  assert.match(unrescued.text, /仍剩 1 口气/);
  assert.equal(unrescued.retry, false);
});

test('deterministic legal games agree with independent rules and never mutate snapshots', () => {
  let randomState = 78317;
  const random = limit => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState % limit;
  };
  for (const size of [9,19]) for (const firstColor of [1,2]) {
    let before = empty(size), color = firstColor;
    const history = [];
    for (let turn = 0; turn < 100; turn++) {
      let input = null;
      const start = random(size * size);
      for (let offset = 0; offset < size * size; offset++) {
        const index = (start + offset) % (size * size);
        try {
          input = move(before,index % size,Math.floor(index / size),color,history);
          break;
        } catch {}
      }
      if (!input) break;
      const snapshot = JSON.stringify(input), result = explain(input);
      contract(result,size);
      assert.equal(JSON.stringify(input), snapshot);
      assert.notEqual(result.title, '先核对局面');
      assert.notEqual(result.title, '这手暂不能解释');
      if (result.retry) {
        const trial = play(before,result.better.x,result.better.y,color,[key(before),...history.map(key)]);
        assert.ok(trial.captured > 0);
        assert.ok(group(trial.board,result.better.x,result.better.y).liberties.length >= 2);
      }
      history.push(before);
      before = input.after;
      color = 3 - color;
    }
  }
});
