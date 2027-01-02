globalThis.PracticeRoom = (() => {
  const endpoint = '/api/account/drills';
  const dialog = document.getElementById('practice-dialog');
  const same = (left, right) => left.position === right.position && left.color === right.color;
  const label = (index, size) => cols[index % size] + (size - Math.floor(index / size));
  let owner, recent = [], saved = [], lastBoard, size = 9, generation = 0;
  let active = null, pending = null, timer, clockOffset = 0, score = [0,0], reviewing = false;
  let queued = [];

  function button(parent, text, action, primary = false) {
    const element = textEl('button', text, primary ? 'primary' : 'secondary');
    element.type = 'button';
    element.onclick = action;
    parent.append(element);
    return element;
  }

  function wipe() {
    clearTimeout(timer);
    active = null;
    reviewing = false;
    for (const id of ['drill-board','drill-options','drill-prompt','drill-feedback','drill-controls','drill-sync']) {
      $(id).replaceChildren();
    }
  }
  dialog.addEventListener('close', () => { if (!dialog.open) wipe(); });

  function clear() {
    generation++;
    pending = null;
    queued = [];
    owner = lastBoard = null;
    recent = [];
    saved = [];
    score = [0,0];
    clockOffset = 0;
    if (dialog.open) dialog.close();
    wipe();
    $('practice-room').hidden = $('move-advice').hidden = true;
    $('move-advice').querySelector('p').textContent = '';
    $('move-advice').querySelector('strong').textContent = '';
    $('open-retries-label').textContent = '错手重练';
  }

  function deck() {
    return [...recent.filter(item => !saved.some(card => same(item, card))), ...saved];
  }

  function count() {
    const total = deck().length;
    $('open-retries-label').textContent = '错手重练' + (total ? ` · ${total}` : '');
  }

  function observe(board, moves, history, player) {
    if (lastBoard === board) return;
    lastBoard = board;
    const box = $('move-advice');
    box.hidden = true;
    let index = moves.length - 1;
    while (index >= 0 && (moves[index].pass || player && moves[index].color !== player)) index--;
    const before = history[index]?.board;
    if (!before || history.length !== moves.length) return;
    const after = history[index + 1]?.board || board;
    const move = moves[index];
    const result = MoveCoach.explain({before,after,...move,history:history.slice(0,index).map(item => item.board)});
    if (result.retry) {
      box.hidden = false;
      box.querySelector('strong').textContent = `第 ${index+1} 手 · ${result.title}`;
      box.querySelector('p').textContent = '刚才有机会直接提子。打开「菜单」里的「专项练习」，选「错手重练」再找一找。';
      const card = {position:before.flat().join(''),color:move.color,
        played:move.y*size+move.x,answer:result.better.y*size+result.better.x};
      recent = [card,...recent.filter(item => !same(item, card))].slice(0,12);
    }
    count();
  }

  function render({state,sandbox,account}) {
    if (account?.profile_id !== owner || state?.profile?.id !== owner) clear();
    if (!account || state?.profile?.id !== account.profile_id) return;
    owner = account.profile_id;
    const localMatch = !sandbox && state.mode === 'free' && state.match?.local_first && state.match.mode === 'human_ai';
    const show = sandbox?.free || localMatch || (!sandbox && state.mode === 'lesson' && !state.demo_active);
    $('practice-room').hidden = !show;
    if (!sandbox?.free && !localMatch) {
      lastBoard = null;
      $('move-advice').hidden = true;
    }
    if (!show) return;
    size = sandbox?.board.length || state.size || 9;
    if (sandbox?.free) {
      observe(sandbox.board,sandbox.moves,sandbox.history,sandbox.autoColor ? 3-sandbox.autoColor : 0);
    } else if (localMatch) {
      observe(state.board,state.moves,state.history,state.match.human_color || (state.match.black?.type === 'ai' ? 2 : 1));
    }
  }

  function openPractice() {
    if (activeView !== 'board') showView('board');
    openDrawer('practice-dialog');
  }

  document.getElementById('open-ladders').onclick = () => {
    openPractice();
    score = [0,0];
    ladder(size);
  };
  document.getElementById('open-retries').onclick = () => {
    openPractice();
    retry();
    sync();
  };

  function draw(board, {marks = [],move,index,pick} = {}) {
    $('drill-board').removeAttribute('hidden');
    renderBoard({root:$('drill-board'),view:{size:board.length,board,marks},move,index,pick});
  }

  function play(board, {x,y,color}) {
    const next = board.map(row => row.slice());
    next[y][x] = color;
    for (const [left,top] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]) {
      if (next[top]?.[left] !== 3-color) continue;
      const group = sandboxGroup(next,left,top);
      if (!group.liberties) for (const [column,row] of group.stones) next[row][column] = 0;
    }
    return next;
  }

  function ladder(width) {
    wipe();
    const puzzle = LadderDrill.generate(width);
    const frames = [puzzle.board];
    for (const move of puzzle.moves) frames.push(play(frames.at(-1),move));
    const controls = $('drill-controls'), feedback = $('drill-feedback');
    $('drill-title').textContent = '征吃挑战';
    for (const lines of [9,19]) {
      const option = button($('drill-options'),`${lines} 路`,() => ladder(lines));
      option.setAttribute('aria-pressed',String(lines === width));
      option.disabled = lines === width;
    }
    $('drill-prompt').textContent = '黑先，能征吃圈出的白子吗？';
    feedback.textContent = '征吃就是连续打吃，一路追到提子。看看白棋逃跑的路上，能不能接上另一颗白子。';
    draw(puzzle.board,{marks:[{...puzzle.target,label:'△'}]});
    let index = 0;
    function step(delta, auto = false) {
      clearTimeout(timer);
      index = Math.max(0,Math.min(index+delta,puzzle.moves.length));
      const move = puzzle.moves[index-1];
      draw(frames[index],{move,index,marks:index ? [] : [{...puzzle.target,label:'△'}]});
      $('drill-prompt').textContent = index
        ? `第 ${index} / ${puzzle.moves.length} 手 · ${move.color===1?'黑':'白'} ${cols[move.x]}${width-move.y}`
        : '黑先 · 从圈出的白子开始看';
      controls.replaceChildren();
      button(controls,'上一步',() => step(-1)).disabled = !index;
      const done = index === puzzle.moves.length;
      button(controls,done?'重播':auto?'暂停':'自动演示',() => step(done?-index:auto?0:1,done||!auto),true);
      button(controls,'下一步',() => step(1)).disabled = done;
      button(controls,'换一题',() => ladder(width));
      if (auto && !done) timer = setTimeout(() => step(1,true),850);
    }
    function answer(value) {
      const correct = value === puzzle.caught;
      score[0] += Number(correct);
      score[1]++;
      feedback.textContent = (correct?'判断正确。':'再沿着变化看一遍。') + puzzle.explanation;
      $('drill-sync').textContent = `本轮答对 ${score[0]} / ${score[1]} · 仅在本机练习`;
      step(0);
    }
    button(controls,'能征吃',() => answer(true),true);
    button(controls,'不能征吃',() => answer(false));
    button(controls,'换一题',() => ladder(width));
  }

  function retry(card = deck()[0]) {
    wipe();
    reviewing = true;
    $('drill-title').textContent = '错手重练';
    if (!card) {
      $('drill-board').setAttribute('hidden','');
      $('drill-prompt').textContent = '从自己下过的棋里练习';
      $('drill-feedback').textContent = '在自由摆棋或本机练习局里，如果错过了可直接提子的机会，小棋老师会把落子前的局面放在这里。';
      button($('drill-controls'),'刷新收藏',() => sync());
      button($('drill-controls'),'先练征吃',() => ladder(size),true);
      return;
    }
    const width = Math.sqrt(card.position.length);
    const board = Array.from({length:width},(_,row) => Array.from(card.position.slice(row*width,(row+1)*width),Number));
    const point = index => ({x:index%width,y:Math.floor(index/width),color:card.color});
    const answer = point(card.answer), after = play(board,answer);
    const target = board.flatMap((row,y) => row.flatMap((stone,x) => stone && !after[y][x] ? [{x,y,label:'△'}] : []));
    const feedback = $('drill-feedback'), controls = $('drill-controls');
    active = {card,answered:false,assisted:false};
    $('drill-prompt').textContent = `轮到${card.color===1?'黑':'白'}棋，怎样一手提掉圈出的棋子？`;
    feedback.textContent = `已回到你下 ${label(card.played,width)} 之前。点一下圈中棋块的最后一口气。`;
    function pick(x,y) {
      if (!active || !same(active.card,card) || active.answered) return;
      if (pending) {
        feedback.textContent = '请等收藏同步完成后再落子。';
        return;
      }
      const correct = x === answer.x && y === answer.y;
      if (active.card.revision && !active.recorded) {
        active.recorded = true;
        sync({action:'review',revision:active.card.revision,correct:correct && !active.assisted});
      }
      if (!correct) {
        active.assisted = true;
        feedback.textContent = `${cols[x]}${width-y} 还不能提掉圈出的棋子。沿着这块棋的上下左右再找一找。`;
        return;
      }
      active.answered = true;
      draw(after,{move:answer,index:1});
      feedback.textContent = `下在 ${label(card.answer,width)}，填住最后一口气，提掉 ${target.length} 子。原棋局保持不变。`;
      controls.replaceChildren();
      button(controls,'再练一次',() => retry(active.card));
      button(controls,'返回棋盘',() => dialog.close(),true);
    }
    draw(board,{marks:target,pick});
    button(controls,'提示落点',() => {
      active.assisted = true;
      draw(board,{marks:[...target,{...answer,label:'试'}],pick});
      feedback.textContent = `试试 ${label(card.answer,width)}。`;
    });
    footer();
  }

  function footer(note = '') {
    const status = $('drill-sync');
    status.replaceChildren();
    if (active) {
      const cards = deck(), {card} = active;
      const index = cards.findIndex(item => same(item,card));
      const options = $('drill-options');
      options.replaceChildren();
      if (cards.length > 1) {
        button(options,'上一题',() => retry(cards[(index+cards.length-1)%cards.length]));
        options.append(textEl('span',`${index+1} / ${cards.length}`));
        button(options,'下一题',() => retry(cards[(index+1)%cards.length]));
      }
      if (card.revision) {
        const minutes = Math.ceil((card.due - Date.now() - clockOffset)/60000);
        const schedule = minutes <= 0 ? '现在可复习' : minutes < 60 ? `${minutes} 分钟后复习` : minutes < 1440 ? `约 ${Math.ceil(minutes/60)} 小时后复习` : `约 ${Math.ceil(minutes/1440)} 天后复习`;
        status.append(textEl('p',`已收藏 · ${schedule} · 首次作答计入复习`));
        button(status,'移出收藏',() => sync({action:'remove',revision:card.revision})).disabled = !!pending || queued.some(item => item.revision === card.revision);
      } else {
        status.append(textEl('p','本页临时保留。收藏后仅同步这一个局面、两个落点和复习进度。'));
        button(status,'收藏到账号',() => sync({action:'save',...card})).disabled = !!pending || queued.some(item => same(item,card));
      }
    }
    if (pending || note || queued.length) {
      status.append(textEl('p',pending?'正在同步收藏…':note || '复习变化留在本页，联网后自动同步。请先不要关闭。'));
    }
    if (!pending && queued.length) button(status,'重试同步',() => sync());
  }

  async function sync(change) {
    if (pending || !owner) return;
    const epoch = generation;
    if (change && !queued.some(item => item.revision && item.revision === change.revision ||
        item.action === 'save' && change.action === 'save' && same(item,change))) queued.push(change);
    if (!navigator.onLine) {
      footer(queued.length ? '' : '离线时只能练习已加载的题。');
      return;
    }
    pending = true;
    footer();
    let message = '';
    try {
      do {
        const operation = queued[0];
        const response = await request(endpoint,operation
          ? {method:'POST',body:JSON.stringify(operation),handleConflict:false} : {});
        if (generation !== epoch) return;
        if (operation) queued.shift();
        saved = response.cards;
        clockOffset = response.now-Date.now();
        recent = recent.filter(item => !saved.some(card => same(card,item)));
        count();
      } while (queued.length);
      if (!dialog.open || !reviewing) return;
      const match = active && saved.find(card => same(card,active.card));
      if (match && match.answer !== active.card.answer) retry(match);
      else if (match) active.card = match;
      else if (!active || active.card.revision) retry();
    } catch (error) {
      if (generation !== epoch) return;
      if (error.status >= 400 && error.status < 500 && error.status !== 429) queued.shift();
      message = error.status === 409 ? '另一台设备已更新，请刷新收藏。' :
        error.status === 422 ? error.message : queued.length ? '' : '收藏同步未完成，联网后请重试。';
    } finally {
      if (generation === epoch) {
        pending = null;
        if (dialog.open && reviewing) {
          footer(message);
          if (message) button($('drill-sync'),'刷新收藏',() => sync());
        }
      }
    }
  }

  function refresh() {
    if (!document.hidden && (queued.length || dialog.open && reviewing)) sync();
  }
  globalThis.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',refresh);
  return {render,clear};
})();
