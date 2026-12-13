globalThis.LocalKataGo = (() => {
  const root = '/katago-v1/';
  const checksums = {
    'go-net.data':'1a8e05a4ea3fca20dab79410cbb566c760767fcdd2fa0b701cfe259a84cc8b04',
    'katago.wasm':'dc92b0dc36bbeb53ee68131811a6a07cecb59e4144d1dc51603190234900dfab',
    'katago-nosimd.wasm':'0a163b2917e88e286f03c066ba51108bfc26fdce6439f9a9dcbe6f8f73453e94'
  };
  let worker = null;
  const profiles = new Map();
  const grade = size => profiles.get(size)?.grade;
  const supported = () => !!(globalThis.Worker && globalThis.WebAssembly && globalThis.crypto?.subtle);
  const color = value => value === 1 ? 'B' : 'W';

  function positionOf(board) {
    const stones = [];
    board.baseBoard.forEach((row, vertical) => row.forEach((stone, horizontal) => {
      if (stone) stones.push([color(stone), horizontal, vertical]);
    }));
    return {
      size:board.board.length, stones, player:color(board.basePlayer), turn:color(board.toPlay),
      moves:board.moves.map(move => move.pass ? [color(move.color), -1, -1] : [color(move.color), move.x, move.y])
    };
  }

  async function asset(name, signal) {
    const path = root + name;
    let cache, cached;
    try {
      cache = await caches.open('public-katago-v1');
      cached = await cache.match(path);
    } catch {}
    const response = cached || await fetch(path, {credentials:'omit', redirect:'error', signal});
    if (!response.ok) throw Error();
    const bytes = await response.arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') !== checksums[name]) {
      await cache?.delete(path);
      throw Error();
    }
    if (!cached && cache && !signal.aborted) {
      try { await cache.put(path, new Response(bytes)); } catch {}
    }
    return bytes;
  }

  function stop() {
    worker?.terminate();
    worker = null;
  }

  function move(board, signal, report) {
    const position = positionOf(board);
    const profile = profiles.get(position.size)?.profile;
    return new Promise((resolve, reject) => {
      const download = new AbortController();
      const timer = setTimeout(fail, 60000);
      function clear() {
        clearTimeout(timer);
        signal.removeEventListener('abort', fail);
        download.abort();
      }
      function fail() {
        if (download.signal.aborted) return;
        clear();
        stop();
        reject(Error('本机陪练未能启动或计算超时，可重试或继续手动摆棋。'));
      }
      async function run() {
        if (signal.aborted) return fail();
        signal.addEventListener('abort', fail, {once:true});
        let binary, model;
        if (!worker) {
          report('正在加载本机引擎和棋力模型（约 12 MB）…');
          const simd = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]));
          const name = simd ? 'katago' : 'katago-nosimd';
          [binary, model] = await Promise.all([asset(name+'.wasm', download.signal), asset('go-net.data', download.signal)]);
          if (download.signal.aborted) return;
          worker = new Worker(root + name + '.js?v=20261213-auto-2');
        }
        report(profile?'KataGo 正在本机思考…':'正在用第一手棋测算本机速度…');
        worker.onerror = worker.onmessageerror = fail;
        worker.onmessage = ({data}) => {
          if (download.signal.aborted) return;
          if (!data?.move || !data.profile || !data.grade) return fail();
          profiles.set(position.size, {profile:data.profile, grade:data.grade});
          clear();
          worker.onmessage = worker.onerror = worker.onmessageerror = null;
          resolve(data.move);
        };
        worker.postMessage({position, profile, binary, model}, binary ? [binary, model] : []);
      }
      run().catch(fail);
    });
  }
  return {supported, move, stop, grade};
})();
