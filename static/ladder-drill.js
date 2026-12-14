(() => {
  'use strict';

  const signature = board => board.flat().join('');
  const copy = board => board.map(row => row.slice());

  function neighbors(board, x, y) {
    return [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
      .filter(([nextX, nextY]) => nextX >= 0 && nextY >= 0 && nextX < board.length && nextY < board.length);
  }

  function group(board, x, y) {
    const color = board[y][x], stones = new Map(), liberties = new Map(), pending = [[x, y]];
    if (!color) return {stones: [], liberties: []};
    while (pending.length) {
      const point = pending.pop(), [currentX, currentY] = point, key = point.join(',');
      if (stones.has(key)) continue;
      stones.set(key, point);
      for (const adjacent of neighbors(board, currentX, currentY)) {
        const [nextX, nextY] = adjacent, value = board[nextY][nextX];
        if (!value) liberties.set(adjacent.join(','), adjacent);
        else if (value === color && !stones.has(adjacent.join(','))) pending.push(adjacent);
      }
    }
    return {stones: [...stones.values()], liberties: [...liberties.values()]};
  }

  function play(board, x, y, color, history) {
    if (board[y][x]) return null;
    const next = copy(board);
    next[y][x] = color;
    for (const [nextX, nextY] of neighbors(next, x, y)) {
      if (next[nextY][nextX] !== 3 - color) continue;
      const enemy = group(next, nextX, nextY);
      if (!enemy.liberties.length) {
        for (const [stoneX, stoneY] of enemy.stones) next[stoneY][stoneX] = 0;
      }
    }
    if (!group(next, x, y).liberties.length || history.has(signature(next))) return null;
    return next;
  }

  function read(board, target) {
    const history = new Set([signature(board)]);
    let visited = 0;

    function search(position, color, depth) {
      if (position[target.y][target.x] !== 2) return {caught: true, moves: []};
      const chain = group(position, target.x, target.y);
      if (chain.liberties.length >= 3) return {caught: false, moves: []};
      if (depth >= board.length * 4 || ++visited > 20000) return null;
      const candidates = new Map(chain.liberties.map(point => [point.join(','), point]));
      if (color === 2) {
        for (const [stoneX, stoneY] of chain.stones) {
          for (const [adjacentX, adjacentY] of neighbors(position, stoneX, stoneY)) {
            if (position[adjacentY][adjacentX] !== 1) continue;
            const enemy = group(position, adjacentX, adjacentY);
            if (enemy.liberties.length === 1) {
              const point = enemy.liberties[0];
              candidates.set(point.join(','), point);
            }
          }
        }
      }
      let selected = null, unresolved = false;
      const legal = [];
      for (const [x, y] of candidates.values()) {
        const next = play(position, x, y, color, history);
        if (next) legal.push({x, y, next});
      }
      if (color === 2 && !legal.length) {
        for (let y = 0; y < position.length && !legal.length; y++) {
          for (let x = 0; x < position.length && !legal.length; x++) {
            const next = play(position, x, y, color, history);
            if (next) legal.push({x, y, next});
          }
        }
      }
      for (const {x, y, next} of legal) {
        const key = signature(next);
        history.add(key);
        const child = search(next, 3 - color, depth + 1);
        history.delete(key);
        if (!child) {
          unresolved = true;
          continue;
        }
        const result = {caught: child.caught, moves: [{x, y, color}, ...child.moves]};
        const preferred = color === 1 ? result.caught : !result.caught;
        const previousPreferred = selected && (color === 1 ? selected.caught : !selected.caught);
        const betterLength = selected && (color === 1 && result.caught
          ? result.moves.length < selected.moves.length
          : result.moves.length > selected.moves.length);
        if (!selected || (preferred && !previousPreferred) || (preferred === previousPreferred && betterLength)) {
          selected = result;
        }
      }
      if (selected && (color === 1 ? selected.caught : !selected.caught)) return selected;
      return unresolved ? null : selected;
    }

    return search(board, 1, 0);
  }

  function transformPoint(size, symmetry, x, y) {
    if (symmetry >= 4) x = size - 1 - x;
    for (let turn = 0; turn < symmetry % 4; turn++) [x, y] = [size - 1 - y, x];
    return {x, y};
  }

  function generate(size, random = Math.random) {
    if (size !== 9 && size !== 19) throw new RangeError('请选择9路或19路棋盘。');
    if (typeof random !== 'function') throw new TypeError('random必须是随机数函数。');
    function choose(length) {
      const value = random();
      if (!Number.isFinite(value) || value < 0 || value >= 1) throw new RangeError('随机数必须在0（含）到1（不含）之间。');
      return Math.floor(value * length);
    }

    const withBreaker = choose(2) === 1;
    const target = {x: 1 + choose(size - 5), y: 1 + choose(size - 5)};
    const symmetry = choose(8);
    let board = Array.from({length: size}, () => Array(size).fill(0));
    board[target.y][target.x] = 2;
    board[target.y - 1][target.x] = 1;
    board[target.y][target.x - 1] = 1;
    board[target.y + 1][target.x - 1] = 1;
    let answer = read(board, target);
    if (!answer?.caught) throw new Error('未能验证征吃，请重新出题。');

    if (withBreaker) {
      const candidates = answer.moves.filter((move, index) => move.color === 2 && index >= 5
        && Math.abs(move.x - target.x) + Math.abs(move.y - target.y) >= 4);
      const offset = choose(candidates.length);
      let verified = false;
      for (let attempt = 0; attempt < candidates.length; attempt++) {
        const breaker = candidates[(offset + attempt) % candidates.length], candidate = copy(board);
        candidate[breaker.y][breaker.x] = 2;
        const result = read(candidate, target);
        if (!result || result.caught || result.moves.length < 4) continue;
        let final = candidate;
        const seen = new Set([signature(final)]);
        for (const move of result.moves) {
          final = play(final, move.x, move.y, move.color, seen);
          seen.add(signature(final));
        }
        if (!group(final, target.x, target.y).stones.some(([x, y]) => x === breaker.x && y === breaker.y)) continue;
        board = candidate;
        answer = result;
        verified = true;
        break;
      }
      if (!verified) throw new Error('未能验证引征，请重新出题。');
    }

    const transformed = Array.from({length: size}, () => Array(size).fill(0));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const point = transformPoint(size, symmetry, x, y);
        transformed[point.y][point.x] = board[y][x];
      }
    }
    return {
      board: transformed,
      target: transformPoint(size, symmetry, target.x, target.y),
      caught: answer.caught,
      moves: answer.moves.map(move => ({...transformPoint(size, symmetry, move.x, move.y), color: move.color})),
      explanation: answer.caught
        ? '能征吃。黑棋选对方向，连续打吃，把白棋赶到边上，填掉最后一口气。'
        : '不能征吃：前方有白棋引征。白棋接上援兵后至少有三口气，黑棋无法继续打吃；这不表示白棋已经做活。',
    };
  }

  globalThis.LadderDrill = Object.freeze({generate});
})();
