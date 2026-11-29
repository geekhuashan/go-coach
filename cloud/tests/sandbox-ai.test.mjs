import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import worker from '../worker.mjs';
import {makeSession} from '../auth.mjs';
import {validateSandboxPosition,lessonRegion,SANDBOX_MARGIN} from '../local-reply.mjs';

const empty = size => Array.from({length: size}, () => Array(size).fill(0));
const tick = () => new Promise(resolve => setImmediate(resolve));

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

test('/api/sandbox-move requires auth, performs zero D1 queries, and waits on warm container with local region', async () => {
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
          sent.push({headers: Object.fromEntries(req.headers.entries()), body: await req.json()});
          return new Response(JSON.stringify({x: 2, y: 0}), {status: 200, headers: {'Content-Type': 'application/json'}});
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
  assert.equal(sent.length, 1);
  assert.equal(sent[0].headers['x-engine-warm-only'], undefined);
  assert.ok(Array.isArray(sent[0].body.state.region) && sent[0].body.state.region.length > 0);
  const body = await authed.json();
  assert.deepEqual(body, {x: 2, y: 0, pass: false, engine_backend: 'cloudflare', local_fallback: false});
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
});
