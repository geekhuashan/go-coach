import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../../static/local-analysis.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../static/index.html', import.meta.url), 'utf8');
const emptyBoard = () => Array.from({length:9}, () => Array(9).fill(0));
const text = element => [element.textContent || '', ...element.children.map(text)].join(' ');
const descendants = element => [element, ...element.children.flatMap(descendants)];

function element(tag = 'div') {
  return {
    tagName:tag, children:[], textContent:'', hidden:false, disabled:false, isConnected:true,
    attributes:{},
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    click() { if (!this.disabled && !this.hidden) return this.onclick?.(); }
  };
}

function setup() {
  const panel = element('section'), privateApp = element('main'), events = new Map(), calls = [];
  const document = {
    hidden:false,
    getElementById:id => id === 'local-analysis' ? panel : id === 'private-app' ? privateApp : null,
    createElement:tag => element(tag),
    addEventListener:(name, callback) => events.set(name, callback)
  };
  let observe;
  const runtime = {
    document, AbortController,
    addEventListener:(name, callback) => events.set(name, callback),
    MutationObserver:class {
      constructor(callback) { observe = callback; }
      observe() {}
    },
    LocalKataGo:{
      supported:() => true,
      analyze(board, signal, report) {
        let resolve, reject;
        const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
        calls.push({board, signal, report, resolve, reject});
        return promise;
      }
    }
  };
  runInNewContext(source, runtime);
  const state = {
    mode:'free', profile:{id:'test-family'}, match:{id:'test-game', mode:'human_ai'},
    board:emptyBoard(), initial_board:emptyBoard(), initial_player:1, to_play:2,
    moves:[{color:1, x:3, y:5}]
  };
  const input = {state, sandbox:null, allowed:true, busy:false};
  const button = label => descendants(panel).find(item => item.tagName === 'button' && item.textContent === label);
  return {runtime, input, panel, privateApp, calls, events, observe:() => observe(),
    render:() => runtime.LocalAnalysis.render(input), button,
    start:() => button('本机深度分析')?.click()};
}

const analysis = {
  visits:256,
  moves:[
    {move:'D4', winrate:0.7, scoreLead:3.2, pv:['D4','E5','pass','J9']},
    {move:'C3', winrate:0.4, scoreLead:-1.2, pv:['C3','D3']},
    {move:'pass', winrate:0.5, scoreLead:0, pv:['pass','D4']},
    {move:'A1', winrate:0.2, scoreLead:-4, pv:['A1']}
  ],
  ownership:Array(81).fill(0.5)
};

test('index loads the analysis before app.js and mounts it outside the hidden sandbox bar', () => {
  const index = html.indexOf('/local-analysis.js?v=');
  assert.ok(index >= 0 && index < html.indexOf('/app.js?'));
  assert.match(html, /style\.css\?v=[\w-]+/);
  assert.match(html, /<\/div><\/div>\s*<section id="local-analysis"[^>]* hidden>/);
});

test('render is opt-in and passes an isolated sandbox-compatible snapshot to the local engine', async () => {
  const data = setup();
  data.render();
  data.render();
  assert.equal(data.calls.length, 0);
  const pending = data.start(), call = data.calls[0];
  assert.equal(call.board.toPlay, 2);
  assert.equal(call.board.basePlayer, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(call.board.moves)), data.input.state.moves);
  call.board.board[0][0] = 1;
  assert.equal(data.input.state.board[0][0], 0);
  assert.equal(data.button('本机深度分析').disabled, true);
  call.resolve(analysis);
  await pending;
  assert.match(text(data.panel), /白棋视角/);
  assert.match(text(data.panel), /预计领先 3.2 目 · 胜率 70.0%/);
  assert.match(text(data.panel), /预计落后 1.2 目/);
  assert.match(text(data.panel), /预计均势/);
  assert.equal(descendants(data.panel).filter(item => item.tagName === 'details').length, 3);
  assert.match(text(data.panel), /白棋 D4.*黑棋 E5.*白棋 停一手.*黑棋 J9/);
  assert.doesNotMatch(text(data.panel), /候选 4/);
  assert.equal(data.input.state.moves.length, 1);
});

