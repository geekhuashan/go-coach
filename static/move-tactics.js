// Read only the stones on this board. A line is a legal example, never a grading decision.
globalThis.MoveTactics = (() => {
  const {block, neighbors, play, coord, boardKey, validBoard} = globalThis.GoBoardRules;
  const name = color => color === 1 ? '黑棋' : '白棋';
  const same = (a, b) => a.x === b.x && a.y === b.y;
  const contains = (points, point) => points.some(other => same(point, other));

  function adjacent(board, points, color) {
    const groups = [], visited = new Set();
    for (const stone of points) {
      for (const next of neighbors(board, stone)) {
        if (board[next.y][next.x] !== color || visited.has(next.y * board.length + next.x)) continue;
        const group = block(board, next);
        for (const member of group.stones) visited.add(member.y * board.length + member.x);
        groups.push(group);
      }
    }
    return groups;
  }

  function highlight(groups, removed = []) {
    const marks = removed.map(({x,y}) => ({x,y,label:'×'}));
    for (const group of groups) {
      for (const {x,y} of group.stones) marks.push({x,y,label:'△'});
      for (const point of group.liberties) {
        if (!contains(marks, point)) marks.push({...point,label:'气'});
      }
    }
    return marks;
  }

  // Include captures of nearby attackers. Extending at the last liberty is not the only defense.
  function defenses(board, target, seen) {
    const attacks = adjacent(board, target.stones, 3 - target.color);
    const points = [target.liberties[0]];
    for (const group of attacks) {
      const point = group.liberties[0];
      if (group.liberties.length === 1 && !contains(points, point)) points.push(point);
    }
    const replies = [];
    for (const point of points) {
      const reply = play(board, point, target.color, seen);
      if (!reply.board) continue;
      const group = block(reply.board, target.stones[0]);
      replies.push({...reply, move:{...point,color:target.color}, group});
    }
    return replies.sort((a,b) => b.group.liberties.length - a.group.liberties.length);
  }

  function atari(board, target, seen, readAhead) {
    const enemy = name(target.color), exit = target.liberties[0], place = coord(exit, board.length);
    const direct = play(board, exit, 3 - target.color, seen);
    const replies = defenses(board, target, seen);
    const run = replies.find(reply => same(reply.move, exit));
    const marks = highlight([target]);
    if (direct.board && !replies.length && play(board, exit, target.color, seen).reason === 'suicide') {
      const stuck = adjacent(board,[exit],target.color).filter(group=>group.liberties.length===1);
      const text = enemy+'只剩 '+place+' 一口气。往那里挤，自己也没有气，逃不出去。';
      return {title:'闷吃',text,marks:highlight(stuck)};
    }
    if (direct.board && run && !run.captured.length && replies.length === 1 && run.group.liberties.length === 1) {
      const finish = {...run.group.liberties[0], color:3 - target.color};
      const taken = play(run.board, finish, finish.color, new Set([...seen, boardKey(run.board)]));
      if (taken.board && contains(taken.captured, target.stones[0]) && taken.own.liberties.length > 1) {
        const connects = run.group.stones.length > target.stones.length + 1;
        const title = connects ? '接不归' : '门吃';
        const text = enemy+'往 '+place+(connects?' 接上别的棋':' 逃一步')+'，还是只有一口气。再堵住就能提走。';
        return {title,text,marks,line:[run.move,finish]};
      }
    }
    if (readAhead && direct.board && run?.group.liberties.length === 2) {
      const chase = globalThis.LadderDrill?.chase?.(board, target.stones[0], seen);
      if (chase) return {title:'征吃',text:enemy+'只剩 '+place+' 这一口气。它往外跑，就能拐着弯一路打吃。',marks,line:chase.moves};
    }
    const best = replies[0];
    const hint = best?.group.liberties.length > 1 ? '它能怎样多出几口气？' : '留意对方能不能反提。';
    return {title:'打吃',text:enemy+'从两口气变成一口气，只剩 '+place+'。'+hint,marks,line:best?[best.move]:[]};
  }

  function capturedMove(before, move, played, seen, previous) {
    const {captured, own, board} = played, enemy = name(3-move.color);
    const marks = highlight([], captured);
    const last = previous?.move;
    if (captured.length > 1 && last && last.color !== move.color && !last.pass &&
        previous.board?.[move.y]?.[move.x] === move.color && contains(captured, last)) {
      const take = play(previous.board,last,last.color,new Set());
      if (take.captured?.length === 1 && same(take.captured[0],move) && boardKey(take.board) === boardKey(before)) {
        return {title:'倒扑',text:'回到刚被提走的位置，填住最后一口气，反过来提掉了 '+captured.length+' 颗子。',marks};
      }
    }
    if (captured.length === 1 && own.liberties.length === 1 && same(captured[0],own.liberties[0])) {
      const reply = {...captured[0],color:3-move.color};
      const back = play(board,reply,reply.color,seen);
      if (back.reason === 'repetition' && own.stones.length === 1) {
        return {title:'提劫',text:'提走一颗子。马上提回来就会重复刚才的棋盘，要先去别处下一手。',marks};
      }
      if (back.board && own.stones.length > 1 && contains(back.captured,move)) {
        return {title:'提子 · 小心倒扑',text:'提了一颗，自己却只剩 '+coord(reply,board.length)+' 一口气。'+enemy+'能在原处反提 '+back.captured.length+' 颗。',
          marks:highlight([own]),line:[reply]};
      }
    }
    return {title:'提子',text:'堵住最后一口气，提走了 '+captured.length+' 颗'+enemy+'。叉号标出空出来的位置。',marks};
  }

  function throwIn(move, played, enemies, seen) {
    const {own,board} = played;
    if (own.stones.length !== 1 || own.liberties.length !== 1) return;
    const take = {...own.liberties[0],color:3-move.color};
    const reply = play(board,take,take.color,seen);
    if (reply.captured?.length !== 1 || !same(reply.captured[0],move)) return;
    const back = play(reply.board,move,move.color,new Set([...seen,boardKey(reply.board)]));
    const enemy = name(take.color), where = coord(take,board.length);
    if (back.captured?.length > 1 && contains(back.captured,take)) {
      return {title:'扑 · 可倒扑',text:'先送一颗子。如果'+enemy+'在 '+where+' 提掉它，'+name(move.color)+'就能在原处反提 '+back.captured.length+' 颗。',
        marks:highlight([own]),line:[take,move]};
    }
    // A stone in a tiger's mouth can be an ordinary self-atari. Show a throw-in only
    // when the capture also leaves a nearby group short of liberties.
    const tight = enemies.some(group => group.liberties.length <= 2 &&
      block(reply.board,group.stones[0]).liberties.length <= 2);
    if (!tight || neighbors(board,move).length < 3) return;
    return {title:'扑',text:'把一颗子送进虎口，'+enemy+'可以在 '+where+' 提走它。提完再数，旁边的气还多吗？',
      marks:highlight([own]),line:[take]};
  }

  function afterFork(before, after, move, previous, own) {
    const last = previous?.move;
    if (!last || last.pass || last.color === move.color || before[last.y]?.[last.x] !== last.color) return;
    const targets = adjacent(before,[last],move.color).filter(group => group.liberties.length === 1);
    if (targets.length !== 2 || !targets.some(group => contains(own.stones,group.stones[0]))) return;
    const other = targets.find(group => !contains(own.stones,group.stones[0]));
    if (!other) return;
    const remaining = block(after,other.stones[0]);
    if (remaining.liberties.length !== 1) return;
    const marks = highlight([own,remaining]);
    for (const mark of marks) {
      if (mark.label === '△') mark.danger = contains(remaining.stones,mark);
    }
    return {marks,text:'这块'+name(move.color)+'跑出来有 '+own.liberties.length+' 口气。数数绿点，红圈里的另一块还剩几口气？'};
  }

  function describe(before, after, move, history = new Set(), previous = null, readAhead = true) {
    if (!move || move.pass || !Number.isInteger(move.x) || !Number.isInteger(move.y) ||
        ![1,2].includes(move.color) || !validBoard(before) ||
        !validBoard(after) || before.length !== after.length || before[move.y]?.[move.x] !== 0) return null;
    const {color} = move, seen = new Set(history);
    seen.add(boardKey(before));
    const played = play(before,move,color,seen);
    if (!played.board || boardKey(played.board) !== boardKey(after)) return null;
    seen.add(boardKey(after));
    const {own,captured} = played, count = own.liberties.length, size = after.length;
    const enemy = name(3-color), mine = name(color);
    const friends = adjacent(before,[move],color), enemies = adjacent(after,[move],3-color);
    const attacked = enemies.filter(group => group.liberties.length === 1);
    const ownMarks = highlight([own]);
    const details = {line:[],marks:ownMarks};
    if (captured.length) return {...details,...capturedMove(before,move,played,seen,previous)};
    const sacrifice = throwIn(move,played,enemies,seen);
    if (sacrifice) return sacrifice;
    if (attacked.length >= 2) {
      const shared = attacked.every(group => same(group.liberties[0],attacked[0].liberties[0]));
      const exit = attacked[0].liberties[0];
      const replies = defenses(after,attacked[0],seen);
      const reply = replies.find(r => same(r.move,exit)) || replies[0];
      const targets = shared ? adjacent(after,[exit],3-color).filter(group=>group.liberties.length===1) : attacked;
      const detail = shared ? '它们共用 '+coord(exit,size)+' 这口气。' : '绿点标出最后的气。';
      const text = targets.length === attacked.length ? attacked.length+' 块'+enemy+'都只剩一口气。'+detail :
        '又打吃了 '+attacked.length+' 块'+enemy+'。现在 '+targets.length+' 块棋共用 '+coord(exit,size)+' 这一口气。';
      const line = reply ? [reply.move] : [];
      if (shared && reply?.group.liberties.length === 1) {
        const finish = {...reply.group.liberties[0],color};
        const taken = play(reply.board,finish,color,new Set([...seen,boardKey(reply.board)]));
        if (taken.board && contains(taken.captured,attacked[0].stones[0])) line.push(finish);
      }
      return {title:attacked.length === 2?'双打吃':'同时打吃',text,marks:highlight(targets),line};
    }
    if (attacked.length) {
      const attack = atari(after,attacked[0],seen,readAhead);
      if (count === 1) attack.text += mine+'自己也只剩一口气。';
      return {...details,...attack};
    }
    if (count === 1) {
      const reply = {...own.liberties[0],color:3-color};
      if (play(after,reply,reply.color,seen).board) details.line = [reply];
    }
    if (friends.length > 1) {
      const liberties = count === 1 ? '但整块只剩 '+coord(own.liberties[0],size)+' 这一口气。' : '现在共用 '+count+' 口气。';
      return {...details,title:'连接',text:'把 '+friends.length+' 块'+mine+'连成了一块，'+liberties};
    }
    if (count === 1) {
      return {...details,title:'只剩一口气',text:'这块'+mine+'只剩 '+coord(own.liberties[0],size)+' 一口气。看看对方能不能提走它。'};
    }
    if (friends[0]?.liberties.length === 1) {
      return {...details,title:'逃出打吃',text:mine+'沿着最后一口气跑出来，现在有 '+count+' 口气。',
        ...afterFork(before,after,move,previous,own)};
    }
    if (enemies.length > 1 && play(before,move,3-color,seen).board) {
      return {...details,title:'占住断点',text:'这里本来能把 '+enemies.length+' 块'+enemy+'连起来。现在这个点被'+mine+'占住了。',marks:highlight(enemies)};
    }
    if (enemies.length) {
      const left = enemies[0].liberties.length;
      return {...details,title:'紧气',text:'占了圈里'+enemy+'的一口气，从 '+(left+1)+' 口减到 '+left+' 口。',marks:highlight(enemies)};
    }
    const added = count - (friends[0]?.liberties.length || 0);
    const text = friends.length ? '挨着自己的棋下，现在这一块有 '+count+' 口气。' : '看看这颗子上下左右的空点，一共有 '+count+' 口气。';
    return {...details,title:friends.length ? (added>0?'长气':'补棋') : '落子',text};
  }

  function recent({history = [],moves = [],board}) {
    if (!moves.length || history.length !== moves.length || !validBoard(board)) return [];
    const start = Math.max(0,moves.length - 2), notes = [], seen = new Set();
    for (let i = 0; i < moves.length; i++) {
      const before = history[i]?.board;
      if (!Array.isArray(before) || before.length !== board.length || !before.every(Array.isArray)) return [];
      seen.add(boardKey(before));
      if (i < start) continue;
      const after = history[i+1]?.board || board, move = moves[i];
      const previous = i ? {board:history[i-1].board,move:moves[i-1]} : null;
      const note = move?.pass && boardKey(before) === boardKey(after)
        ? {title:'停一手',text:name(move.color)+'这次没有落子，轮到对方。',marks:[],line:[]}
        : describe(before,after,move,seen,previous);
      if (!note) return [];
      notes.push({...note,move,number:i+1,before,board:after});
    }
    return notes;
  }

  return Object.freeze({describe,recent});
})();
