import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {group, key, neighbors, play} from '../rules.mjs';

const source = readFileSync(new URL('../../static/ladder-drill.js', import.meta.url), 'utf8');

function load() {
  const context = vm.createContext({});
  new vm.Script(source, {filename: 'ladder-drill.js'}).runInContext(context);
  return context.LadderDrill;
}

const drill = load();
const plain = value => JSON.parse(JSON.stringify(value));

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function controlled(breaker, symmetry = 0, horizontal = 0.25, vertical = 0.5, breakerChoice = 0.5) {
  const values = [breaker ? 0.75 : 0.25, horizontal, vertical, (symmetry + 0.5) / 8, breakerChoice];
  return () => values.shift() ?? 0.5;
}

function replay(puzzle) {
  const {target} = puzzle;
  let board = plain(puzzle.board);
  const initial = key(board), history = [initial];
  assert.equal(board[target.y][target.x], 2);
  assert.equal(group(board, target.x, target.y).liberties.length, 2);
  assert.ok(puzzle.moves.length >= 4);
  for (const row of board) {
    assert.equal(row.length, board.length);
    for (const value of row) assert.ok([0, 1, 2].includes(value));
  }
  for (let y = 0; y < board.length; y++) {
    for (let x = 0; x < board.length; x++) {
      if (board[y][x]) assert.ok(group(board, x, y).liberties.length);
    }
  }
  for (const [index, move] of puzzle.moves.entries()) {
    assert.equal(move.color, index % 2 + 1);
    assert.ok(Number.isInteger(move.x) && Number.isInteger(move.y));
    assert.equal(board[target.y][target.x], 2, '演示不能在提子之后继续');
    assert.ok(group(board, target.x, target.y).liberties.length < 3, '演示不能在脱离征吃之后继续');
    board = play(board, move.x, move.y, move.color, history).board;
    history.push(key(board));
    if (move.color === 1 && board[target.y][target.x] === 2) {
      assert.equal(group(board, target.x, target.y).liberties.length, 1, '每手黑棋必须打吃');
    }
  }
  assert.equal(key(puzzle.board), initial, '回放不能改写初始局面');
  if (puzzle.caught) {
    assert.equal(board[target.y][target.x], 0);
    assert.equal(puzzle.moves.at(-1).color, 1);
    assert.match(puzzle.explanation, /能征吃/);
  } else {
    assert.equal(board[target.y][target.x], 2);
    assert.ok(group(board, target.x, target.y).liberties.length >= 3);
    assert.equal(puzzle.moves.at(-1).color, 2);
    const breaker = puzzle.board.flatMap((row, y) => row.flatMap((color, x) =>
      color === 2 && (x !== target.x || y !== target.y) ? [{x, y}] : []));
    assert.equal(breaker.length, 1);
    assert.ok(group(board, target.x, target.y).stones.some(([x, y]) => x === breaker[0].x && y === breaker[0].y));
    assert.match(puzzle.explanation, /引征/);
    assert.match(puzzle.explanation, /不表示.*做活/);
  }
  return board;
}

function verifiedCapture(board, target, allWhiteReplies = false) {
  function attempt(position, x, y, color, history) {
    try {
      return play(position, x, y, color, history).board;
    } catch {
      return null;
    }
  }
  function immediate(position, history) {
    if (position[target.y][target.x] !== 2) return true;
    const liberties = group(position, target.x, target.y).liberties;
    if (liberties.length !== 1) return false;
    const next = attempt(position, ...liberties[0], 1, history);
    return !!next && next[target.y][target.x] !== 2;
  }
  function solve(position, color, history, depth) {
    if (position[target.y][target.x] !== 2) return true;
    const chain = group(position, target.x, target.y);
    if (chain.liberties.length >= 3) return false;
    assert.ok(depth < board.length * 4, '独立验证不能以搜索截断冒充脱逃');
    if (color === 1) {
      return chain.liberties.some(([x, y]) => {
        const next = attempt(position, x, y, color, history);
        return next && solve(next, 2, [...history, key(next)], depth + 1);
      });
    }
    const candidates = new Map(chain.liberties.map(point => [point.join(','), point]));
    if (allWhiteReplies) {
      for (let y = 0; y < position.length; y++) {
        for (let x = 0; x < position.length; x++) {
          if (!position[y][x]) candidates.set(`${x},${y}`, [x, y]);
        }
      }
    } else {
      for (const stone of chain.stones) {
        for (const [x, y] of neighbors(position, ...stone)) {
          if (position[y][x] !== 1) continue;
          const enemy = group(position, x, y);
          if (enemy.liberties.length === 1) candidates.set(enemy.liberties[0].join(','), enemy.liberties[0]);
        }
      }
    }
    for (const [x, y] of candidates.values()) {
      const next = attempt(position, x, y, color, history);
      if (!next) continue;
      const seen = [...history, key(next)];
      if (immediate(next, seen)) continue;
      if (!solve(next, 1, seen, depth + 1)) return false;
    }
    return immediate(position, history);
  }
  return solve(plain(board), 1, [key(board)], 0);
}

