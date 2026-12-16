import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import worker, {sandboxMove} from '../worker.mjs';
import {makeSession} from '../auth.mjs';
import {validateSandboxPosition,lessonRegion,SANDBOX_MARGIN,sandboxCandidates,sandboxEnginePosition,sandboxComparison} from '../local-reply.mjs';
import {coord,play} from '../rules.mjs';

const empty = size => Array.from({length: size}, () => Array(size).fill(0));
const tick = () => new Promise(resolve => setImmediate(resolve));
const analysisFor = (state, moves = ['C19', 'B19']) => ({
  engine: 'KataGo', revision: state.revision, rootInfo: {visits: 65},
  moves: moves.map((move, order) => ({move, order, visits: 32})),
});
const reviewFor = state => ({
  engine: 'KataGo', revision: state.revision, perspective: 'black',
  ...Object.fromEntries(['candidate', 'reference'].map(label => {
    const point = state.review[label], move = coord(point.x, point.y, state.size);
    return [label, {move, rootInfo: {visits: 128, scoreLead: -5}, moves: [{move, visits: 127}], ownership: Array(state.size ** 2).fill(0)}];
  })),
});
function engineReply(path, state) {
  if (path === '/move') return {x: 2, y: 0};
  if (path === '/analyze') return analysisFor(state);
  if (path === '/review') return reviewFor(state);
  throw new Error(`unexpected engine path ${path}`);
}

test('validateSandboxPosition verifies liberties, replays valid moves, and degrades safely after colour switch', () => {
  const init = empty(19);
  init[0][2] = 1; init[1][2] = 1; init[0][3] = 2; init[1][3] = 2;
  const after = init.map(r => [...r]);
  after[0][0] = 1;
  const checked = validateSandboxPosition({
    size: 19,
    board: after,
    initial_board: init,
    initial_player: 1,
    to_play: 2,
    moves: [{color: 1, x: 0, y: 0}],
  });
  assert.equal(checked.moves.length, 1);
  assert.equal(checked.initial_board[0][0], 0);
  const region = lessonRegion(checked, SANDBOX_MARGIN);
  assert.ok(region.some(p => p.x === 5 && p.y === 0));
  assert.equal(region.some(p => p.x === 6 && p.y === 0), false);

  // Dead stone on board is rejected.
  const illegal = empty(9);
  illegal[0][0] = 1; illegal[0][1] = 2; illegal[1][0] = 2;
  assert.throws(() => validateSandboxPosition({size: 9, board: illegal, to_play: 2}));
});

test('/api/sandbox-move requires auth, performs zero D1 queries, and deepens local KataGo candidates', async () => {
  const secret = 's'.repeat(40);
  let dbTouched = false;
  const sent = [];
  const env = {
    SESSION_SECRET: secret,
    DB: {prepare() { dbTouched = true; throw new Error('D1 must not be queried'); }},
    ENGINE: {
      idFromName: () => 'id',
      get: () => ({
        async fetch(req) {
          const path = new URL(req.url).pathname, body = await req.json();
          sent.push({path, headers: Object.fromEntries(req.headers.entries()), body});
          return Response.json(engineReply(path, body.state));
        },
      }),
    },
  };
  const board = empty(19);
  board[1][0] = 1; board[1][1] = 1; board[2][0] = 2; board[2][1] = 2;
  const unauth = await worker.fetch(new Request('https://go.example/api/sandbox-move', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: 'https://go.example'},
    body: JSON.stringify({size: 19, board, to_play: 2}),
  }), env);
  assert.equal(unauth.status, 401);
  assert.equal(sent.length, 0);

  const token = await makeSession(env);
  const authed = await worker.fetch(new Request('https://go.example/api/sandbox-move', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://go.example',
      Cookie: `go_session=${encodeURIComponent(token)}`,
    },
    body: JSON.stringify({size: 19, board, initial_board: board, initial_player: 1, to_play: 2, moves: []}),
  }), env);
  assert.equal(authed.status, 200);
  assert.equal(dbTouched, false);
  assert.deepEqual(sent.map(request => request.path), ['/move', '/analyze', '/review']);
  assert.equal(sent[0].headers['x-engine-warm-only'], undefined);
  assert.ok(Array.isArray(sent[0].body.state.region) && sent[0].body.state.region.length > 0);
  assert.ok(sent.every(request => request.body.state.opponent_level === undefined && request.body.state.opponent_seed === undefined));
  assert.deepEqual(sent[0].body.state.board, board);
  assert.notDeepEqual(sent[1].body.state.board, board);
  assert.deepEqual(sent[1].body.state.board, sent[2].body.state.board);
  const body = await authed.json();
  assert.deepEqual(body, {
    x: 2, y: 0, pass: false, engine: 'KataGo', engine_backend: 'cloudflare', local_fallback: false,
    search: {profile: 'sandbox-advanced', candidates: ['C19', 'B19'], candidate_visits: 65, comparison_moves: [['C19', 'B19']], comparison_visits: [[128, 128]], local_ownership: [[0, 0]]},
  });
});