test('strict permission and mode gates include sandbox entered from a two-player game', () => {
  for (const allowed of [false, undefined, 'true', 1]) {
    const data = setup();
    data.input.allowed = allowed;
    data.render();
    assert.equal(data.panel.hidden, true);
    assert.equal(data.calls.length, 0);
  }
  for (const mode of ['lesson','two_player','unknown']) {
    const data = setup();
    if (mode === 'lesson') data.input.state.mode = 'lesson';
    else data.input.state.match.mode = mode;
    data.render();
    assert.equal(data.panel.hidden, true);
  }
  const data = setup();
  data.input.state.match.mode = 'two_player';
  data.input.sandbox = {board:emptyBoard(), baseBoard:emptyBoard(), basePlayer:1, toPlay:1, moves:[]};
  data.render();
  assert.equal(data.panel.hidden, true);
});

test('authorized lesson sandbox is analyzable but foreign sandbox profiles are rejected', async () => {
  const data = setup();
  data.input.state.mode = 'lesson';
  data.input.state.match = null;
  data.input.sandbox = {board:emptyBoard(), baseBoard:emptyBoard(), basePlayer:2,
    toPlay:1, autoColor:2, moves:[], mode:'lesson', profileId:'test-family'};
  data.render();
  const pending = data.start();
  assert.equal(data.calls[0].board.basePlayer, 2);
  assert.equal(data.calls[0].board.toPlay, 1);
  data.calls[0].resolve(analysis);
  await pending;
  assert.match(text(data.panel), /黑棋视角/);
  data.input.sandbox.profileId = 'foreign-profile';
  data.render();
  assert.equal(data.panel.hidden, true);
});

test('busy, automatic reply, missing engine and unsupported devices cannot start analysis', () => {
  for (const configure of [
    data => { data.input.busy = true; },
    data => { data.input.state.computer_turn = true; },
    data => { delete data.runtime.LocalKataGo.analyze; },
    data => { data.runtime.LocalKataGo.supported = () => false; },
    data => { data.input.sandbox = {board:emptyBoard(), baseBoard:emptyBoard(), basePlayer:1, toPlay:1, moves:[], busy:true}; },
    data => { data.input.sandbox = {board:emptyBoard(), baseBoard:emptyBoard(), basePlayer:1, toPlay:1, moves:[], autoColor:1}; }
  ]) {
    const data = setup();
    configure(data);
    data.render();
    data.start();
    assert.equal(data.button('本机深度分析').disabled, true);
    assert.equal(data.calls.length, 0);
  }
});

test('cancellation aborts the signal and discards late progress and completion', async () => {
  const data = setup();
  data.render();
  const pending = data.start(), call = data.calls[0];
  call.report({visits:128});
  assert.match(text(data.panel), /已搜索 128 次/);
  data.button('取消分析').click();
  assert.equal(call.signal.aborted, true);
  call.report('旧进度');
  call.resolve(analysis);
  await pending;
  assert.match(text(data.panel), /已取消分析/);
  assert.doesNotMatch(text(data.panel), /候选|旧进度/);
});

test('old requests cannot overwrite a fresh run after cancellation', async () => {
  const data = setup();
  data.render();
  const first = data.start();
  data.button('取消分析').click();
  const second = data.start();
  data.calls[0].resolve(analysis);
  await first;
  assert.equal(data.panel.attributes['aria-busy'], 'true');
  data.calls[1].resolve({...analysis, visits:512});
  await second;
  assert.match(text(data.panel), /512 次搜索/);
  assert.equal(data.panel.attributes['aria-busy'], 'false');
});

