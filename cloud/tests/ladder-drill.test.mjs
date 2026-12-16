import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {boardFor, group, key, neighbors, play} from '../rules.mjs';
import {ladderLessons} from '../foundation-ladders.mjs';

const source = readFileSync(new URL('../../static/ladder-drill.js', import.meta.url), 'utf8');
const rulesSource = readFileSync(new URL('../../static/move-coach.js', import.meta.url), 'utf8');

function load({shared = false, clock = performance} = {}) {
  const context = vm.createContext({performance: clock});
  if (shared) new vm.Script(rulesSource, {filename: 'move-coach.js'}).runInContext(context);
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

function verifiedCapture(board, target, allWhiteReplies = false, firstColor = 1) {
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
  return solve(plain(board), firstColor, [key(board)], 0);
}

test('classic script exposes synchronous offline generation and chase, and validates generator inputs', () => {
  assert.deepEqual(Object.keys(drill), ['generate', 'chase']);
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

const boardKey = board => board.map(row => row.join('')).join('/');
const frozenClock = {now: () => 0};

function atariPosition(size = 9, defender = 2, support = true) {
  const board = Array.from({length: size}, () => Array(size).fill(0));
  const target = {x: 2, y: 2};
  board[2][2] = defender;
  for (const [x, y] of [[2, 1], [1, 2], [1, 3], [3, 2]]) board[y][x] = 3 - defender;
  if (support) board[4][4] = 3 - defender;
  return {board, target};
}

function rotated(position, symmetry) {
  const size = position.board.length;
  function point(x, y) {
    if (symmetry >= 4) x = size - 1 - x;
    for (let turn = 0; turn < symmetry % 4; turn++) [x, y] = [size - 1 - y, x];
    return {x, y};
  }
  const board = Array.from({length: size}, () => Array(size).fill(0));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const next = point(x, y);
      board[next.y][next.x] = position.board[y][x];
    }
  }
  return {board, target: point(position.target.x, position.target.y)};
}

function replayChase(board, target, answer, seen = new Set([boardKey(board)])) {
  assert.ok(answer && Array.isArray(answer.moves), '必须证明存在能提掉目标的变化');
  assert.deepEqual(Object.keys(answer), ['moves']);
  assert.ok(answer.moves.length >= 4);
  const initial = key(board), defender = board[target.y][target.x], attacker = 3 - defender;
  const history = [...seen].map(value => value.replaceAll('/', ''));
  let position = plain(board);
  for (const [index, move] of answer.moves.entries()) {
    assert.equal(move.color, index % 2 ? attacker : defender, '从逃方开始交替落子');
    assert.equal(position[target.y][target.x], defender, '提子后不能继续演示');
    position = play(position, move.x, move.y, move.color, history).board;
    history.push(key(position));
    if (position[target.y][target.x] === defender) {
      const liberties = group(position, target.x, target.y).liberties.length;
      assert.equal(liberties, move.color === defender ? 2 : 1, '逃方延气，追方每手继续打吃');
    }
  }
  assert.equal(answer.moves.at(-1).color, attacker);
  assert.equal(key(board), initial, '搜索与回放不能改写输入棋盘');
  if (position[target.y][target.x] !== defender) return position;
  const chain = group(position, target.x, target.y);
  assert.equal(chain.liberties.length, 1);
  assert.equal(play(position, ...chain.liberties[0], attacker, history).board[target.y][target.x], 0);
  for (let y = 0; y < position.length; y++) {
    for (let x = 0; x < position.length; x++) {
      let next;
      try {
        next = play(position, x, y, defender, history).board;
      } catch {
        continue;
      }
      const remaining = group(next, target.x, target.y).liberties;
      assert.equal(remaining.length, 1, '演示终点须排除全盘所有合法救子手，包括旁边反提');
      assert.equal(play(next, ...remaining[0], attacker, [...history, key(next)]).board[target.y][target.x], 0);
    }
  }
  return position;
}

for (const shared of [false, true]) {
  const reader = load({shared, clock: frozenClock});
  const label = shared ? '共用 GoBoardRules' : '独立脚本';

  for (const size of [9, 19]) {
    test(`${label} ${size}路：黑白互换和八种对称均证明转弯征吃，结束于无合法逃法的打吃`, () => {
      for (const defender of [1, 2]) {
        for (let symmetry = 0; symmetry < 8; symmetry++) {
          const {board, target} = rotated(atariPosition(size, defender), symmetry);
          const seen = new Set([boardKey(board)]), originalHistory = [...seen];
          const answer = reader.chase(board, target, seen);
          const final = replayChase(board, target, answer, seen);
          assert.equal(final[target.y][target.x], defender);
          assert.deepEqual([...seen], originalHistory, '历史 Set 不能被搜索分支污染');
          const normalized = board.map(row => row.map(value => !value || defender === 2 ? value : 3 - value));
          assert.equal(verifiedCapture(normalized, target, false, 2), true);
        }
      }
    });

    test(`${label} ${size}路：无接应的长征与白方引征由独立规则确认`, () => {
      const {board, target} = atariPosition(size, 2, false);
      replayChase(board, target, reader.chase(board, target, new Set([boardKey(board)])));
      board[5][5] = 2;
      assert.equal(reader.chase(board, target, new Set([boardKey(board)])), null);
      assert.equal(verifiedCapture(board, target, true, 2), false);
    });
  }

  test(`${label}：已有基础题的二子、三子、四子目标仍能沿阶梯追赶`, () => {
    for (const lesson of ladderLessons.slice(0, 5)) {
      const before = boardFor(lesson);
      const board = play(before, ...lesson.tree.children[0].move, 1).board;
      const [x, y] = lesson.objective.targets[0], target = {x, y};
      const seen = new Set([boardKey(before), boardKey(board)]);
      replayChase(board, target, reader.chase(board, target, seen), seen);
    }
  });

  test(`${label}：旁边反提可救目标，不能只计算最后一口气的长出`, () => {
    for (const defender of [1, 2]) {
      const {board, target} = atariPosition(9, defender, false);
      board[1][3] = board[2][4] = defender;
      const counter = play(board, 3, 3, defender).board;
      assert.equal(counter[2][3], 0);
      assert.equal(group(counter, target.x, target.y).liberties.length, 2);
      const normalized = board.map(row => row.map(value => !value || defender === 2 ? value : 3 - value));
      assert.equal(verifiedCapture(normalized, target, true, 2), false);
      assert.equal(reader.chase(board, target, new Set([boardKey(board)])), null);
    }
  });

  test(`${label}：旁边反提后仍被征吃时，合法反提包含在证明变化中`, () => {
    const lesson = ladderLessons[7], before = boardFor(lesson);
    const board = play(before, ...lesson.tree.children[0].move, 1).board;
    const [x, y] = lesson.objective.targets[0], target = {x, y};
    const seen = new Set([boardKey(before), boardKey(board)]);
    const answer = reader.chase(board, target, seen);
    replayChase(board, target, answer, seen);
    let position = board, captures = 0;
    for (const move of answer.moves) {
      const result = play(position, move.x, move.y, move.color);
      if (move.color === 2) captures += result.captured;
      position = result.board;
    }
    assert.ok(captures > 0);
    assert.equal(verifiedCapture(board, target, true, 2), true);
  });

  test(`${label}：一步闷吃、一般打吃、尚未打吃及直线追赶均返回 null`, () => {
    const {board, target} = atariPosition();
    board[3][3] = board[4][2] = 1;
    assert.equal(group(board, target.x, target.y).liberties.length, 1);
    assert.equal(reader.chase(board, target, new Set([boardKey(board)])), null);
    const ordinary = atariPosition();
    ordinary.board[3][1] = 0;
    assert.equal(reader.chase(ordinary.board, ordinary.target, new Set([boardKey(ordinary.board)])), null);
    ordinary.board[2][3] = 0;
    assert.equal(reader.chase(ordinary.board, ordinary.target, new Set([boardKey(ordinary.board)])), null);

    const straight = Array.from({length: 9}, () => Array(9).fill(0));
    straight[2][1] = 2;
    for (let x = 0; x < 9; x++) straight[1][x] = 1;
    for (const [x, y] of [[0, 2], [0, 3], [1, 3], [8, 3]]) straight[y][x] = 1;
    for (let x = 1; x < 9; x++) straight[4][x] = 2;
    assert.equal(verifiedCapture(straight, {x: 1, y: 2}, true, 2), true, '直线题须确实可吃');
    assert.equal(reader.chase(straight, {x: 1, y: 2}, new Set([boardKey(straight)])), null);
  });

  test(`${label}：禁全局同形同时约束逃方、追方和演示终点的提子`, () => {
    const {board, target} = atariPosition();
    const seen = new Set([boardKey(board)]);
    const answer = reader.chase(board, target, seen);
    assert.ok(answer);
    let position = plain(board);
    for (const move of answer.moves) {
      position = play(position, move.x, move.y, move.color).board;
      const restricted = new Set([...seen, boardKey(position)]);
      assert.equal(reader.chase(board, target, restricted), null, `禁着 ${move.x},${move.y} 不能作为强制变化`);
      assert.equal(restricted.size, 2);
    }
    const captured = play(position, ...group(position, target.x, target.y).liberties[0], 1).board;
    assert.equal(reader.chase(board, target, new Set([...seen, boardKey(captured)])), null);
    const distantReply = play(board, 8, 8, 2).board;
    const forbiddenCapture = play(distantReply, ...group(distantReply, target.x, target.y).liberties[0], 1).board;
    assert.equal(reader.chase(board, target, new Set([...seen, boardKey(forbiddenCapture)])), null,
      '远处应手也可能让提子触犯历史同形，不能据此省略防守反例');
  });

  test(`${label}：旁边自紧气改变提子范围并触犯同形时保守返回 null`, () => {
    const {board, target} = atariPosition(9, 2, false);
    board[4][4] = 2;
    for (const [x, y] of [[5, 4], [3, 5], [5, 5], [4, 6]]) board[y][x] = 1;
    const seen = new Set([boardKey(board)]);
    const answer = reader.chase(board, target, seen);
    const terminal = replayChase(board, target, answer, seen);
    const reply = play(terminal, 4, 5, 2).board;
    const forbidden = play(reply, ...group(reply, target.x, target.y).liberties[0], 1).board;
    assert.equal(forbidden[5][4], 0, '反例中的应手本身也被提掉');
    assert.equal(reader.chase(board, target, new Set([...seen, boardKey(forbidden)])), null);
  });
}

test('chase 输入边界保守返回 null，并保留冻结棋盘、目标与历史及输出隔离', () => {
  const reader = load({clock: frozenClock}), {board, target} = atariPosition();
  for (const invalid of [undefined, [], Array(9), board.map(row => row.slice(1)), board.map(row => row.map(() => '0'))]) {
    assert.equal(reader.chase(invalid, target, new Set()), null);
  }
  for (const invalid of [undefined, {}, {x: -1, y: 2}, {x: 9, y: 2}, {x: 2.5, y: 2}, {x: 0, y: 0}]) {
    assert.equal(reader.chase(board, invalid, new Set([boardKey(board)])), null);
  }
  for (const invalid of [undefined, [], new Set(), new Set([key(board)]), new Set([boardKey(board), null])]) {
    assert.equal(reader.chase(board, target, invalid), null);
  }
  const invalid = plain(board);
  invalid[0][0] = 2;
  invalid[0][1] = invalid[1][0] = 1;
  assert.equal(reader.chase(invalid, target, new Set([boardKey(invalid)])), null);
  board.forEach(Object.freeze);
  Object.freeze(board);
  Object.freeze(target);
  const seen = Object.freeze(new Set([boardKey(board)]));
  const first = reader.chase(board, target, seen);
  first.moves[0].x = -1;
  first.moves.length = 0;
  replayChase(board, target, reader.chase(board, target, seen), seen);
  assert.equal(seen.size, 1);
});

test('chase 允许规则脚本后载入，并实际复用 GoBoardRules 的合法落子', () => {
  const context = vm.createContext({performance: frozenClock});
  vm.runInContext(source, context);
  vm.runInContext(rulesSource, context);
  const rules = context.GoBoardRules;
  let played = 0;
  context.GoBoardRules = {...rules, play(...args) {
    played++;
    return rules.play(...args);
  }};
  const {board, target} = atariPosition();
  replayChase(board, target, context.LadderDrill.chase(board, target, new Set([rules.boardKey(board)])));
  assert.ok(played > 0);
});

test('chase 搜索超时返回 null，下一次调用仍能独立完成证明', () => {
  let reads = 0, limited = true;
  const clock = {now: () => limited && ++reads > 4 ? 11 : 0};
  const reader = load({clock}), {board, target} = atariPosition();
  const seen = new Set([boardKey(board)]);
  assert.equal(reader.chase(board, target, seen), null);
  assert.equal(seen.size, 1);
  limited = false;
  replayChase(board, target, reader.chase(board, target, seen), seen);
});

test('chase 9/19路真实时钟耗时保持在每手预算，复杂局面可退回 null', context => {
  const durations = [];
  for (const shared of [false, true]) {
    const reader = load({shared});
    for (const size of [9, 19]) {
      const {board, target} = atariPosition(size, 2, false);
      const seen = new Set([boardKey(board)]);
      let proved = 0;
      for (let run = 0; run < 12; run++) {
        const started = performance.now();
        const result = reader.chase(board, target, seen);
        durations.push(performance.now() - started);
        if (result) proved++;
      }
      assert.ok(proved > 0, `${size}路基本长征应至少完成一次证明`);
    }
  }
  durations.sort((a, b) => a - b);
  assert.ok(durations[Math.floor(durations.length / 2)] < 15);
  context.diagnostic(`48次长征调用，中位 ${durations[24].toFixed(2)}ms，最大 ${durations.at(-1).toFixed(2)}ms`);
});
