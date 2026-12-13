import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';

const read = path => readFileSync(new URL('../../'+path, import.meta.url));
const client = read('static/local-katago.js').toString();
const board = size => ({
  board:Array(size), baseBoard:Array.from({length:size}, () => Array(size).fill(0)),
  basePlayer:1, toPlay:2, moves:[{color:1, x:3, y:3}], profileId:'private'
});

function setup(fetch, Worker) {
  const context = {crypto:webcrypto, fetch, Worker, AbortController, setTimeout, clearTimeout};
  runInNewContext(client, context);
  return context.LocalKataGo;
}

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
  const file = path => read('node_modules/xiaokuihua-engine-go/'+path.split('/').at(-1));
  class InlineWorker {
    constructor(path) {
      this.self = {postMessage:data => this.onmessage({data})};
      const context = {self:this.self, TextDecoder, TextEncoder, performance, setTimeout, clearTimeout, crypto:webcrypto, console};
      runInNewContext(file(path)+'\n;\n'+read('scripts/katago-worker.js'), context);
    }
    postMessage(data) {
      assert.equal(JSON.stringify(data.position).includes('private'), false);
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
  for (const size of [9,19]) {
    const move = await engine.move(board(size),new AbortController().signal,()=>{});
    assert.ok(Number.isInteger(move.x) && move.x >= 0 && move.x < size);
    assert.ok(Number.isInteger(move.y) && move.y >= 0 && move.y < size);
    assert.ok(move.x !== 3 || move.y !== 3);
  }
  engine.stop();
  assert.equal(downloads.length,2);
  assert.match(read('static/_headers').toString(), /connect-src 'none'/);
});