test('position, player, history, profile, game, permission and busy changes purge results', async () => {
  for (const change of [
    data => { data.input.state.board[0][0] = 1; },
    data => { data.input.state.to_play = 1; },
    data => { data.input.state.moves.push({color:2, pass:true}); },
    data => { data.input.state.profile.id = 'other-profile'; },
    data => { data.input.state.match.id = 'other-game'; },
    data => { data.input.state.match.mode = 'two_player'; },
    data => { data.input.allowed = false; },
    data => { data.input.busy = true; }
  ]) {
    const data = setup();
    data.render();
    const pending = data.start();
    change(data);
    data.render();
    assert.equal(data.calls[0].signal.aborted, true);
    data.calls[0].resolve(analysis);
    await pending;
    assert.doesNotMatch(text(data.panel), /候选 1/);
  }
  const data = setup();
  data.render();
  const pending = data.start();
  data.calls[0].resolve(analysis);
  await pending;
  data.input.state.board[0][0] = 1;
  data.render();
  assert.doesNotMatch(text(data.panel), /候选 1/);
  assert.equal(data.calls.length, 1);
});

test('clear, logout, pagehide and backgrounding abort work and erase all output', async () => {
  for (const leave of [
    data => data.runtime.LocalAnalysis.clear(),
    data => { data.privateApp.hidden = true; data.observe(); },
    data => data.events.get('pagehide')(),
    data => { data.runtime.document.hidden = true; data.events.get('visibilitychange')(); }
  ]) {
    const data = setup();
    data.render();
    const pending = data.start();
    leave(data);
    assert.equal(data.calls[0].signal.aborted, true);
    assert.equal(data.panel.hidden, true);
    assert.equal(data.panel.children.length, 0);
    data.calls[0].resolve(analysis);
    await pending;
    assert.equal(data.panel.children.length, 0);
  }
});

test('failed analysis is retryable and never renders arbitrary error HTML', async () => {
  const data = setup();
  data.render();
  const pending = data.start();
  data.calls[0].reject(new Error('<img src=x onerror=alert(1)>'));
  await pending;
  assert.match(text(data.panel), /未完成，请重试/);
  assert.doesNotMatch(text(data.panel), /<img/);
  assert.equal(data.button('本机深度分析').disabled, false);
  const retry = data.start();
  data.calls[1].resolve({moves:[], visits:0});
  await retry;
  assert.match(text(data.panel), /没有可用的候选点/);
});

test('invalid GTP, repeated candidates and invalid metrics are safely omitted', async () => {
  const data = setup();
  data.render();
  const pending = data.start();
  data.calls[0].resolve({moves:[
    {move:'I4', pv:['I4']}, {move:'T19'}, {move:'<svg/onload=alert(1)>'},
    {move:'d4', winrate:null, scoreLead:null, pv:['D4','<script>','E5']},
    {move:'D4'}, {move:'pass', winrate:70, scoreLead:NaN}
  ]});
  await pending;
  assert.match(text(data.panel), /预计目差暂无 · 胜率暂无/);
  assert.equal(descendants(data.panel).filter(item => item.tagName === 'details').length, 2);
  assert.doesNotMatch(text(data.panel), /I4|T19|<svg|<script>|E5/);
  data.button('清除结果').click();
  assert.doesNotMatch(text(data.panel), /候选 1/);
  assert.equal(data.calls.length, 1);
});

test('malformed boards fail closed and 19-line GTP coordinates are supported', async () => {
  const data = setup();
  data.input.state.board = [[0]];
  data.render();
  assert.equal(data.panel.hidden, true);
  data.input.state.board = Array.from({length:19}, () => Array(19).fill(0));
  data.input.state.initial_board = data.input.state.board.map(row => [...row]);
  data.render();
  const pending = data.start();
  data.calls[0].resolve({moves:[{move:'T19', pv:['T19','J10','pass']}], visits:256});
  await pending;
  assert.match(text(data.panel), /T19.*J10.*停一手/);
});
