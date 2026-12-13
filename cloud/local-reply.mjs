import {clone,group,neighbors,play,key,coord,COLS} from './rules.mjs';

// A problem is a local fight: the computer's reply after leaving the answer tree must
// stay next to the stones, not take a big point elsewhere on an empty board.
export const LOCAL_MARGIN = 2;
export const SANDBOX_MARGIN = 2;

export function lessonRegion(state, margin = LOCAL_MARGIN) {
  const size = state.size, board = state.board, init = state.initial_board || board, points = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (board[y][x] || init[y]?.[x]) points.push([x, y]);
  if (!points.length) return null;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const minX = Math.max(0, Math.min(...xs) - margin), maxX = Math.min(size - 1, Math.max(...xs) + margin);
  const minY = Math.max(0, Math.min(...ys) - margin), maxY = Math.min(size - 1, Math.max(...ys) + margin);
  if (minX === 0 && minY === 0 && maxX === size - 1 && maxY === size - 1) return null;
  const region = [];
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) if (!board[y][x]) region.push({x, y});
  return region.length ? region : null;
}

export function inRegion(region, move) {
  if (!region) return true;
  if (!move || move.pass) return false;
  return region.some(p => p.x === move.x && p.y === move.y);
}

function validBoardMatrix(board, size) {
  if (!Array.isArray(board) || board.length !== size) return false;
  if (board.some(row => !Array.isArray(row) || row.length !== size || row.some(c => ![0, 1, 2].includes(c)))) return false;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (board[y][x] && !group(board, x, y).liberties.length) return false;
    }
  }
  return true;
}

export function validateSandboxPosition(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('摆棋局面格式无效。');
  const size = raw.size;
  if (![9, 19].includes(size)) throw new Error('摆棋仅支持 9 路或 19 路棋盘。');
  const toPlay = raw.to_play;
  if (![1, 2].includes(toPlay)) throw new Error('摆棋执棋方无效。');
  if (!validBoardMatrix(raw.board, size)) throw new Error('摆棋盘面无效或包含无气棋子。');
  const board = clone(raw.board);
  const initialOk = validBoardMatrix(raw.initial_board, size);
  const initialPlayer = [1, 2].includes(raw.initial_player) ? raw.initial_player : toPlay;
  let initialBoard = clone(board), moves = [], history = [];
  if (initialOk && Array.isArray(raw.moves) && raw.moves.length <= 400) {
    try {
      let cur = clone(raw.initial_board);
      const seen = [key(cur)], cleanMoves = [], snapshots = [];
      for (const m of raw.moves) {
        if (!m || typeof m !== 'object' || ![1, 2].includes(m.color)) throw new Error('bad move');
        snapshots.push({board: clone(cur)});
        if (m.pass) {
          cleanMoves.push({color: m.color, pass: true});
        } else {
          if (!Number.isInteger(m.x) || !Number.isInteger(m.y) || m.x < 0 || m.y < 0 || m.x >= size || m.y >= size) throw new Error('bad coord');
          cur = play(cur, m.x, m.y, m.color, seen).board;
          seen.push(key(cur));
          cleanMoves.push({color: m.color, x: m.x, y: m.y});
        }
      }
      if (key(cur) === key(board)) {
        initialBoard = clone(raw.initial_board);
        moves = cleanMoves;
        history = snapshots;
      }
    } catch {}
  }
  const lastMove = [...moves].reverse().find(m => !m.pass) || null;
  return {
    size,
    board,
    initial_board: initialBoard,
    moves,
    to_play: toPlay,
    initial_player: moves.length ? initialPlayer : toPlay,
    revision: 0,
    history,
    last_move: lastMove ? {x: lastMove.x, y: lastMove.y} : null,
  };
}

export function frameOutsideRegion(payload, region) {
  if (!region || !region.length) return payload;
  const size = payload.size, orig = payload.board, init = payload.initial_board || orig;
  const pts = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (orig[y][x] || init[y]?.[x]) pts.push([x, y]);
  for (const p of region) pts.push([p.x, p.y]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  if (size * size - (maxX - minX + 1) * (maxY - minY + 1) < 24) return payload;
  const cx = minX === 0 ? 0 : (maxX === size - 1 ? size - 1 : (minX + maxX) / 2);
  const cy = minY === 0 ? 0 : (maxY === size - 1 ? size - 1 : (minY + maxY) / 2);
  const d1 = [], d2 = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = init[y]?.[x] || orig[y][x];
    if (c === 1) d1.push(Math.abs(x - cx) + Math.abs(y - cy));
    else if (c === 2) d2.push(Math.abs(x - cx) + Math.abs(y - cy));
  }
  const avg = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const outer = avg(d1) > avg(d2) ? 1 : 2, inner = 3 - outer;
  const fInit = clone(init), fCurr = clone(orig), ring = [], far = [], placed = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) continue;
    const dist = Math.max(0, minX - x, x - maxX, minY - y, y - maxY);
    if (dist === 1) continue;
    (dist <= 3 ? ring : far).push([x, y]);
  }
  for (const [x, y] of ring) {
    if (!(x % 3 === 1 && y % 3 === 1) && !fCurr[y][x] && !fInit[y][x]) { fInit[y][x] = fCurr[y][x] = outer; placed.push([x, y]); }
  }
  const half = Math.floor(far.length / 2);
  for (let i = 0; i < far.length; i++) {
    const [x, y] = far[far.length - 1 - i], col = i < half ? inner : outer;
    if (!(x % 3 === 1 && y % 3 === 1) && !fCurr[y][x] && !fInit[y][x]) { fInit[y][x] = fCurr[y][x] = col; placed.push([x, y]); }
  }
  for (const [x, y] of placed) {
    if (fCurr[y][x] && (group(fCurr, x, y).liberties.length < 2 || group(fInit, x, y).liberties.length < 2)) fCurr[y][x] = fInit[y][x] = 0;
  }
  return {...payload, board: fCurr, initial_board: fInit};
}