test('sandbox comparison chooses local survival and capture over distant score, for either colour', () => {
  for (const color of [1, 2]) {
    const board = empty(19); board[1][1] = 3 - color;
    const state = validateSandboxPosition({size: 19, board, to_play: color});
    const candidates = [{x: 1, y: 0}, {x: 0, y: 1}];
    const result = reviewFor({...state, review: {candidate: candidates[0], reference: candidates[1]}});
    result.candidate.rootInfo.scoreLead = color === 1 ? 100 : -100;
    result.reference.ownership[20] = color === 1 ? 0.9 : -0.9;
    assert.deepEqual(sandboxComparison(state, candidates, result).move, candidates[1]);
    for (const corrupt of [
      value => {value.engine = 'HumanSL';},
      value => {value.opponent_level = 6;},
      value => {value.revision++;},
      value => {value.reference.move = 'T1';},
      value => {value.reference.moves[0].move = 'T1';},
      value => {value.reference.rootInfo.visits = 23;},
      value => {value.reference.ownership[0] = NaN;},
      value => {value.reference.ownership.pop();},
    ]) {
      const invalid = structuredClone(result); corrupt(invalid);
      assert.throws(() => sandboxComparison(state, candidates, invalid));
    }
  }
});

test('sandbox candidates reject occupied, remote, illegal and repeated positions', () => {
  const board = empty(19); board[0][0] = 1; board[0][1] = 2;
  const state = validateSandboxPosition({size: 19, board, to_play: 2});
  const repeated = play(board, 0, 1, 2).board;
  state.history = [{board: repeated}];
  const candidates = sandboxCandidates(state, lessonRegion(state), {x: 15, y: 15},
    analysisFor(state, ['A19', 'A18', 'T1', 'pass', 'I19', 'B18', 'B18', 'C19']));
  assert.deepEqual(candidates, [{x: 1, y: 1}, {x: 2, y: 0}]);
});

test('sandbox engine gets the actual next colour after manual switching while rule history remains available', () => {
  for (const size of [9, 19]) for (const toPlay of [1, 2]) {
    const initial = empty(size), board = empty(size); board[0][0] = toPlay;
    const state = validateSandboxPosition({size, initial_board: initial, initial_player: toPlay,
      board, moves: [{color: toPlay, x: 0, y: 0}], to_play: toPlay});
    assert.equal(state.moves.length, 1);
    assert.equal(state.history.length, 1);
    const payload = sandboxEnginePosition(state);
    assert.deepEqual(payload.moves, []);
    assert.deepEqual(payload.initial_board, board);
    assert.equal(payload.initial_player, toPlay);
    assert.equal(state.history.length, 1);
    const normal = sandboxEnginePosition({...state, to_play: 3 - toPlay});
    assert.equal(normal.moves.length, 1);
    assert.deepEqual(normal.initial_board, initial);
    const passed = sandboxEnginePosition({...state, moves: [{color: toPlay, pass: true}, {color: 3 - toPlay, pass: true}]});
    assert.deepEqual(passed.moves, []);
  }
});

