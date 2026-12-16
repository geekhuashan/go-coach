globalThis.VisualTeacher = (() => {
  const {block, blocks, neighbors, play, boardKey, coord, validBoard} = globalThis.GoBoardRules;
  const colorName = color => color === 1 ? '黑棋' : '白棋';
  const same = (first, second) => first.x === second.x && first.y === second.y;
  const rings = group => group.stones.map(point => ({...point,label:'△'}));
  const breaths = group => group.liberties.map((point,index) => ({...point,label:'气',order:index+1}));
  const count = group => `${colorName(group.color)} · ${group.stones.length} 子 · ${group.liberties.length} 口气`;

  function inspect(board, point) {
    if (!board[point.y]?.[point.x]) return null;
    const group = block(board,point);
    return {board,marks:[...rings(group),...breaths(group)],heading:count(group),
      text:group.liberties.length===1?'只剩最后一口气了。试着找到它。':'沿着圈里的棋子数绿点，斜角不算，共用的空点只数一次。'};
  }

  function counting(board, point) {
    const group = block(board,point), found = [];
    function frame(text) {
      const complete = found.length===group.liberties.length;
      return {board,marks:[...rings(group),...breaths({liberties:found})],complete,
        heading:complete?count(group):found.length?`已找到 ${found.length} 口气`:`给圈里的${colorName(group.color)}数气`,
        text:complete?'找齐了！点另一颗棋子，再试一次。':text};
    }
    function tap(next) {
      if (found.some(stone=>same(stone,next))) return frame('这个绿点已经数过了，找找别的空点。');
      if (!group.liberties.some(stone=>same(stone,next))) return frame('这里没挨着圈里的棋。看它的上、下、左、右，斜角不算。');
      found.push(next);
      return frame('找对了！还有空点紧挨着这块棋吗？');
    }
    return {start:frame('气就是这块棋上下左右紧挨着的空点。点一下，每口气都会亮起来。'),tap,show:()=>{
      found.splice(0,found.length,...group.liberties);
      return inspect(board,point);
    }};
  }

  function change(before, step) {
    const {move,board} = step;
    if (!move || move.pass || ![1,2].includes(move.color) || before[move.y]?.[move.x]!==0 ||
        board[move.y]?.[move.x]!==move.color) return [step];
    const nearby = neighbors(before,move).filter(point => before[point.y][point.x]);
    const targets = nearby.map(point => block(before,point)).sort((first,second) =>
      Number(first.color===move.color)-Number(second.color===move.color) || first.liberties.length-second.liberties.length);
    const target = targets[0];
    const removed = [];
    before.forEach((row,y) => row.forEach((color,x) => {
      if (color===3-move.color && !board[y][x]) removed.push({x,y,label:'×'});
    }));
    const after = target && board[target.stones[0].y][target.stones[0].x] ? block(board,target.stones[0]) : null;
    const focus = after || block(board,move);
    const summary = removed.length ? `提走 ${removed.length} 子` : target ?
      `${colorName(target.color)} ${target.liberties.length} → ${focus.liberties.length} 口气` : count(focus);
    const marks = (step.marks||[]).filter(mark=>!removed.length||mark.label!=='气');
    for (const mark of removed.length?[]:[...rings(focus),...breaths(focus)]) {
      if (!marks.some(existing => same(existing,mark))) marks.push(mark);
    }
    return [
      {board:before,phase:'落子前',heading:target?count(target):'先看落点',marks:[
        {x:move.x,y:move.y,label:'↓'},...(target?[...rings(target),...breaths(target)]:[])],
        text:`${colorName(move.color)}要下在箭头处 ${coord(move,board.length)}。${target?'猜一猜，圈里的棋会怎样？':'看看它周围有几个空点。'}`},
      {...step,phase:'落子后',heading:summary,marks:[...removed,...marks],
        text:removed.length?`最后一口气被堵住了，× 是刚提走的棋子。${step.text||''}`:step.text||'点一块棋，再数一遍它的气。'}
    ];
  }

  function illustrate(line) {
    let before = line.initial_board;
    const steps = line.steps.flatMap((step,index) => {
      const frames = change(before,{...step,number:step.number||index+1});
      before = step.board;
      return frames;
    });
    return {...line,steps};
  }

  function replay(source) {
    return {...illustrate(source),examples:(source.examples||[]).map(illustrate),visual:'why',auto:true};
  }

  function practice(board, color, previous=[]) {
    const seen = new Set([...previous.filter(validBoard),board].map(boardKey));
    const start = {board,marks:[],heading:`轮到${colorName(color)}`,text:'点空位试下一手，点棋子数气。不会改变原局。'};
    function tryAt(point) {
      if (board[point.y]?.[point.x]!==0) return null;
      const result = play(board,point,color,seen);
      if (result.reason) return {...start,marks:[{...point,label:'×'}],heading:'这里不能下',
        text:result.reason==='suicide'?'这手没有气，也提不走对方。换个空点试试。':'会重复之前的棋形，先换个位置。'};
      const move = {...point,color};
      const frame = change(board,{board:result.board,move})[1];
      frame.text = `这手落在 ${coord(point,board.length)}，${colorName(color)}这块有 ${result.own.liberties.length} 口气。${result.captured.length?'× 标出被提走的位置。':''}点另一个空点，从原局重试。`;
      return frame;
    }
    return {start,tryAt};
  }

  function candidateLine(snapshot, candidate) {
    let {board,toPlay} = snapshot;
    const steps = [],seen = new Set([boardKey(board)]);
    const sequence = candidate.pv?.length ? candidate.pv : [candidate.move];
    for (const label of sequence.slice(0,30)) {
      const match = /^([A-HJ-T])([1-9]|1[0-9])$/i.exec(label);
      if (!match) break;
      const point = {x:'ABCDEFGHJKLMNOPQRST'.indexOf(match[1].toUpperCase()),y:board.length-Number(match[2])};
      if (board[point.y]?.[point.x]!==0) break;
      const result = play(board,point,toPlay,seen);
      if (!result.board) break;
      board = result.board;
      seen.add(boardKey(board));
      steps.push({board,move:{...point,color:toPlay},text:`${colorName(toPlay)}下在 ${label}。${count(result.own)}。`});
      toPlay = 3-toPlay;
    }
    return {size:snapshot.board.length,initial_board:snapshot.board,steps,title:'小棋老师 · 本机 KataGo 变化'};
  }

  function clue(board, move) {
    const friends = [], enemies = [];
    for (const point of neighbors(board, move)) {
      const color = board[point.y][point.x];
      if (!color) continue;
      const groups = color === move.color ? friends : enemies;
      if (!groups.some(group => group.stones.some(stone => same(stone, point)))) {
        groups.push(block(board, point));
      }
    }
    const urgent = groups => groups.find(group => group.liberties.length === 1);
    const capture = urgent(enemies), rescue = urgent(friends);
    if (!capture && enemies.filter(group=>group.liberties.length===2).length >= 2) {
      const targets = enemies.filter(group=>group.liberties.length===2);
      return {marks:targets.flatMap(rings), text:'圈里的对手各有两口气。点哪儿能让它们同时只剩一口气？'};
    }
    if (capture) return {marks:rings(capture), text:'圈里的对手只剩一口气。点哪里能把它提走？'};
    if (rescue) return {marks:rings(rescue), text:'圈里的棋只剩一口气。点出这口气，试着救它。'};
    if (friends.length > 1) return {marks:friends.flatMap(rings), text:'圈里的棋还没连上。点哪个空位能把它们连起来？'};
    if (enemies.length > 1) return {marks:enemies.flatMap(rings), text:'找一个空位，让它同时紧住圈里几块棋的气。'};
    if (enemies.length) return {marks:rings(enemies[0]), text:'找找圈里这块棋的气。试着占住其中一口。'};
    if (friends.length) return {marks:rings(friends[0]), text:'看看圈里的棋，试着在它旁边补一手。'};
    return {marks:[], text:'想想题目的目标，在棋盘上试下一手。'};
  }

  // Keep the authored line separate from hypothetical continuations and real play.
  function guide(source, state, follow) {
    const steps = [], player = state.initial_player || state.lesson.to_play || 1;
    const line = source.steps, moves = state.moves || [];
    const canFollow = !state.lesson.interaction && line.some(step => step.move?.color === player && !step.move.pass);
    const divergence = line.findIndex(({move}, i) => moves[i] && move && !move.pass && !same(move, moves[i]));
    let before = source.initial_board, start = 1;
    line.forEach((step, index) => {
      const move = step.move, number = index + 1;
      if (canFollow && move?.color === player && !move.pass) {
        const hint = clue(before, move);
        if (index === divergence) {
          const point = coord(moves[index], source.size);
          hint.text = `你在第 ${number} 手下了 ${point}。看看参考走法。` + hint.text;
          hint.marks.unshift({...moves[index],label:'你'});
        }
        if (divergence < 0 && !state.lesson_attempted && index === moves.length) start = steps.length + 1;
        steps.push({...hint,board:before,expected:move,number,heading:`轮到你下${colorName(player)}`});
      }
      const reply = line[index+1]?.board;
      if (move && !move.pass && reply && reply[move.y][move.x] === 0) {
        const own = block(step.board,move);
        const threatened = neighbors(step.board,move).filter(point=>step.board[point.y][point.x]===3-move.color)
          .map(point=>block(step.board,point)).filter(group=>group.liberties.length===1);
        const target = threatened.length?'这手让旁边的对手只剩一口气。':'';
        const text = own.liberties.length===1?
          `${target}刚下的${colorName(move.color)}只剩一口气。看看对手提掉它后，哪里会空出来？`:step.text;
        steps.push({...step,number,text,marks:[...threatened.flatMap(rings),...breaths(own)]});
      } else {
        steps.push({...step,number});
      }
      before = step.board;
    });
    for (const step of source.continuation || []) {
      steps.push({...step,example:true,number:steps.at(-1).number+1});
    }
    return {title:follow && canFollow?'跟着老师下':'答案演示',size:source.size,initial_board:source.initial_board,
      label:'参考走法',examples:source.order_examples||[],
      steps,guide:true,canFollow,follow:follow && canFollow,auto:!follow && canFollow,
      start:follow?start:1,total:line.length};
  }

  function lesson(state, mode) {
    const source = state.lesson_coach?.replay;
    if (mode==='why' && source?.steps?.length) return replay(source);
    const move = source?.steps?.[0]?.move;
    const fromMove = mode==='try' && move && !move.pass;
    const board = fromMove ? source.initial_board : state.board;
    const marked = [...(state.marks||[]),...(state.lesson?.marks||[]),...(state.lesson_coach?.marks||[])]
      .find(point=>['▲','△'].includes(point.label)&&board[point.y]?.[point.x]);
    const group = marked ? block(board,marked) : blocks(board).sort((first,second)=>first.liberties.length-second.liberties.length)[0];
    const start = {board,marks:[],heading:'点一颗棋子',text:mode==='ask'?'点棋子选中想问的那一块，或者直接输入问题。':'先找一块棋。上下左右连在一起的棋子，共用一组气。'};
    const counter = mode==='simple' && group ? counting(board,group.stones[0]) : null;
    const frame = counter?.start||start;
    if (!group) Object.assign(frame,{heading:'棋盘还是空的',text:'点空位试试第一手，再看看它有几口气。'});
    const history = (state.history||[]).map(item=>item.board).filter(validBoard);
    const origin = history.findIndex(previous=>boardKey(previous)===boardKey(board));
    const trial = practice(board,fromMove?move.color:state.to_play,fromMove?history.slice(0,Math.max(0,origin)):history);
    const titles = {why:'先看棋形',simple:'一起数气',try:'换个走法试试',ask:'自由提问'};
    return {size:board.length,initial_board:board,steps:[mode==='try'?trial.start:frame],trial,counter,
      visual:mode,title:`小棋老师 · ${titles[mode]}`,source:mode==='try'?source:null};
  }

  return {inspect,counting,practice,replay,candidateLine,guide,lesson};
})();
