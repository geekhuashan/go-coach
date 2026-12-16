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

  function change(before, step, tactic) {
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
    const highlights = tactic ? tactic.marks : [...rings(focus),...breaths(focus)];
    for (const mark of removed.length?[]:highlights) {
      if (!marks.some(existing => same(existing,mark))) marks.push(mark);
    }
    return [
      {board:before,phase:'落子前',heading:target?count(target):'先看落点',marks:[
        {x:move.x,y:move.y,label:'↓'},...(target?[...rings(target),...breaths(target)]:[])],
        text:`${colorName(move.color)}要下在箭头处 ${coord(move,board.length)}。${target?'猜一猜，圈里的棋会怎样？':'看看它周围有几个空点。'}`},
      {...step,phase:'落子后',heading:tactic ? tactic.title+' · '+summary : summary,tactic:tactic?.title,marks:[...removed,...marks],
        text:removed.length?`最后一口气被堵住了，× 是刚提走的棋子。${step.text||''}`:step.text||'点一块棋，再数一遍它的气。'}
    ];
  }

  function illustrate(line) {
    let before = line.initial_board, previous;
    const seen = new Set();
    const steps = line.steps.flatMap((step,index) => {
      const tactic = globalThis.MoveTactics?.describe(before,step.board,step.move,seen,previous);
      const frames = change(before,{...step,number:step.number||index+1},tactic);
      seen.add(boardKey(before));
      previous = {board:before,move:step.move};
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
      const tactic = globalThis.MoveTactics?.describe(board,result.board,move,seen);
      const frame = change(board,{board:result.board,move},tactic)[1];
      frame.text = (tactic?.text || count(result.own)+'。')+'点另一个空点，从原局重试。';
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

  function clue(board, move, tactic) {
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
    if (tactic?.startsWith('扑')) return {marks:enemies.flatMap(rings),
      text:'找找对方围出的虎口。试着送进去一颗子，看它提完会空出哪里。'};
    if (tactic==='门吃' || tactic==='征吃') {
      const target = enemies.find(group=>group.liberties.length===2);
      if (target) return {marks:rings(target),text:tactic==='门吃'?
        '圈里的棋有两条路。堵哪一边，它往外跑也只有一口气？':
        '从哪边打吃，能让它拐着弯往外跑？先找它的两口气。'};
    }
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

  function tacticReplay(notes, index, history, allowExample) {
    const note = notes[index], {before,move,title} = note, size = before.length;
    const prompt = clue(before,move,title);
    const first = {board:before,phase:'落子前',heading:colorName(move.color)+'准备下在 '+coord(move,size),
      text:prompt.marks.length?'先看圈里的棋。下在箭头处，数一数，气会怎么变？':'下在箭头处，这颗子有几口气？',
      marks:[{...move,label:'↓'},...prompt.marks]};
    const frame = (step,phase) => ({
      move:step.move,board:step.board,marks:step.marks,tactic:step.title,
      heading:step.title,text:phase==='后续举例'?'假如这样走，'+step.text:step.text,phase
    });
    const steps = [first,frame(note,'落子后')];
    const replay = {title:'这一手 · '+title,initial_board:before,steps,size,visual:'why',tactics:true};
    const reply = notes[index+1];
    if (reply) steps.push(frame(reply,'实际应手'));
    if (!allowExample || !note.line.length) return replay;

    const seen = new Set(history.slice(0,note.number).map(item=>boardKey(item.board)));
    let board = note.board, previous = {board:before,move};
    const example = [];
    for (const next of note.line) {
      seen.add(boardKey(board));
      const trial = play(board,next,next.color,seen);
      if (!trial.board) return replay;
      const tactic = MoveTactics.describe(board,trial.board,next,seen,previous,false);
      if (!tactic) return replay;
      example.push(frame({...tactic,board:trial.board,move:next},'后续举例'));
      previous = {board,move:next};
      board = trial.board;
    }
    if (!reply) steps.push(...example);
    else if (same(reply.move,example[0].move) && reply.move.color === example[0].move.color) {
      steps.push(...example.slice(1));
    } else {
      replay.label = '实战走法';
      replay.examples = [{title:'换个应法',initial_board:note.board,steps:example}];
    }
    return replay;
  }

  // Keep the authored line separate from hypothetical continuations and real play.
  function guide(source, state, follow) {
    const steps = [], player = state.initial_player || state.lesson.to_play || 1;
    const line = source.steps, moves = state.moves || [];
    const canFollow = !state.lesson.interaction && line.some(step => step.move?.color === player && !step.move.pass);
    const divergence = line.findIndex(({move}, i) => moves[i] && move && !move.pass && !same(move, moves[i]));
    let before = source.initial_board, start = 1, previous;
    const seen = new Set();
    function explained(step, number) {
      const tactic = globalThis.MoveTactics?.describe(before,step.board,step.move,seen,previous);
      seen.add(boardKey(before));
      previous = {board:before,move:step.move};
      before = step.board;
      if (!tactic) return {...step,number};
      const keep = step.legend?.length || step.rule_text || step.example || /^(圈里的|先留着)|分开的眼/.test(step.text);
      const marks = keep ? step.marks : tactic.marks;
      const authored = state.lesson?.study_path?.role==='foundation' || state.lesson?.id?.startsWith('foundation-');
      const text = (keep || authored) && step.text ? step.text : tactic.text;
      return {...step,number,marks,text,tactic:tactic.title};
    }
    line.forEach((step, index) => {
      const move = step.move, number = index + 1, startBoard = before;
      const result = explained(step,number);
      if (canFollow && move?.color === player && !move.pass) {
        const hint = clue(startBoard,move,result.tactic);
        if (index === divergence) {
          const point = coord(moves[index], source.size);
          hint.text = `你在第 ${number} 手下了 ${point}。看看参考走法。` + hint.text;
          hint.marks.unshift({...moves[index],label:'你'});
        }
        if (divergence < 0 && !state.lesson_attempted && index === moves.length) start = steps.length + 1;
        steps.push({...hint,board:startBoard,expected:move,number,heading:`轮到你下${colorName(player)}`});
      }
      steps.push(result);
    });
    for (const step of source.continuation || []) {
      steps.push(explained({...step,example:true},steps.at(-1).number+1));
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

  return {inspect,counting,practice,replay,candidateLine,guide,lesson,tacticReplay};
})();