export function sandboxCandidates(state, region, proposal, analysis) {
  const seen = [key(state.board), ...(state.history || []).map(snapshot => key(snapshot.board))];
  const candidates = [];
  const add = point => {
    if (!point || point.pass || !Number.isInteger(point.x) || !Number.isInteger(point.y) ||
        point.x < 0 || point.y < 0 || point.x >= state.size || point.y >= state.size ||
        !inRegion(region, point) || candidates.some(candidate => candidate.x === point.x && candidate.y === point.y)) return;
    try { play(state.board, point.x, point.y, state.to_play, seen); } catch { return; }
    candidates.push({x: point.x, y: point.y});
  };
  add(proposal);
  for (const move of analysis.moves.filter(move => move && typeof move === 'object').sort((first, second) => (first.order ?? 999) - (second.order ?? 999))) {
    const match = typeof move.move === 'string' && /^([A-HJ-Z])([1-9]\d*)$/i.exec(move.move);
    if (match) add({x: COLS.indexOf(match[1].toUpperCase()), y: state.size - Number(match[2])});
  }
  return candidates.slice(0, 4);
}

export function sandboxEnginePosition(state) {
  const payload = {};
  for (const name of ['size','board','initial_board','moves','to_play','initial_player','revision']) payload[name] = state[name];
  const last = state.moves.at(-1);
  if (last && (last.color === state.to_play || last.pass && state.moves.at(-2)?.pass)) {
    payload.initial_board = state.board;
    payload.initial_player = state.to_play;
    payload.moves = [];
  }
  return payload;
}

export function sandboxComparison(state, candidates, result) {
  if (result?.engine !== 'KataGo' || result.opponent_level !== undefined ||
      result.revision !== state.revision || result.perspective !== 'black') throw new Error('摆棋复核来源或版本无效。');
  const sign = state.to_play === 1 ? 1 : -1;
  const choices = candidates.map((point, index) => {
    const name = coord(point.x, point.y, state.size), evidence = result[index ? 'reference' : 'candidate'];
    const visits = evidence?.rootInfo?.visits;
    if (evidence?.move !== name || !Number.isSafeInteger(visits) || visits < 24 ||
        !Array.isArray(evidence.moves) || !evidence.moves.length ||
        evidence.moves.some(move => move.move !== name) ||
        !Array.isArray(evidence.ownership) || evidence.ownership.length !== state.size ** 2 ||
        evidence.ownership.some(value => !Number.isFinite(value) || Math.abs(value) > 1)) throw new Error('摆棋复核的计算量或归属证据不足。');
    let total = 0, weight = 0;
    for (let y = 0; y < state.size; y++) for (let x = 0; x < state.size; x++) {
      const color = state.board[y][x];
      if (!color) continue;
      const importance = color === state.to_play ? 1 : state.initial_board?.[y]?.[x] === color ? 3 : 2;
      total += evidence.ownership[y * state.size + x] * sign * importance;
      weight += importance;
    }
    const lead = evidence.rootInfo?.scoreLead;
    if (!Number.isFinite(lead)) throw new Error('摆棋复核缺少有效目数。');
    return {point, visits, ownership: weight ? total / weight : null, lead: lead * sign};
  });
  const [first, second] = choices;
  const advantage = first.ownership === null ? second.lead - first.lead : second.ownership - first.ownership;
  const selected = advantage > 0.02 ? second : first;
  return {move: selected.point, quality: selected.ownership ?? selected.lead, visits: choices.map(choice => choice.visits), ownership: choices.map(choice => choice.ownership)};
}

// Rule-only fallback when an engine ignores the region: capture, escape atari,
// atari, then press on the opponent's weakest adjacent group.
export function localFallbackMove(state, region) {
  const color = state.to_play, seen = [key(state.board), ...(state.history || []).map(h => key(h.board))];
  let best = null;
  for (const p of region || []) {
    let result;
    try { result = play(state.board, p.x, p.y, color, seen); } catch { continue; }
    const after = result.board, own = group(after, p.x, p.y);
    let score = result.captured * 100 + Math.min(own.liberties.length, 4) * 3;
    for (const [a, b] of neighbors(state.board, p.x, p.y)) {
      const c = state.board[b][a];
      if (c === color && group(state.board, a, b).liberties.length === 1) score += 60;
      if (c === 3 - color && after[b][a]) {
        const beforeLibs = group(state.board, a, b).liberties.length;
        const libs = group(after, a, b).liberties.length;
        score += libs === 1 ? 45 : libs === 2 ? 18 : libs < beforeLibs ? 8 : 4;
      }
      if (c) score += 2;
    }
    const last = state.last_move;
    if (last && Math.abs(last.x - p.x) + Math.abs(last.y - p.y) <= 2) score += 5;
    if (own.liberties.length === 1 && !result.captured) score -= 50;
    if (!best || score > best.score) best = {x: p.x, y: p.y, score};
  }
  return best ? {x: best.x, y: best.y} : {pass: true};
}
