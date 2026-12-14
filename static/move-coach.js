globalThis.MoveCoach = (() => {
  const columns = 'ABCDEFGHJKLMNOPQRST';
  const names = {1:'黑棋', 2:'白棋'};
  const pointKey = point => `${point.x},${point.y}`;
  const boardKey = board => board.map(row => row.join('')).join('/');
  const coord = (point, size) => `${columns[point.x]}${size - point.y}`;
  const validBoard = board => Array.isArray(board) && [9,19].includes(board.length) &&
    Array.from(board).every(row => Array.isArray(row) && row.length === board.length &&
      Array.from(row).every(stone => stone === 0 || stone === 1 || stone === 2));

  function neighbors(board, point) {
    return [
      {x:point.x - 1, y:point.y}, {x:point.x + 1, y:point.y},
      {x:point.x, y:point.y - 1}, {x:point.x, y:point.y + 1}
    ].filter(next => next.x >= 0 && next.y >= 0 &&
      next.x < board.length && next.y < board.length);
  }

  function block(board, point) {
    const color = board[point.y][point.x];
    const stones = [], liberties = new Map(), visited = new Set(), pending = [point];
    while (pending.length) {
      const next = pending.pop(), key = pointKey(next);
      if (visited.has(key)) continue;
      visited.add(key);
      stones.push(next);
      for (const adjacent of neighbors(board, next)) {
        const stone = board[adjacent.y][adjacent.x];
        if (stone === 0) liberties.set(pointKey(adjacent), adjacent);
        else if (stone === color && !visited.has(pointKey(adjacent))) pending.push(adjacent);
      }
    }
    return {stones, liberties:[...liberties.values()], color};
  }

  function blocks(board) {
    const result = [], visited = new Set();
    for (let y = 0; y < board.length; y++) {
      for (let x = 0; x < board.length; x++) {
        const point = {x,y};
        if (!board[y][x] || visited.has(pointKey(point))) continue;
        const found = block(board, point);
        found.stones.forEach(stone => visited.add(pointKey(stone)));
        result.push(found);
      }
    }
    return result;
  }

  function play(board, point, color, seen) {
    if (board[point.y][point.x]) return {reason:'occupied'};
    const next = board.map(row => row.slice()), captured = [];
    next[point.y][point.x] = color;
    for (const adjacent of neighbors(next, point)) {
      if (next[adjacent.y][adjacent.x] !== 3 - color) continue;
      const enemy = block(next, adjacent);
      if (enemy.liberties.length) continue;
      for (const stone of enemy.stones) {
        next[stone.y][stone.x] = 0;
        captured.push(stone);
      }
    }
    const own = block(next, point);
    if (!own.liberties.length) return {reason:'suicide'};
    if (seen.has(boardKey(next))) return {reason:'repetition'};
    return {board:next, captured, own};
  }

  function result(title, text, hint, marks = [], better = null) {
    const unique = new Map(marks.map(point => [pointKey(point), {x:point.x,y:point.y}]));
    return {title, text, hint, retry:better !== null, better, marks:[...unique.values()]};
  }

  function unavailable(text) {
    return result('先核对局面', text,
      '请提供同一手落子前后的完整棋盘；坐标从左上角的 x=0、y=0 开始。');
  }

  function captureOptions(board, color, groups, seen) {
    const points = new Map();
    for (const group of groups) {
      if (group.color !== 3 - color || group.liberties.length !== 1) continue;
      const point = group.liberties[0];
      if (points.has(pointKey(point))) continue;
      const trial = play(board, point, color, seen);
      if (!trial.board || !trial.captured.length) continue;
      points.set(pointKey(point), {point, ...trial});
    }
    return [...points.values()];
  }

  function explain(input) {
    const {before, after, x, y, color, history = []} = input || {};
    if (!validBoard(before) || !validBoard(after) || before.length !== after.length) {
      return unavailable('目前只解释 9 路或 19 路数字棋盘，0 是空点，1 是黑棋，2 是白棋。');
    }
    if ((color !== 1 && color !== 2) || !Number.isInteger(x) || !Number.isInteger(y) ||
        x < 0 || y < 0 || x >= before.length || y >= before.length) {
      return unavailable('这次没有可核对的棋子颜色或落子坐标，暂不作战术判断。');
    }
    if (!Array.isArray(history) || !Array.from(history).every(board =>
      validBoard(board) && board.length === before.length)) {
      return unavailable('历史局面须是同尺寸的数字棋盘数组；历史资料不完整时，无法核对打劫禁着。');
    }
    const previous = blocks(before);
    if (previous.some(group => group.liberties.length === 0)) {
      return unavailable('落子前有棋块已经没有气，可能是摆棋或未完成提子；先核对棋盘。');
    }
    const point = {x,y}, size = before.length, label = coord(point, size);
    const who = names[color], opponent = names[3 - color];
    const seen = new Set(history.map(boardKey));
    seen.add(boardKey(before));
    const played = play(before, point, color, seen);
    if (!played.board) {
      const reasons = {
        occupied:`${label} 在落子前已有棋子。`,
        suicide:`按当前规则，${who}下在 ${label} 后没有气，也未能靠提子取得气。`,
        repetition:`${who}下在 ${label} 会回到已提供的历史局面，涉及打劫或全局同形禁着。`
      };
      return result('这手暂不能解释', reasons[played.reason],
        '请核对落子和历史记录后再试，不据此评价棋手。', [point]);
    }
    if (boardKey(played.board) !== boardKey(after)) {
      return unavailable(`${who} ${label} 的规则试算与落子后棋盘不一致，可能混入了应手或漏掉提子。`);
    }

    const current = blocks(after), own = played.own;
    const oldOwn = previous.filter(group => group.color === color);
    const oldEnemy = previous.filter(group => group.color === 3 - color);
    const saved = oldOwn.filter(group => group.liberties.length === 1 &&
      group.stones.every(stone => after[stone.y][stone.x] === color) &&
      block(after, group.stones[0]).liberties.length >= 2);
    const attacked = current.filter(group => group.color === 3 - color &&
      group.liberties.length === 1 && oldEnemy.some(old =>
        old.liberties.length > 1 && old.stones.some(stone =>
          group.stones.some(next => pointKey(next) === pointKey(stone)))));
    const endangered = current.filter(group => group.color === color && group.liberties.length === 1);
    const facts = [`${who}落在 ${label}。`], marks = [point];
    let title = '看看这一手', hint = '先数相连棋块的气；棋子之间只有上下左右相连才算一块。';

    if (played.captured.length) {
      title = '提子';
      const locations = played.captured.slice(0, 4).map(stone => coord(stone, size)).join('、');
      facts.push(`提掉了${opponent} ${played.captured.length} 子（${locations}${played.captured.length > 4 ? '等处' : ''}）。`);
      marks.push(...played.captured);
      hint = '提子后重新数气；提掉棋子不等于已经判断出整盘优劣。';
    }
    if (saved.length) {
      if (!played.captured.length) title = '暂时解除打吃';
      facts.push(saved.map(group => {
        const next = block(after, group.stones[0]);
        return `${coord(group.stones[0], size)} 一块 ${group.stones.length} 子从 1 口气变为 ${next.liberties.length} 口气`;
      }).join('；') + '，暂时解除了打吃，不代表已经做活。');
      marks.push(...saved.flatMap(group => block(after, group.stones[0]).liberties));
      hint = '观察对手继续紧气后，这块棋还能不能连接或做眼。';
    }
    if (attacked.length) {
      if (!played.captured.length && !saved.length) title = attacked.length >= 2 ? '双打吃' : '打吃';
      facts.push(`这手让${attacked.length >= 2 ? `${attacked.length} 块互不相连的` : '一块'}${opponent}各剩 1 口气：` +
        attacked.map(group => `${coord(group.stones[0], size)} 一块的最后一口气在 ${coord(group.liberties[0], size)}`).join('；') + '。');
      facts.push('能否提掉，还要看对手连接、逃跑、反提和打劫的应对。');
      marks.push(...attacked.flatMap(group => group.liberties));
      hint = '试着找出每块棋的最后一口气，再想对手能怎样应对。';
    }
    if (own.liberties.length === 1) {
      const adjacentOwn = oldOwn.filter(group => group.liberties.some(liberty =>
        liberty.x === x && liberty.y === y));
      const tightened = adjacentOwn.some(group => group.liberties.length > 1);
      if (!played.captured.length && !saved.length && !attacked.length) {
        title = tightened ? '自紧气' : '落子后只剩一口气';
      }
      facts.push(`${label} 所在的${who} ${own.stones.length} 子现在只剩 1 口气，在 ${coord(own.liberties[0], size)}。`);
      if (tightened) facts.push('这手占用了原有己方棋块的一口气，连接后仍只有 1 口气。');
      const replySeen = new Set([...seen, boardKey(after)]);
      const reply = play(after, own.liberties[0], 3 - color, replySeen);
      if (reply.board && reply.captured.some(stone => stone.x === x && stone.y === y)) {
        facts.push(`${opponent}下一手可合法下在 ${coord(own.liberties[0], size)}，提掉这块棋。`);
      } else {
        facts.push('但对手直接占这口气的提子不合法，需要继续核对打劫等规则。');
      }
      facts.push('也可能涉及弃子、倒扑或劫争，仅凭这一步不判定走错。');
      marks.push(...own.liberties);
      hint = '先试算对手提子后自己能否反提；不要只凭气少就断定好坏。';
    } else if (endangered.length) {
      if (!played.captured.length && !saved.length && !attacked.length) title = '还有棋块被打吃';
      facts.push(endangered.map(group =>
        `${coord(group.stones[0], size)} 的${who} ${group.stones.length} 子仍剩 1 口气，在 ${coord(group.liberties[0], size)}`
      ).join('；') + '。这里只描述气数，不判断是否应当弃子。');
      marks.push(...endangered.flatMap(group => group.liberties));
      hint = '先观察最后一口气，再比较逃跑、反提或暂时不救的后续。';
    }

    if (!played.captured.length && !saved.length && !attacked.length && !endangered.length &&
        oldOwn.every(group => group.liberties.length >= 2)) {
      const options = captureOptions(before, color, previous, seen).filter(option =>
        option.own.liberties.length >= 2 &&
        blocks(option.board).filter(group => group.color === color)
          .every(group => group.liberties.length >= 2));
      const missed = options.filter(option => option.captured.every(stone =>
        after[stone.y][stone.x] === 3 - color));
      missed.sort((left, right) => right.captured.length - left.captured.length ||
        left.point.y - right.point.y || left.point.x - right.point.x);
      if (missed.length) {
        const better = missed[0], alternative = coord(better.point, size);
        title = '另有可核对的提子点';
        facts.push(`${who}原可下在 ${alternative}，合法提掉${opponent} ${better.captured.length} 子，` +
          `提子后的落子棋块有 ${better.own.liberties.length} 口气；这手后这些对方棋子仍在盘上。`);
        facts.push('这只是即时提子的局部比较，不表示原走法错误，也未比较全盘价值。');
        return result(title, facts.join(''),
          `若练习目标是提子，可回到落子前试试 ${alternative}，再数一次气。`,
          [...marks, better.point, ...better.captured], {...better.point});
      }
    }
    if (facts.length === 1) {
      facts.push(`相连的${who}棋块有 ${own.stones.length} 子、${own.liberties.length} 口气。`);
      facts.push('目前没有足够的局部战术证据判断优劣，可以继续观察连接和双方应手。');
      marks.push(...own.liberties);
    }
    return result(title, facts.join(''), hint, marks);
  }

  globalThis.GoBoardRules = Object.freeze({block, blocks, neighbors, play, boardKey, coord, validBoard});
  return {explain};
})();
