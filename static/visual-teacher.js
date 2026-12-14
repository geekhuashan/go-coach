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

  return {inspect,counting,practice,replay,candidateLine,lesson};
})();
