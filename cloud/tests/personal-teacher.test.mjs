import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import accounts from '../accounts.mjs';

const source = readFileSync(new URL('../../static/personal-teacher.js', import.meta.url), 'utf8');
const endpoint = 'https://openrouter.ai/api/v1/chat/completions';
const reply = content => Response.json({choices: [{message: {content}, finish_reason: 'stop'}]});
const input = (extra = {}) => ({
  key: 'test-key-only',
  question: '黑棋应该先观察哪里？',
  board: Array.from({length: 9}, () => Array(9).fill(0)),
  toPlay: 1,
  ...extra
});

function client(respond = async () => reply('先数一数这块棋的气。')) {
  const calls = [];
  const context = vm.createContext({
    DOMException,
    fetch: async (...args) => {
      calls.push(args);
      return respond(...args);
    }
  });
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches', 'document', 'navigator', 'console']) {
    Object.defineProperty(context, name, {get() { throw new Error(`禁止访问 ${name}`); }});
  }
  vm.runInContext(source, context);
  return {teacher: context.PersonalTeacher, calls};
}

test('loading is inert and exposes only the fixed provider, model and ask', () => {
  const {teacher, calls} = client();
  assert.deepEqual(Object.keys(teacher).sort(), ['ask', 'model', 'provider']);
  assert.equal(teacher.provider, 'OpenRouter');
  assert.equal(teacher.model, 'google/gemini-3.1-flash-lite');
  assert.ok(Object.isFrozen(teacher));
  assert.equal(calls.length, 0);
});

test('direct request has no cookies, redirects, referrer, persistence or personal metadata', async () => {
  const {teacher, calls} = client();
  const board = input().board;
  board[0][1] = 1;
  board[1][0] = 2;
  board.toJSON = () => ({profile: 'never-send'});
  board[0].toJSON = () => ({username: 'never-send'});
  const request = input({
    board, question: '  这两颗子有几口气？  ', toPlay: 2,
    username: 'never-send', profile: {id: 'never-send'}, history: ['never-send'],
    baseURL: 'https://invalid.example', model: 'another-model'
  });
  const answer = await teacher.ask(request);
  assert.equal(answer, '先数一数这块棋的气。');
  assert.equal(calls.length, 1);
  const [url, options] = calls[0];
  assert.equal(url, endpoint);
  for (const [name, expected] of Object.entries({
    method: 'POST', mode: 'cors', credentials: 'omit', redirect: 'error',
    referrerPolicy: 'no-referrer', cache: 'no-store'
  })) assert.equal(options[name], expected);
  assert.deepEqual({...options.headers}, {
    'Content-Type': 'application/json', Authorization: 'Bearer test-key-only'
  });
  const payload = JSON.parse(options.body);
  assert.equal(payload.model, teacher.model);
  assert.equal(payload.stream, false);
  assert.equal(payload.max_tokens, 1024);
  assert.deepEqual(payload.provider, {data_collection: 'deny'});
  assert.deepEqual(Object.keys(payload).sort(), ['max_tokens', 'messages', 'model', 'provider', 'stream']);
  assert.equal(payload.messages.length, 2);
  assert.equal(payload.messages[0].role, 'system');
  assert.equal(payload.messages[1].role, 'user');
  assert.deepEqual(JSON.parse(payload.messages[1].content), {
    question: '这两颗子有几口气？', board: Array.from(board, row => Array.from(row)), toPlay: 2
  });
  assert.doesNotMatch(options.body, /never-send|test-key-only|another-model|invalid\.example/);
  assert.equal(request.key, 'test-key-only');
});

test('each call needs its own key and never reuses conversation or caller data', async () => {
  const {teacher, calls} = client();
  await teacher.ask(input({key: 'first-test-key', question: '上一个问题'}));
  await assert.rejects(teacher.ask(input({key: undefined})), /API Key/);
  await teacher.ask(input({key: 'second-test-key', question: '另一个问题'}));
  assert.equal(calls.length, 2);
  assert.equal(calls[1][1].headers.Authorization, 'Bearer second-test-key');
  assert.doesNotMatch(calls[1][1].body, /上一个问题|first-test-key/);
});

test('accepts both supported board sizes without mutating the input', async () => {
  const {teacher, calls} = client();
  for (const size of [9, 19]) {
    const board = Object.freeze(Array.from({length: size}, () => Object.freeze(Array(size).fill(0))));
    await teacher.ask(input({board}));
    assert.deepEqual(JSON.parse(JSON.parse(calls.at(-1)[1].body).messages[1].content).board, board);
  }
});