test('classic script exposes only a synchronous offline generator and validates inputs', () => {
  assert.deepEqual(Object.keys(drill), ['generate']);
  assert.ok(Object.isFrozen(drill));
  assert.doesNotThrow(() => replay(drill.generate(9)));
  for (const size of [undefined, 0, 13, '9', 20]) {
    assert.throws(() => drill.generate(size), /9路或19路/);
  }
  assert.throws(() => drill.generate(9, null), /随机数函数/);
  for (const value of [NaN, Infinity, -0.1, 1, '0.5']) {
    assert.throws(() => drill.generate(9, () => value), /随机数必须/);
  }
});

for (const size of [9, 19]) {
  test(`${size}路：192个固定种子均可合法回放，包含能征和引征脱逃`, () => {
    const outcomes = new Set(), layouts = new Set();
    for (let seed = 0; seed < 192; seed++) {
      const puzzle = drill.generate(size, seeded(seed * 104729));
      assert.equal(puzzle.board.length, size);
      assert.deepEqual(Object.keys(puzzle).sort(), ['board', 'caught', 'explanation', 'moves', 'target']);
      assert.equal(typeof puzzle.caught, 'boolean');
      replay(puzzle);
      outcomes.add(puzzle.caught);
      layouts.add(key(puzzle.board));
    }
    assert.equal(outcomes.size, 2);
    assert.ok(layouts.size >= 80);
  });

  for (const caught of [true, false]) {
    test(`${size}路：${caught ? '能征' : '引征'}由独立规则搜索验证，包括全部合法白应手及停一手`, () => {
      const puzzle = drill.generate(size, controlled(!caught));
      assert.equal(puzzle.caught, caught);
      replay(puzzle);
      assert.equal(verifiedCapture(puzzle.board, puzzle.target, true), caught);
      if (!caught) {
        const withoutBreaker = plain(puzzle.board);
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            if (withoutBreaker[y][x] === 2 && (x !== puzzle.target.x || y !== puzzle.target.y)) {
              withoutBreaker[y][x] = 0;
            }
          }
        }
        assert.equal(verifiedCapture(withoutBreaker, puzzle.target), true, '移除引征子后必须能征');
      }
    });

    test(`${size}路：${caught ? '能征' : '引征'}的八种旋转镜像保持答案与完整回放一致`, () => {
      const original = plain(drill.generate(size, controlled(!caught)));
      const layouts = new Set();
      for (let symmetry = 0; symmetry < 8; symmetry++) {
        const puzzle = drill.generate(size, controlled(!caught, symmetry));
        assert.equal(puzzle.caught, original.caught);
        replay(puzzle);
        function point(x, y) {
          if (symmetry >= 4) x = size - 1 - x;
          for (let turn = 0; turn < symmetry % 4; turn++) [x, y] = [size - 1 - y, x];
          return {x, y};
        }
        assert.deepEqual(plain(puzzle.target), point(original.target.x, original.target.y));
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const next = point(x, y);
            assert.equal(puzzle.board[next.y][next.x], original.board[y][x]);
          }
        }
        assert.deepEqual(plain(puzzle.moves), original.moves.map(move => ({...point(move.x, move.y), color: move.color})));
        layouts.add(key(puzzle.board));
      }
      assert.equal(layouts.size, 8);
    });
  }

  test(`${size}路：固定随机输入可复现，极值随机数不会重试挂起或共享棋盘`, () => {
    for (const value of [0, 0.499999, 0.5, 0.999999]) {
      const first = plain(drill.generate(size, () => value));
      assert.deepEqual(plain(drill.generate(size, () => value)), first);
      replay(first);
      first.board[first.target.y][first.target.x] = 0;
      first.moves.length = 0;
      const fresh = drill.generate(size, () => value);
      assert.equal(fresh.board[fresh.target.y][fresh.target.x], 2);
      assert.ok(fresh.moves.length);
    }
  });

  test(`${size}路：穷举所有起点和可抽到的引征位置，每局均有已验证结果`, () => {
    let generated = 0;
    for (let horizontal = 0; horizontal < size - 5; horizontal++) {
      for (let vertical = 0; vertical < size - 5; vertical++) {
        const horizontalDraw = (horizontal + 0.5) / (size - 5);
        const verticalDraw = (vertical + 0.5) / (size - 5);
        const capture = drill.generate(size, controlled(false, 0, horizontalDraw, verticalDraw));
        assert.equal(capture.caught, true);
        replay(capture);
        generated++;
        const candidateCount = capture.moves.filter((move, index) => move.color === 2 && index >= 5
          && Math.abs(move.x - capture.target.x) + Math.abs(move.y - capture.target.y) >= 4).length;
        assert.ok(candidateCount > 0);
        for (let candidate = 0; candidate < candidateCount; candidate++) {
          const escape = drill.generate(size, controlled(true, 0, horizontalDraw, verticalDraw, (candidate + 0.5) / candidateCount));
          assert.equal(escape.caught, false);
          replay(escape);
          generated++;
        }
      }
    }
    console.log(`${size}路：穷举验证${generated}局`);
  });
}