test('sandbox keeps a sole legal searched candidate without comparing the same point twice', async () => {
  for (const size of [9, 19]) {
    const board = empty(size); board[1][0] = 1;
    const state = validateSandboxPosition({size, board, to_play: 2}), paths = [];
    const env = {ENGINE: {idFromName: () => 'id', get: () => ({async fetch(request) {
      const path = new URL(request.url).pathname, {state} = await request.json(); paths.push(path);
      assert.notEqual(path, '/review');
      return Response.json(path === '/move' ? {x: 2, y: 0} : analysisFor(state, [coord(2, 0, size)]));
    }})}};
    const result = await sandboxMove(env, state);
    assert.deepEqual([result.x, result.y], [2, 0]);
    assert.deepEqual(result.search.comparison_visits, []);
    assert.deepEqual(paths, ['/move', '/analyze']);
  }
});

test('sandbox evaluates up to four distinct candidates and never compares a point with itself', async () => {
  for (const names of [['C19', 'B19', 'D19'], ['C19', 'B19', 'D19', 'A19']]) {
    const board = empty(19); board[1][1] = 1;
    const state = validateSandboxPosition({size: 19, board, to_play: 2}), pairs = [];
    const env = {ENGINE: {idFromName: () => 'id', get: () => ({async fetch(request) {
      const path = new URL(request.url).pathname, {state} = await request.json();
      if (path === '/analyze') return Response.json(analysisFor(state, names));
      if (path === '/move') return Response.json({x: 2, y: 0});
      const result = reviewFor(state);
      assert.notDeepEqual(state.review.candidate, state.review.reference);
      pairs.push(state.review);
      for (const label of ['candidate', 'reference']) if (state.review[label].x === 3) result[label].ownership[20] = -0.9;
      return Response.json(result);
    }})}};
    const result = await sandboxMove(env, state);
    assert.deepEqual([result.x, result.y], [3, 0]);
    assert.equal(pairs.length, 2);
    assert.equal(result.search.candidates.length, names.length);
    assert.equal(result.search.comparison_visits.length, 2);
  }
});

test('sandbox preserves a genuine KataGo pass on 9 and 19 lines without inventing a rule move', async () => {
  for (const size of [9, 19]) {
    const board = empty(size); board[1][0] = 1;
    const state = validateSandboxPosition({size, board, to_play: 2}), paths = [];
    const env = {ENGINE: {idFromName: () => 'id', get: () => ({async fetch(request) {
      const path = new URL(request.url).pathname, {state} = await request.json(); paths.push(path);
      assert.notEqual(path, '/review');
      return Response.json(path === '/move' ? {pass: true} : analysisFor(state, ['pass', coord(2, 0, size)]));
    }})}};
    const result = await sandboxMove(env, state);
    assert.equal(result.pass, true);
    assert.equal(result.local_fallback, false);
    assert.equal(result.x, undefined);
    assert.deepEqual(result.search.candidates, ['pass']);
    assert.deepEqual(paths, ['/move', '/analyze']);
  }
});

