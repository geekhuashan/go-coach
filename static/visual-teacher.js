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

  function gateComparison(source, moves) {
    const [attack,reply,seal] = source.steps;
    const initial = source.initial_board, played = moves[0];
    if (!initial || played.color !== seal.move.color || !same(played,seal.move)) return null;
    const size = initial.length, own = colorName(played.color), enemy = colorName(reply.move.color);
    const point = ([x,y]) => ({x,y});
    const target = point(source.gate_order.target), side = point(source.gate_order.side);
    const place = move => coord(move,size);
    const pivot = place(attack.move), early = place(played), answer = place(reply.move);
    const seen = new Set([boardKey(initial)]);
    const trial = play(initial,played,played.color,seen);
    if (!trial.board) return null;
    seen.add(boardKey(trial.board));
    const connect = {...attack.move,color:reply.move.color};
    const escape = play(trial.board,connect,connect.color,seen);
    if (!escape.board) return null;
    const joined = block(escape.board,connect), urgent = block(attack.board,side), trapped = block(seal.board,target);
    if (joined.liberties.length<3 || ![side,target].every(p=>joined.stones.some(s=>same(s,p))) ||
        urgent.liberties.length!==1 || trapped.liberties.length!==1) return null;

    const marks = group => [...rings(group),...breaths(group)];
    const liberties = joined.liberties.map(place).sort().join('、');
    const last = place(trapped.liberties[0]);
    const direct = [
      {board:trial.board,move:played,number:1,heading:own+' '+early,marks:[...rings(block(trial.board,target)),...rings(block(trial.board,side)),{...connect,label:'气'}],
        text:'先下 '+early+'，看看圈出的两块'+enemy+'。哪里能让它们连起来？'},
      {board:escape.board,move:connect,number:2,heading:enemy+' '+pivot+' · 连接',marks:marks(joined),
        text:'如果'+enemy+'抢到 '+pivot+'，'+joined.stones.length+' 颗子就连起来了。'+liberties+' 都是气，暂时闷不住。'}
    ];
    const reference = [
      {...attack,number:1,heading:own+' '+pivot+' · 打吃',marks:marks(urgent),
        text:'回到原局。先占住两块棋中间的 '+pivot+'，打吃圈出的 '+urgent.stones.length+' 颗子。它们只剩 '+answer+' 一口气。'},
      {...reply,number:2,heading:enemy+' '+answer+' · 应手',marks:marks(block(reply.board,side)),
        text:'如果'+enemy+'在 '+answer+' 救这边，另一块棋还剩哪些气？'},
      {...seal,number:3,heading:own+' '+early+' · 闷吃',marks:marks(trapped),
        text:'再下 '+early+'，圈里的 '+trapped.stones.length+' 颗子只剩 '+last+' 一口气。'}
    ];
    const [opening,closing] = [direct[1],reference[2]];
    const connected = moves[1] && same(moves[1], connect);
    const fork = (connected ? enemy+'抢到了 ' : '如果'+enemy+'抢到 ')+pivot+'，两块棋就连成 '+joined.stones.length+' 子，有 '+joined.liberties.length+' 口气。';
    const tip = (source.result || (connected ? '' : '先下 '+early+'，要看对手怎么应。'))+fork+'先下 '+pivot+' 打吃，能挡住这个连接点。';
    const results = [{label:'先下 '+early+' · '+joined.liberties.length+' 口气',frame:opening},
      {label:'先下 '+pivot+' · 只剩一气',frame:closing}];
    const summary = {results,pivot:attack.move,heading:'看谁占住了 '+pivot,note:'对比两种应手',
      text:'如果'+enemy+'都应在 '+answer+'，先下哪边都能走成右图。先下 '+early+' 时，对手还可以抢 '+pivot+'，走成左图。'};
    const sections = [{title:'先下 '+early,index:1},{title:'先下 '+pivot,index:3},{title:'对比结果',index:6}];
    return {title:'为什么先下 '+pivot+'？',size,initial_board:initial,auto:true,tip,sections,steps:[...direct,...reference,summary]};
  }

  // Compare a played first move only with lines verified from the same initial position.
  function orderLesson(source, moves) {
    const played = moves?.[0];
    if (!played || played.pass || source?.steps?.length !== 3) return null;
    if (source.gate_order) return gateComparison(source,moves);
    if (source.continuation?.length !== 2) return null;
    const line = source.order_examples?.find(item => item.split === false &&
      item.steps.length === 3 && item.steps[0].move.color === played.color && same(item.steps[0].move,played));
    if (!line || !globalThis.MoveTactics) return null;
    const initial = line.initial_board, size = initial.length;
    const place = move => coord(move,size);
    const own = colorName(played.color), enemy = colorName(3-played.color);
    function explain(frames) {
      let before = initial, previous;
      const seen = new Set();
      const steps = [];
      for (const frame of frames) {
        const {board,move} = frame;
        const tactic = MoveTactics.describe(before,board,move,seen,previous,false);
        if (!tactic) return [];
        steps.push({move,board,marks:tactic.marks,tactic:tactic.title,number:steps.length+1,
          heading:colorName(move.color)+' '+place(move)+' · '+tactic.title});
        seen.add(boardKey(before));
        previous = {board:before,move};
        before = board;
      }
      return steps;
    }
    const direct = explain(line.steps), sacrifice = explain([...source.steps,...source.continuation]);
    const [early,answer,capture] = direct, [throwIn,take,attack,reply,finish] = sacrifice;
    if (!capture || !finish || !throwIn.tactic.startsWith('扑') ||
        !same(throwIn.move,answer.move) || !same(throwIn.move,finish.move)) return null;
    const empty = line.steps[2].marks.filter(mark => mark.label === '空');
    const marks = source.continuation[1].marks;
    const eyes = marks.filter(mark => mark.label.startsWith('眼'));
    if (!empty.length || !eyes.length || !empty.some(mark => same(mark,throwIn.move))) return null;

    const start = place(played), pivot = place(throwIn.move), bait = place(take.move);
    const connects = answer.tactic === '连接';
    const counter = enemy+'能在 '+pivot+(connects?' 连起来':' 占住要点');
    const takeAt = place(capture.move);
    const split = eyes.length > 1 ? eyes.map(place).join('、')+' 各成一眼' :
      place(eyes[0])+' 单独成眼，另外三个空点连在一起';
    const otherReply = moves[1] && (moves[1].pass || !same(moves[1],answer.move));
    const risk = otherReply ? '这次对手没下 '+pivot+'。如果'+enemy+'改在这里'+(connects?'连接':'落子')+'，' :
      '先下 '+start+'，'+counter+'。';
    const tip = risk+own+'在 '+takeAt+' 提子后，空点连成一片，还没分出两只眼。先在 '+pivot+
      ' 扑，送一子引'+enemy+'到 '+bait+' 提，'+own+'最后就能占住 '+pivot+'，把眼位隔开。';
    early.text = early.tactic === '双打吃' && connects ?
      '两块'+enemy+'各剩一口气。仔细看，它们共用 '+pivot+'。对手下在哪里，能把两块棋连起来？' :
      '先看这种次序。下完这一手，'+pivot+' 还空着，'+enemy+'可以怎么应？';
    answer.text = '如果'+enemy+'在 '+pivot+(connects?' 把棋连起来':' 占住要点')+
      '，'+own+'可以在 '+takeAt+' 提子。提完以后，空点会分开吗？';
    capture.marks = empty;
    capture.text = '提掉了 '+empty.length+' 颗子。'+empty.map(place).join('、')+
      ' 连成一片，还没分出两只眼。回到原局，换个次序试试。';
    throwIn.text = '回到原局。先在 '+pivot+' 扑，故意送一颗子，引'+enemy+'到 '+bait+' 提它。';
    take.text = enemy+'提走了刚送的子。现在 '+bait+' 上是'+enemy+'，'+pivot+' 又空出来了。';
    if (take.tactic === '提劫') take.text += '马上提回去会重复刚才的棋形，得先走别处。';
    attack.marks = source.steps[2].marks;
    attack.text = '现在再下 '+place(attack.move)+'。圈里的'+enemy+'都只剩 '+pivot+' 这一口气了。';
    reply.marks = source.continuation[0].marks;
    reply.text = '假如'+enemy+'接着下在 '+place(reply.move)+'，圈里的棋仍只有一口气。在哪儿提，能把眼位隔开？';
    finish.marks = marks;
    finish.text = own+'回到 '+pivot+' 提子。'+split+'。';
    const first = '先下 '+start, second = '先扑 '+pivot;
    const results = [{label:first+' · 空点相通',frame:capture},{label:second+' · 眼位分开',frame:finish}];
    const summary = {results,heading:'看圈里的 '+pivot+' 有没有棋子',note:'右图以'+enemy+'续下 '+place(reply.move)+' 为例',
      text:'先下 '+start+'，提完后 '+pivot+' 是空的，空点连在一起。先扑再提，'+pivot+' 上留下了一颗'+own+'，把眼位隔开了。'};
    const sections = [{title:first,index:1},{title:second,index:direct.length+1},
      {title:'对比结果',index:direct.length+sacrifice.length+1}];
    return {title:'为什么要先在 '+pivot+' 扑？',size,initial_board:initial,auto:true,tip,sections,
      steps:[...direct,...sacrifice,summary]};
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
      const text = (keep || authored || step.insight) && step.text ? step.text : tactic.text;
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
      label:'参考走法',examples:[...(source.order_examples||[]),...(source.examples||[]).filter(example=>example.insight)],orderSource:source.order_examples?.length||source.gate_order?source:null,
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

  return {inspect,counting,practice,replay,candidateLine,guide,lesson,tacticReplay,orderLesson};
})();