test('invalid keys, questions, boards and turns fail before network access', async () => {
  const {teacher, calls} = client();
  const sparse = input().board;
  delete sparse[2][3];
  const invalid = [
    {key: ''}, {key: null}, {key: 'key\ninjected'}, {key: 'a b'}, {key: 'a'.repeat(513)},
    {question: ''}, {question: '  '}, {question: {}}, {question: '问'.repeat(4001)},
    {board: null}, {board: []}, {board: Array.from({length: 13}, () => Array(13).fill(0))},
    {board: Array.from({length: 9}, () => Array(8).fill(0))},
    {board: Array.from({length: 9}, () => Array(9).fill('0'))},
    {board: Array.from({length: 9}, () => Array(9).fill(3))},
    {board: sparse}, {toPlay: 0}, {toPlay: '1'}, {toPlay: {name: 'never-send'}}
  ];
  for (const extra of invalid) {
    await assert.rejects(teacher.ask(input(extra)), error => error.name === 'TypeError');
  }
  await assert.rejects(teacher.ask(), error => error.name === 'TypeError');
  assert.equal(calls.length, 0);
});

test('passes through the signal and rejects cancellation before or during the request', async () => {
  const before = new AbortController();
  before.abort();
  const idle = client();
  await assert.rejects(idle.teacher.ask(input({signal: before.signal})), {name: 'AbortError'});
  assert.equal(idle.calls.length, 0);
  const during = new AbortController();
  const active = client(async (_url, options) => {
    assert.equal(options.signal, during.signal);
    return new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), {once: true});
    });
  });
  const pending = active.teacher.ask(input({signal: during.signal}));
  during.abort();
  await assert.rejects(pending, {name: 'AbortError'});
  assert.equal(active.calls.length, 1);
});

test('cancellation during body parsing discards a late answer', async () => {
  const controller = new AbortController();
  const {teacher} = client(async () => ({
    ok: true,
    async json() {
      controller.abort();
      return {choices: [{message: {content: '过期答案'}}]};
    }
  }));
  await assert.rejects(teacher.ask(input({signal: controller.signal})), {name: 'AbortError'});
});

test('HTTP failures do not echo upstream bodies or retry', async () => {
  for (const [status, expected] of [[401, /密钥/], [403, /权限/], [402, /余额/], [429, /频繁/], [503, /HTTP 503/]]) {
    const {teacher, calls} = client(async () => new Response('test-key-only private upstream text', {status}));
    await assert.rejects(teacher.ask(input()), error => {
      assert.match(error.message, expected);
      assert.doesNotMatch(error.message, /test-key-only|private upstream/);
      return true;
    });
    assert.equal(calls.length, 1);
  }
});

test('network, redirect and malformed response failures are sanitized', async () => {
  const responders = [
    async () => { throw new TypeError('redirect blocked test-key-only'); },
    async () => { throw new Error('network failure test-key-only'); },
    async () => new Response('not JSON test-key-only'),
    async () => Response.json({error: {message: 'test-key-only'}}),
    async () => Response.json({choices: [{error: {message: 'test-key-only'}, message: {content: 'partial'}}]}),
    async () => Response.json({choices: [{finish_reason: 'error', message: {content: 'partial'}}]}),
    async () => Response.json(null),
    async () => Response.json({choices: []}),
    async () => reply('  '),
    async () => reply([{type: 'text', text: 'not a string'}])
  ];
  for (const respond of responders) {
    const {teacher, calls} = client(respond);
    await assert.rejects(teacher.ask(input()), error => {
      assert.doesNotMatch(error.message, /test-key-only|partial|not a string/);
      return true;
    });
    assert.equal(calls.length, 1);
  }
});

test('returns only the content string without executing or rendering model output', async () => {
  const text = '<script>untrusted()</script>\n普通文本';
  const {teacher} = client(async () => reply(`  ${text}  `));
  assert.equal(await teacher.ask(input()), text);
});

test('public asset CSP only adds the fixed completion endpoint to existing same-origin connections', async () => {
  for (const path of ['/', '/personal-teacher.js']) {
    const response = await accounts.fetch(new Request(`https://go.example${path}`), {
      ASSETS: {fetch: async () => new Response('public asset')}
    });
    assert.equal(response.status, 200);
    const policy = response.headers.get('Content-Security-Policy');
    const directives = new Map(policy.split(';').filter(part => part.trim()).map(part => {
      const [name, ...values] = part.trim().split(/\s+/);
      return [name, values];
    }));
    assert.deepEqual(directives.get('connect-src'), ["'self'", endpoint]);
    assert.deepEqual(directives.get('default-src'), ["'self'"]);
    assert.deepEqual(directives.get('frame-ancestors'), ["'none'"]);
    assert.deepEqual(directives.get('object-src'), ["'none'"]);
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
    assert.equal(response.headers.get('Set-Cookie'), null);
  }
});