test('a preferred analysis pass does not stop a legal local move proposal', async () => {
  for (const size of [9, 19]) for (const anotherCandidate of [false, true]) {
    const board = empty(size); board[1][0] = 1;
    const state = validateSandboxPosition({size, board, to_play: 2}), paths = [];
    const env = {ENGINE: {idFromName: () => 'id', get: () => ({async fetch(request) {
      const path = new URL(request.url).pathname, {state} = await request.json(); paths.push(path);
      if (path === '/move') return Response.json({x: 2, y: 0});
      if (path === '/analyze') return Response.json(analysisFor(state, anotherCandidate ? ['pass', coord(1, 0, size)] : ['pass']));
      return Response.json(reviewFor(state));
    }})}};
    const result = await sandboxMove(env, state);
    assert.equal(result.pass, false);
    assert.deepEqual([result.x, result.y], [2, 0]);
    assert.deepEqual(paths, anotherCandidate ? ['/move', '/analyze', '/review'] : ['/move', '/analyze']);
    assert.deepEqual(result.search.candidates, anotherCandidate ? [coord(2, 0, size), coord(1, 0, size)] : [coord(2, 0, size)]);
  }
});

test('sandbox uses a computed local candidate when the move proposal is outside the region', async () => {
  const board = empty(19); board[1][0] = 1;
  const state = validateSandboxPosition({size: 19, board, to_play: 2});
  const paths = [];
  const env = {ENGINE: {idFromName: () => 'id', get: () => ({async fetch(request) {
    const path = new URL(request.url).pathname, {state} = await request.json(); paths.push(path);
    return Response.json(path === '/move' ? {x: 15, y: 15} : engineReply(path, state));
  }})}};
  const result = await sandboxMove(env, state);
  assert.equal(result.local_fallback, false);
  assert.deepEqual([result.x, result.y], [2, 0]);
  assert.deepEqual(paths, ['/move', '/analyze', '/review']);
});

test('sandbox fails explicitly on weak or missing evidence without using the rules fallback', async () => {
  const board = empty(19); board[1][0] = 1;
  const state = validateSandboxPosition({size: 19, board, to_play: 2});
  for (const invalid of ['low-visits', 'human', 'no-local-move', 'review', 'rules']) {
    const env = {ENGINE: {idFromName: () => 'id', get: () => ({async fetch(request) {
      const path = new URL(request.url).pathname, {state} = await request.json();
      const result = engineReply(path, state);
      if (path === '/move' && invalid === 'rules') result.local_fallback = true;
      if (path === '/move' && invalid === 'no-local-move') Object.assign(result, {x: 15, y: 15});
      if (path === '/analyze' && invalid === 'low-visits') result.rootInfo.visits = 1;
      if (path === '/analyze' && invalid === 'human') result.opponent_level = 6;
      if (path === '/analyze' && invalid === 'no-local-move') result.moves = [{move: 'T1', order: 0}];
      if (path === '/review' && invalid === 'review') result.reference.rootInfo.visits = 2;
      return Response.json(result);
    }})}};
    await assert.rejects(sandboxMove(env, state), error => error.status === 503 && /加强局部计算/.test(error.message), invalid);
  }
});

test('sandbox retries a failed comparison on the VPS with the same search protocol', async () => {
  const board = empty(19); board[1][0] = 1;
  const state = validateSandboxPosition({size: 19, board, to_play: 2});
  const sent = [], original = globalThis.fetch;
  const respond = async (backend, request) => {
    const path = new URL(request.url).pathname, {state} = await request.json();
    sent.push({backend, path, state});
    return backend === 'cloudflare' && path === '/review' ? Response.json({error: 'busy'}, {status: 503}) : Response.json(engineReply(path, state));
  };
  const env = {
    ENGINE: {idFromName: () => 'id', get: () => ({fetch: request => respond('cloudflare', request)})},
    ENGINE_URL: 'https://vps.example', ENGINE_TOKEN: 'test-only',
  };
  globalThis.fetch = (url, init) => respond('vps', new Request(url, init));
  try {
    const result = await sandboxMove(env, state);
    assert.equal(result.engine_backend, 'vps');
    assert.equal(result.local_fallback, false);
    for (const backend of ['cloudflare', 'vps']) assert.deepEqual(sent.filter(item => item.backend === backend).map(item => item.path), ['/move', '/analyze', '/review']);
    assert.deepEqual(sent[0].state, sent[3].state);
    assert.deepEqual(sent[1].state, sent[4].state);
    assert.deepEqual(sent[2].state, sent[5].state);
  } finally { globalThis.fetch = original; }
});

