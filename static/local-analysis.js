globalThis.LocalAnalysis = (() => {
  const columns = 'ABCDEFGHJKLMNOPQRST';
  let context = null, positionKey = '', source = null, operation = null;
  let result = null, message = '', controls = null, blocked = '';
  const host = () => document.getElementById('local-analysis');
  const colorName = color => color === 1 ? '黑棋' : '白棋';
  const validBoard = board => Array.isArray(board) && [9,19].includes(board.length) &&
    board.every(row => Array.isArray(row) && row.length === board.length &&
      row.every(stone => [0,1,2].includes(stone)));

  function position(input) {
    const {state, sandbox, allowed} = input || {};
    if (allowed !== true || !state || state.match?.mode === 'two_player' ||
        (!sandbox && (state.mode !== 'free' || state.match?.mode !== 'human_ai')) ||
        document.getElementById('private-app')?.hidden) return null;
    if (sandbox && ((sandbox.profileId != null && sandbox.profileId !== state.profile?.id) ||
        (sandbox.mode != null && sandbox.mode !== state.mode))) return null;
    const board = sandbox?.board || state.board;
    const baseBoard = sandbox?.baseBoard || state.initial_board || board;
    const basePlayer = sandbox?.basePlayer ?? state.initial_player ?? state.to_play;
    const toPlay = sandbox?.toPlay ?? state.to_play;
    const moves = sandbox?.moves || state.moves || [];
    if (!validBoard(board) || !validBoard(baseBoard) || baseBoard.length !== board.length ||
        ![1,2].includes(basePlayer) || ![1,2].includes(toPlay) || !Array.isArray(moves) ||
        moves.some(move => !move || ![1,2].includes(move.color) ||
          (!move.pass && (!Number.isInteger(move.x) || !Number.isInteger(move.y) ||
            move.x < 0 || move.y < 0 || move.x >= board.length || move.y >= board.length)))) return null;
    return {board, baseBoard, basePlayer, toPlay, moves};
  }

  function keyOf(input, board) {
    return JSON.stringify([input.state.profile?.id, input.state.mode, input.state.match?.id,
      input.state.lesson?.id, !!input.sandbox, board]);
  }

  function blockedReason(input) {
    if (input.busy || input.sandbox?.busy || (!input.sandbox && input.state.computer_turn))
      return '请等当前落子或电脑应手完成，再开始分析。';
    if (input.sandbox?.autoColor && input.sandbox.autoColor === input.sandbox.toPlay) return '请等电脑应手后再分析。';
    if (typeof globalThis.LocalKataGo?.analyze !== 'function') return '本机分析引擎尚未就绪。';
    if (globalThis.LocalKataGo.supported && !globalThis.LocalKataGo.supported())
      return '这台设备暂不支持本机分析。';
    return '';
  }

  function abort() {
    const previous = operation;
    operation = null;
    previous?.controller.abort();
  }

  function clear() {
    abort();
    context = null;
    positionKey = '';
    source = null;
    result = null;
    message = '';
    blocked = '';
    controls = null;
    const panel = host();
    if (panel) {
      panel.hidden = true;
      panel.removeAttribute('aria-busy');
      panel.replaceChildren();
    }
  }

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text != null) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function moveLabel(move, size) {
    if (typeof move !== 'string') return null;
    if (move.toLowerCase() === 'pass') return '停一手';
    const match = /^([A-HJ-T])([1-9]|1[0-9])$/i.exec(move);
    if (!match || columns.indexOf(match[1].toUpperCase()) >= size || Number(match[2]) > size) return null;
    return move.toUpperCase();
  }

  function candidates(data, size) {
    const seen = new Set();
    return (Array.isArray(data?.moves) ? data.moves : []).filter(candidate => {
      const label = moveLabel(candidate?.move, size);
      if (!label || seen.has(label)) return false;
      seen.add(label);
      return true;
    }).slice(0,3);
  }

  function stats(candidate) {
    const winrate = Number.isFinite(candidate.winrate) && candidate.winrate >= 0 && candidate.winrate <= 1
      ? `胜率 ${(candidate.winrate * 100).toFixed(1)}%` : '胜率暂无';
    const score = candidate.scoreLead;
    const lead = !Number.isFinite(score) ? '预计目差暂无' : Math.abs(score) < 0.05 ? '预计均势'
      : `预计${score > 0 ? '领先' : '落后'} ${Math.abs(score).toFixed(1)} 目`;
    return `${lead} · ${winrate}`;
  }

  function showResults() {
    const list = controls.results;
    list.replaceChildren();
    if (!result) return;
    const board = position(context);
    if (!board) return;
    const options = candidates(result, board.board.length);
    if (!options.length) return;
    list.append(node('p', `按当前执子方（${colorName(board.toPlay)}）估计；仅供参考，不是终局数子。`, 'quiet'));
    const rows = node('ol', null, 'local-analysis-candidates');
    options.forEach((candidate, index) => {
      const item = node('li');
      item.append(node('strong', `候选 ${index + 1} · ${moveLabel(candidate.move, board.board.length)}`),
        node('p', stats(candidate)));
      const details = node('details'), summary = node('summary', '看推荐变化');
      const variation = node('ol', null, 'local-analysis-pv');
      const pv = Array.isArray(candidate.pv) && candidate.pv.length ? candidate.pv : [candidate.move];
      let length = 0;
      for (const move of pv.slice(0,30)) {
        const label = moveLabel(move, board.board.length);
        if (!label) break;
        const color = length % 2 ? 3 - board.toPlay : board.toPlay;
        variation.append(node('li', `${colorName(color)} ${label}`, color === 1 ? 'black' : 'white'));
        length++;
      }
      details.append(summary, node('p', '按编号交替落子，坐标跳过 I。演示不会改变棋局。', 'quiet'), variation);
      const line = globalThis.VisualTeacher?.candidateLine(board,candidate);
      if (line?.steps.length) {
        const replay = node('button','在棋盘上演示','secondary');
        replay.type = 'button';
        replay.onclick = () => {
          if (result && !blocked && keyOf(context,board) === positionKey)
            openTeacherReplay({replay:VisualTeacher.replay(line)});
        };
        item.append(replay);
      }
      if (pv.length > 30) details.append(node('p', '仅展示前 30 手。', 'quiet'));
      item.append(details);
      rows.append(item);
    });
    list.append(rows);
  }

  function update() {
    if (!controls) return;
    host().setAttribute('aria-busy', String(!!operation));
    controls.start.disabled = !!operation || !!blocked;
    controls.start.textContent = result ? '重新分析当前局面' : '本机深度分析';
    controls.cancel.hidden = !operation;
    controls.dismiss.hidden = !result && !operation;
    controls.status.textContent = message || blocked || '首次按需加载约 12 MB。仅在本机分析，不保存结果。';
  }

  function mount() {
    const panel = host();
    if (!panel) return;
    panel.hidden = false;
    const heading = node('h3', '本机深度分析'), actions = node('div', null, 'local-analysis-actions');
    const start = node('button', '本机深度分析', 'secondary');
    const cancel = node('button', '取消分析', 'secondary');
    const dismiss = node('button', '清除结果', 'text-link');
    for (const button of [start,cancel,dismiss]) button.type = 'button';
    start.onclick = startAnalysis;
    cancel.onclick = () => { abort(); result = null; message = '已取消分析。'; showResults(); update(); };
    dismiss.onclick = () => { abort(); result = null; message = ''; showResults(); update(); };
    const status = node('p', '', 'quiet');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const results = node('div');
    controls = {start,cancel,dismiss,status,results};
    actions.append(start,cancel,dismiss);
    panel.replaceChildren(heading,actions,status,results);
    update();
  }

  function current(op) {
    const board = position(context);
    return operation === op && !op.controller.signal.aborted && board &&
      keyOf(context, board) === op.key && !blockedReason(context) && !document.hidden;
  }

  async function startAnalysis() {
    const board = position(context);
    if (!board || operation || blockedReason(context) || document.hidden) return;
    const snapshot = JSON.parse(JSON.stringify(board));
    const op = {controller:new AbortController(), key:keyOf(context, board)};
    operation = op;
    result = null;
    message = '正在本机分析，可随时取消…';
    showResults();
    update();
    try {
      const data = await globalThis.LocalKataGo.analyze(snapshot, op.controller.signal, progress => {
        if (!current(op)) return;
        message = typeof progress === 'string' ? progress.slice(0,240)
          : Number.isFinite(progress?.visits) ? `已搜索 ${Math.floor(progress.visits)} 次…` : '正在本机分析…';
        update();
      });
      if (!current(op)) return;
      result = data;
      const visits = Number.isFinite(data?.visits) && data.visits >= 0 ? ` · ${Math.floor(data.visits)} 次搜索` : '';
      message = candidates(data, snapshot.board.length).length
        ? `本机分析完成${visits} · ${colorName(snapshot.toPlay)}视角`
        : '本次没有可用的候选点，可重新分析。';
      showResults();
    } catch (error) {
      if (!current(op)) return;
      message = error?.name === 'AbortError' ? '已取消分析。' : '本机分析未完成，请重试。';
    } finally {
      if (operation === op) {
        operation = null;
        update();
      }
    }
  }

  function render(input) {
    const board = position(input);
    if (!board || document.hidden) return clear();
    const nextKey = keyOf(input, board), nextSource = input.sandbox || null;
    const nextBlocked = blockedReason(input);
    if (nextKey !== positionKey || source !== nextSource || nextBlocked !== blocked) {
      clear();
      positionKey = nextKey;
      source = nextSource;
      blocked = nextBlocked;
    }
    context = input;
    if (!controls) mount();
    else update();
  }

  globalThis.addEventListener('pagehide', clear);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
  if (globalThis.MutationObserver) {
    const observer = new MutationObserver(() => {
      if (document.getElementById('private-app')?.hidden || (controls && !host()?.isConnected)) clear();
    });
    const privateApp = document.getElementById('private-app');
    if (privateApp) observer.observe(privateApp, {attributes:true, attributeFilter:['hidden'], childList:true});
  }
  return {render, clear};
})();
