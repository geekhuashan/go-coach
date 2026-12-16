import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';

const read = path => readFileSync(new URL('../../'+path, import.meta.url));
const client = read('static/local-katago.js').toString();
const adapter = read('scripts/katago-worker.js').toString();
const board = size => ({
  board:Array(size), baseBoard:Array.from({length:size}, () => Array(size).fill(0)),
  basePlayer:1, toPlay:2, moves:[{color:1, x:3, y:3}], profileId:'private'
});

function setup(fetch, Worker) {
  const context = {crypto:webcrypto, fetch, Worker, AbortController, setTimeout, clearTimeout};
  runInNewContext(client, context);
  return context.LocalKataGo;
}

function simulate() {
  const queries = [];
  let now = 0, cost = 0, limit = Infinity, previous = 0;
  const context = {
    self:{}, performance:{now:()=>now},
    engine:{ccall(command, type, types, [input]) {
      const query = JSON.parse(input);
      queries.push(query);
      const visits = Math.min(query.visits,limit);
      now += query.visits === 1 ? 5000 : (visits-(query.continue?previous:0))*cost;
      previous = visits;
      return JSON.stringify({visits,toPlay:'W',moveInfos:[{order:0,move:'F4'}]});
    }}
  };
  runInNewContext(adapter+'\nlocalEngine=engine;',context);
  function play(profile, speed, cap=Infinity, cold=false) {
    cost = speed;
    limit = cap;
    return context.replyTo({size:9,stones:[],moves:[],player:'B',turn:'W'},profile,cold);
  }
  return {queries,play};
}

test('HumanSL accepts only a complete policy and analysis reports the side to move', () => {
  for (const size of [9,19]) {
    const position = {size, stones:[], moves:[], player:'W', turn:'W'};
    const policy = Array(size*size+1).fill(0);
    policy[3] = 1;
    const context = {self:{},engine:{ccall(command,type,types,[input]) {
      const query = JSON.parse(input);
      if (query.policy) {
        assert.equal(query.visits,1);
        return JSON.stringify({toPlay:'W',policy});
      }
      assert.equal(query.visits,256);
      assert.equal(query.maxTime,8);
      assert.equal(query.pvLen,12);
      return JSON.stringify({toPlay:'W',visits:128,ownership:Array(size*size).fill(0.1),
        moveInfos:[{order:0,move:'D4',winrate:0.75,scoreLead:3,pv:['D4','E4']}]});
    }}};
    runInNewContext(adapter+'\nlocalEngine=engine;',context);
    assert.equal(context.humanPolicy(position)[3],1);
    policy.pop();
    assert.throws(()=>context.humanPolicy(position));
    const result = context.analyzePosition(position);
    assert.equal(result.moves[0].winrate,0.25);
    assert.equal(result.moves[0].scoreLead,-3);
    assert.equal(result.ownership[0],-0.1);
  }
});

test('first real position excludes cold start and reuses its search for all four budgets', () => {
  for (const [cost, expected] of [[0,4],[10,64],[10.1,32],[22,32],[22.1,12],[60,12],[61,4]]) {
    const {queries,play} = simulate();
    const result = play(null,cost);
    assert.equal(result.grade.visits,expected);
    assert.deepEqual(queries.map(query=>query.visits),expected===4?[1,4]:[1,4,expected]);
    assert.equal(queries[0].continue,false);
    assert.ok(queries.slice(1).every(query=>query.continue && query.maxTime<=2 && query.maxTime>0));
    assert.equal(result.move.x,5);
    assert.equal(result.move.y,5);
  }
});

test('a puzzle with only distant search results uses the highest legal local policy point',()=>{
  const policy=Array(82).fill(-1);
  policy[0]=0.9;
  policy[73]=0.02;
  policy[74]=0.08;
  policy[81]=0;
  const context={self:{},performance:{now:()=>0},engine:{ccall(command,type,types,[input]){
    assert.equal(JSON.parse(input).policy,true);
    return JSON.stringify({visits:4,toPlay:'W',moveInfos:[{order:0,move:'A9'}],policy});
  }}};
  runInNewContext(adapter+'\nlocalEngine=engine;',context);
  const position={size:9,stones:[],moves:[],player:'B',turn:'W',bounds:[[-2,3],[7,10]]};
  const reply=()=>context.replyTo(position,{level:0,fast:0},false).move;
  assert.deepEqual({...reply()},{x:2,y:8});
  policy[73]=policy[74]=-1;
  assert.equal(reply().pass,true);
});