test('sandbox UI defaults defender AI to off, replies when toggled on, and pairs undo cleanly', async () => {
  const source = readFileSync(new URL('../../static/app.js', import.meta.url), 'utf8');
  const declarations = [...source.matchAll(/^(?:async )?function (\w+)\(/gm)];
  const code = name => {
    const i = declarations.findIndex(m => m[1] === name);
    assert(i >= 0, `missing ${name}`);
    return source.slice(declarations[i].index, declarations[i + 1]?.index ?? source.length);
  };
  const elements = new Map(), calls = [], toasts = [];
  let resumed = 0;
  const makeNode = () => ({
    hidden: false, disabled: false, textContent: '', className: '', attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    querySelector: () => ({textContent: ''}),
    children: [],
  });
  const $ = id => { if (!elements.has(id)) elements.set(id, makeNode()); return elements.get(id); };
  const board = empty(9); board[0][2] = 1; board[1][2] = 2;
  const ctx = vm.createContext({
    AbortController, JSON, Error, Number, Array, Set, Promise, Object,
    cols: 'ABCDEFGHJKLMNOPQRST',
    state: {
      revision: 7, size: 9, mode: 'lesson',
      profile: {id: 'child'}, lesson: {id: 'p1'},
      board: board.map(r => [...r]), initial_board: board.map(r => [...r]),
      initial_player: 1, to_play: 1, moves: [], history: [],
      engine: {available: true},
    },
    sandbox: null, sandboxRequest: null, pendingMove: null, inspection: null,
    navigator: {onLine: true},
    $, document: {querySelector: () => ({classList: {toggle() {}}, children: [], hidden: false})},
    soundEnabled: () => false,
    playSound() {}, toast: t => toasts.push(t),
    request: (url, opts) => new Promise(resolve => calls.push({url, opts, resolve})),
    render() { ctx.renderSandboxChrome(); },
    scheduleComputer() { assert.equal(ctx.sandbox, null); resumed++; },
  });
  vm.runInContext([
    'boardView', 'cancelSandboxAi', 'sandboxGroup', 'applySandboxMove',
    'requestSandboxAi', 'sandboxPlay', 'startSandbox', 'renderSandboxChrome',
  ].map(code).join('\n'), ctx);

  // 1. Entering sandbox keeps defender AI OFF by default.
  $('sandbox-start').onclick();
  assert.equal(ctx.sandbox.autoColor, 0);
  assert.equal($('sandbox-ai-toggle').attrs['aria-pressed'], 'false');
  assert.equal($('sandbox-ai-toggle').textContent, '▶ 电脑一直下');

  // Playing Black while OFF does not call the server.
  ctx.sandboxPlay(0, 0);
  assert.equal(calls.length, 0);
  assert.equal(ctx.sandbox.toPlay, 2);

  // 2. Clicking "▶ 电脑一直下" switches to "⏸ 暂停电脑" and immediately answers White's turn!
  $('sandbox-ai-toggle').onclick();
  assert.equal(ctx.sandbox.autoColor, 2);
  assert.equal($('sandbox-ai-toggle').attrs['aria-pressed'], 'true');
  assert.equal($('sandbox-ai-toggle').textContent, '⏸ 暂停电脑');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/sandbox-move');
  calls[0].resolve({x: 1, y: 0, pass: false});
  await tick();
  assert.equal(ctx.sandbox.board[0][1], 2);
  assert.equal(ctx.sandbox.toPlay, 1);
  assert.equal(ctx.state.revision, 7);

  // 3. Subsequent Black tries automatically trigger White's killing reply.
  ctx.sandboxPlay(2, 2);
  assert.equal(calls.length, 2);
  calls[1].resolve({x: 3, y: 2, pass: false});
  await tick();
  assert.equal(ctx.sandbox.board[2][3], 2);
  assert.equal(ctx.sandbox.toPlay, 1);

  // 4. Undo steps back past both White's AI reply and Black's try in one click.
  $('sandbox-undo').onclick();
  assert.equal(ctx.sandbox.board[2][3], 0);
  assert.equal(ctx.sandbox.board[2][2], 0);
  assert.equal(ctx.sandbox.toPlay, 1);

  // 5. Resetting to start preserves the manual ON toggle so the teacher can test another wrong Black move right away.
  $('sandbox-reset').onclick();
  assert.equal(ctx.sandbox.autoColor, 2);
  assert.equal(ctx.sandbox.toPlay, 1);

  // 6. Clicking "⏸ 暂停电脑" pauses continuous AI replies, returning to manual two-colour play.
  $('sandbox-ai-toggle').onclick();
  assert.equal(ctx.sandbox.autoColor, 0);
  assert.equal($('sandbox-ai-toggle').textContent, '▶ 电脑一直下');
  ctx.sandboxPlay(0, 0);
  assert.equal(calls.length, 2);

  const localCalls = [];
  ctx.accountSession = {private_library:false};
  ctx.navigator.onLine = false;
  ctx.state.engine.available = false;
  ctx.LocalKataGo = {
    supported: () => true,
    stop() {},
    move: (position, signal) => new Promise((resolve, reject) => localCalls.push({position, signal, resolve, reject})),
  };
  ctx.startSandbox(false, false, true, 19);
  assert.equal($('sandbox-ai-toggle').textContent, '开启本机陪练');
  $('sandbox-ai-toggle').onclick();
  ctx.sandboxPlay(3, 3);
  assert.equal(localCalls[0].position.board.length, 19);
  localCalls[0].resolve({x:15, y:15});
  await tick();
  assert.equal(ctx.sandbox.board[15][15], 2);
  ctx.sandboxPlay(3, 15);
  $('sandbox-ai-toggle').onclick();
  assert.equal(localCalls[1].signal.aborted, true);
  localCalls[1].resolve({x:15, y:3});
  await tick();
  assert.equal(ctx.sandbox.board[3][15], 0);
  $('sandbox-ai-toggle').onclick();
  localCalls[2].reject(Error('unsupported'));
  await tick();
  assert.equal(ctx.sandbox.autoColor, 0);
  assert.equal(ctx.sandbox.busy, false);
  assert.equal(ctx.sandbox.board[15][3], 1);
  $('sandbox-ai-toggle').onclick();
  $('sandbox-exit').onclick();
  assert.equal(resumed, 1);
  assert.equal(localCalls[3].signal.aborted, true);
  localCalls[3].resolve({x:15, y:3});
  await tick();
  assert.equal(ctx.sandbox, null);
  assert.equal(calls.length, 2);
  ctx.navigator.onLine = true;
  ctx.state.engine.available = true;
  for (const privateLibrary of [false, true]) {
    ctx.accountSession = {private_library:privateLibrary};
    ctx.startSandbox(false, false, true, 9);
    ctx.sandbox.humanLevel = 4;
    const levels = [];
    ctx.LocalKataGo.humanMove = async (position, level) => {
      levels.push(level);
      if (levels.length === 1) throw Error('model unavailable');
      return {x:5, y:5};
    };
    $('sandbox-ai-toggle').onclick();
    ctx.sandboxPlay(3, 3);
    await tick();
    assert.equal(ctx.sandbox.autoColor, 0);
    assert.equal(ctx.sandbox.board[3][3], 1);
    assert.equal($('sandbox-ai-toggle').textContent, '开启真人陪练');
    $('sandbox-ai-toggle').onclick();
    await tick();
    assert.equal(ctx.sandbox.board[5][5], 2);
    assert.deepEqual(levels, [4, 4]);
    assert.equal(calls.length, 2);
    $('sandbox-exit').onclick();
  }
});
