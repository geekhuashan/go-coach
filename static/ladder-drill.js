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
      const point = pending.pop(), [currentX, currentY] = point, key = currentY * board.length + currentX;
      if (stones.has(key)) continue;
      stones.set(key, point);
      for (const adjacent of neighbors(board, currentX, currentY)) {
        const [nextX, nextY] = adjacent, value = board[nextY][nextX], adjacentKey = nextY * board.length + nextX;
        if (!value) liberties.set(adjacentKey, adjacent);
        else if (value === color && !stones.has(adjacentKey)) pending.push(adjacent);
      }
    }
    return {stones: [...stones.values()], liberties: [...liberties.values()]};
  }

  function play(board, x, y, color, history, boardKey = signature) {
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
    if (!group(next, x, y).liberties.length || history.has(boardKey(next))) return null;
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

  // A bounded proof from an existing atari. Unknown branches never prove a catch.
  function chase(board, target, seen) {
    const now = () => globalThis.performance?.now() ?? Date.now();
    const deadline = now() + 10;
    const rules = globalThis.GoBoardRules;
    const validBoard = rules?.validBoard || (position => Array.isArray(position) &&
      [9, 19].includes(position.length) && Array.from(position).every(row =>
        Array.isArray(row) && row.length === position.length &&
        Array.from(row).every(value => value === 0 || value === 1 || value === 2)));
    if (!validBoard(board) || !target || !Number.isInteger(target.x) || !Number.isInteger(target.y) ||
        target.x < 0 || target.y < 0 || target.x >= board.length || target.y >= board.length ||
        !board[target.y][target.x] || Object.prototype.toString.call(seen) !== '[object Set]') return null;

    const boardKey = rules?.boardKey || (position => position.map(row => row.join('')).join('/'));
    if (!seen.has(boardKey(board))) return null;
    const history = new Set(seen), defender = board[target.y][target.x], attacker = 3 - defender;
    const stride = board.length + 1, targetIndex = target.y * stride + target.x;
    for (const previous of history) {
      if (typeof previous !== 'string' || previous.length !== board.length * stride - 1) return null;
    }
    const inspect = rules?.block ? (position, x, y) => {
      const chain = rules.block(position, {x, y});
      return {
        stones: chain.stones.map(point => [point.x, point.y]),
        liberties: chain.liberties.map(point => [point.x, point.y]),
      };
    } : group;
    const attempt = rules?.play
      ? (position, x, y, color) => rules.play(position, {x, y}, color, history).board || null
      : (position, x, y, color) => play(position, x, y, color, history, boardKey);
    if (inspect(board, target.x, target.y).liberties.length !== 1) return null;

    const checked = new Set();
    for (let y = 0; y < board.length; y++) {
      for (let x = 0; x < board.length; x++) {
        if (!board[y][x] || checked.has(`${x},${y}`)) continue;
        const chain = inspect(board, x, y);
        if (!chain.liberties.length) return null;
        for (const stone of chain.stones) checked.add(stone.join(','));
      }
    }

    let visited = 0, aborted = false;
    function capture(position, chain) {
      const next = attempt(position, ...chain.liberties[0], attacker);
      return next && next[target.y][target.x] !== defender;
    }

    function repetitionEscape(position, chain, candidates) {
      const [captureX, captureY] = chain.liberties[0];
      for (const previous of history) {
        if (previous[targetIndex] !== '0' || previous[captureY * stride + captureX] !== String(attacker)) continue;
        if (now() >= deadline) {
          aborted = true;
          return true;
        }
        let point = null, possible = true;
        for (let y = 0; y < position.length && possible; y++) {
          for (let x = 0; x < position.length; x++) {
            if (previous[y * stride + x] !== String(defender) || position[y][x] === defender) continue;
            if (point || position[y][x]) {
              possible = false;
              break;
            }
            point = [x, y];
          }
        }
        if (!possible || !point || candidates.has(point.join(','))) continue;
        const next = attempt(position, ...point, defender);
        if (!next) continue;
        const key = boardKey(next);
        history.add(key);
        const remaining = inspect(next, target.x, target.y);
        const caught = remaining.liberties.length === 1 && capture(next, remaining);
        history.delete(key);
        if (!caught) return true;
      }
      return false;
    }

    // An array proves a capture, false proves an escape, null is unresolved.
    function search(position, color, depth) {
      if (++visited > 512 || depth >= board.length * 4 || now() >= deadline) {
        aborted = true;
        return null;
      }
      if (position[target.y][target.x] !== defender) return [];
      const chain = inspect(position, target.x, target.y);
      if (chain.liberties.length >= 3) return false;
      const defending = color === defender;
      if (defending && !capture(position, chain)) return null;
      const candidates = new Map(chain.liberties.map(point => [point.join(','), point]));
      if (defending) {
        const adjacentChains = new Set();
        for (const [stoneX, stoneY] of chain.stones) {
          if (now() >= deadline) {
            aborted = true;
            return null;
          }
          for (const [x, y] of neighbors(position, stoneX, stoneY)) {
            if (position[y][x] !== attacker || adjacentChains.has(`${x},${y}`)) continue;
            const enemy = inspect(position, x, y);
            for (const stone of enemy.stones) adjacentChains.add(stone.join(','));
            if (enemy.liberties.length === 1) {
              const point = enemy.liberties[0];
              candidates.set(point.join(','), point);
            }
          }
        }
        // Filling another chain's second liberty can change which stones the
        // capture removes, including whether it is forbidden by superko.
        for (const [x, y] of neighbors(position, ...chain.liberties[0])) {
          if (position[y][x] !== defender) continue;
          const nearby = inspect(position, x, y);
          if (nearby.liberties.length !== 2) continue;
          for (const point of nearby.liberties) candidates.set(point.join(','), point);
        }
        // A distant reply cannot gain a liberty, but can make the capture
        // repeat a historical board. Check such replies without scanning all moves.
        if (repetitionEscape(position, chain, candidates)) return null;
      }
      let selected = null, unresolved = false;
      for (const [x, y] of candidates.values()) {
        if (now() >= deadline) {
          aborted = true;
          return null;
        }
        const next = attempt(position, x, y, color);
        if (!next) continue;
        const remaining = next[target.y][target.x] === defender
          ? inspect(next, target.x, target.y) : {liberties: []};
        if (!defending && remaining.liberties.length > 1) continue;
        const key = boardKey(next);
        history.add(key);
        let child;
        if (defending && remaining.liberties.length === 1) {
          // A futile local reply need not be played in the demonstration.
          child = capture(next, remaining) ? [] : null;
        } else {
          child = search(next, 3 - color, depth + 1);
        }
        history.delete(key);
        if (aborted) return null;
        if (child === null) {
          unresolved = true;
          continue;
        }
        if (defending && child === false) return false;
        if (child === false || (defending && remaining.liberties.length === 1)) continue;
        const moves = [{x, y, color}, ...child];
        if (!defending) return moves;
        if (!selected || moves.length > selected.length) selected = moves;
      }
      if (unresolved) return null;
      return defending ? selected || [] : false;
    }

    const moves = search(board, defender, 0);
    if (!moves || !moves.length || aborted || now() >= deadline) return null;

    // Require successive extensions to turn. Straight chases and short captures
    // can be forced too, but do not demonstrate a ladder.
    let position = board, previous = null, direction = null, extensions = 0, turned = false;
    for (const move of moves) {
      if (move.color === defender) {
        const chain = inspect(position, target.x, target.y);
        const attached = chain.stones.filter(([x, y]) => Math.abs(x - move.x) + Math.abs(y - move.y) === 1);
        if (attached.length === 1) {
          const [x, y] = attached[0], nextDirection = [move.x - x, move.y - y];
          if (previous && previous.x === x && previous.y === y && direction &&
              direction[0] * nextDirection[0] + direction[1] * nextDirection[1] === 0) turned = true;
          previous = move;
          direction = nextDirection;
          extensions++;
        } else {
          previous = direction = null;
        }
      }
      position = attempt(position, move.x, move.y, move.color);
      if (!position || now() >= deadline) return null;
      history.add(boardKey(position));
    }
    return extensions >= 2 && turned && moves[moves.length - 1].color === attacker ? {moves} : null;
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

  globalThis.LadderDrill = Object.freeze({generate, chase});
})();