test('slow or incomplete searches step down, recovery requires three consecutive fast turns', () => {
  const {play,queries} = simulate();
  let result = play(null,8);
  result = play(result.profile,20);
  assert.equal(result.grade.visits,32);
  result = play(result.profile,8,25);
  assert.equal(result.grade.visits,12);
  for (const speed of [8,8,25,8,8]) {
    result = play(result.profile,speed);
    assert.equal(result.grade.visits,12);
  }
  result = play(result.profile,8);
  assert.equal(result.grade.visits,32);
  result = play(result.profile,70);
  assert.equal(result.grade.visits,4);
  assert.equal(queries.filter(query=>query.visits===1).length,1);
  assert.ok(queries.slice(3).every(query=>!query.continue));
});

test('a restored worker excludes the warmup visit from promotion and demotion estimates', () => {
  const {play} = simulate();
  assert.equal(play({level:0,fast:2},50,Infinity,true).grade.visits,4);
  assert.equal(play({level:3,fast:0},23,23,true).grade.visits,12);
  assert.equal(play(null,8,3).grade.visits,4);
});

test('a cancelled reply cannot set the next search budget', async () => {
  const cancel = new AbortController();
  let stopped = false;
  class DelayedWorker {
    postMessage() {
      cancel.abort();
      this.onmessage({data:{move:{pass:true},profile:{level:3,fast:0},grade:{visits:64}}});
    }
    terminate() { stopped = true; }
  }
  const engine = setup(async path => new Response(read('node_modules/xiaokuihua-engine-go/'+path.split('/').at(-1))), DelayedWorker);
  await assert.rejects(engine.move(board(9),cancel.signal,()=>{}), /本机/);
  assert.ok(stopped);
  assert.equal(engine.grade(9), undefined);
});

test('public binary corruption fails closed before starting a worker', async () => {
  let started = false;
  const engine = setup(async () => new Response('invalid'), class { constructor() { started = true; } });
  await assert.rejects(engine.move(board(9), new AbortController().signal, () => {}), /本机/);
  assert.equal(started, false);
});

test('aborting a download releases both requests without sending the board', async () => {
  const signals = [];
  const engine = setup((path, options) => {
    signals.push(options.signal);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.body, undefined);
    return new Promise((resolve,reject) => options.signal.addEventListener('abort',reject));
  }, class {});
  const cancel = new AbortController();
  const result = engine.move(board(9), cancel.signal, () => {});
  cancel.abort();
  await assert.rejects(result, /本机/);
  assert.equal(signals.length, 2);
  assert.ok(signals.every(signal => signal.aborted));
});

test('single-threaded KataGo replies on 9 and 19 lines with no further downloads', async () => {
  const downloads = [];
  const file = path => read('node_modules/xiaokuihua-engine-go/'+path.split('?')[0].split('/').at(-1));
  const requests = [];
  class InlineWorker {
    constructor(path) {
      assert.match(path,/\.js\?v=/);
      this.self = {postMessage:data => this.onmessage({data})};
      const context = {self:this.self, TextDecoder, TextEncoder, performance, setTimeout, clearTimeout, crypto:webcrypto, console};
      runInNewContext(file(path)+'\n;\n'+adapter, context);
    }
    postMessage(data) {
      assert.equal(JSON.stringify(data.position).includes('private'), false);
      requests.push(data.profile);
      void this.self.onmessage({data});
    }
    terminate() {}
  }
  const engine = setup(async (path,options) => {
    assert.match(path, /^\/katago-v1\/(katago(-nosimd)?\.wasm|go-net\.data)$/);
    assert.equal(options.credentials,'omit');
    downloads.push(path);
    return new Response(file(path));
  }, InlineWorker);
  for (const size of [9,19,9]) {
    const move = await engine.move(board(size),new AbortController().signal,()=>{});
    assert.ok([4,12,32,64].includes(engine.grade(size).visits));
    assert.ok(Number.isInteger(move.x) && move.x >= 0 && move.x < size);
    assert.ok(Number.isInteger(move.y) && move.y >= 0 && move.y < size);
    assert.ok(move.x !== 3 || move.y !== 3);
  }
  engine.stop();
  assert.equal(requests[0],undefined);
  assert.equal(requests[1],undefined);
  assert.ok(Number.isInteger(requests[2].level));
  assert.equal(downloads.length,2);
  assert.match(read('static/_headers').toString(), /connect-src 'none'/);
});
