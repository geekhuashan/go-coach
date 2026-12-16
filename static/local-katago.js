globalThis.LocalKataGo = (() => {
  const root = '/katago-v1/';
  const checksums = {
    'go-net.data':'1a8e05a4ea3fca20dab79410cbb566c760767fcdd2fa0b701cfe259a84cc8b04',
    'katago.wasm':'dc92b0dc36bbeb53ee68131811a6a07cecb59e4144d1dc51603190234900dfab',
    'katago-nosimd.wasm':'0a163b2917e88e286f03c066ba51108bfc26fdce6439f9a9dcbe6f8f73453e94'
  };
  let worker = null, workerKey = '', cancelActive = null;
  const profiles = new Map();
  const grade = size => profiles.get(size)?.grade;
  const supported = () => !!(globalThis.Worker && globalThis.WebAssembly && globalThis.crypto?.subtle);
  const color = value => value === 1 ? 'B' : 'W';

  function positionOf(board) {
    const stones = [];
    board.baseBoard.forEach((row, vertical) => row.forEach((stone, horizontal) => {
      if (stone) stones.push([color(stone), horizontal, vertical]);
    }));
    const localFight = board.local && !board.free && stones.length>0;
    const points = localFight ? [...stones,...board.board.flatMap((row,vertical)=>
      row.flatMap((stone,horizontal)=>stone?[[color(stone),horizontal,vertical]]:[]))] : [];
    const bounds = localFight ? [1,2].map(axis=>{
      const values = points.map(point=>point[axis]);
      return [Math.min(...values)-2,Math.max(...values)+2];
    }) : null;
    return {
      size:board.board.length, stones, player:color(board.basePlayer), turn:color(board.toPlay),
      bounds,
      moves:board.moves.map(move => move.pass ? [color(move.color), -1, -1] : [color(move.color), move.x, move.y])
    };
  }

  async function asset(name, signal, part, refresh=false) {
    const path = part ? '/human-v1/'+name : root + name;
    const expected = part?.sha256 || checksums[name];
    const key = part ? path+'?sha256='+expected : path;
    let cache, cached;
    try {
      cache = await caches.open('public-katago-v1');
      if (!refresh) cached = await cache.match(key);
    } catch {}
    const response = cached || await fetch(path, {credentials:part?'same-origin':'omit', redirect:'error', signal, cache:refresh?'reload':'default'});
    if (!response.ok) throw Error();
    const bytes = await response.arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') !== expected) {
      try { await cache?.delete(key); } catch {}
      if (cached && !signal.aborted) return asset(name,signal,part,true);
      throw Error();
    }
    if (!cached && cache && !signal.aborted) {
      try { await cache.put(key, new Response(bytes)); } catch {}
    }
    return bytes;
  }

  function stop() {
    cancelActive?.();
    worker?.terminate();
    worker = null;
    workerKey = '';
  }

  async function humanModel(key, signal, report) {
    const response = await fetch('/human-v1/manifest.json',{signal,redirect:'error'});
    if (!response.ok) throw Error();
    const manifest = await response.json();
    const head = manifest.heads[key];
    if (manifest.parts.length!==5 || head.name!==`rank-${key}.data` ||
        manifest.parts.some((part,index)=>part.name!==`body-${index}.data`)) throw Error();
    const parts = [head,...manifest.parts];
    const total = parts.reduce((count,part)=>count+part.bytes,0);
    if (!Number.isInteger(total) || total<90000000 || total>105000000) throw Error();
    const model = new Uint8Array(total+8);
    let offset = 0;
    for (const part of parts) {
      const bytes = await asset(part.name,signal,part);
      if (bytes.byteLength!==part.bytes || signal.aborted) throw Error();
      model.set(new Uint8Array(bytes),offset);
      offset += part.bytes;
      report(`正在加载本机真人陪练 · ${Math.round(100*offset/total)}%`);
    }
    const footer = new DataView(model.buffer,total);
    footer.setUint32(0,head.crc,true);
    footer.setUint32(4,head.length,true);
    return model.buffer;
  }

  function compute(board, signal, report, task, level) {
    if (signal.aborted) return Promise.reject(Error('本机计算已取消。'));
    const position = positionOf(board);
    const profile = profiles.get(position.size)?.profile;
    const human = task==='human';
    const key = human ? `${position.size}-${level}` : 'b10';
    if (workerKey!==key || cancelActive) stop();
    return new Promise((resolve, reject) => {
      const download = new AbortController();
      let stage = worker ? '计算' : '加载模型';
      const timeout = () => fail('超时');
      let timer = setTimeout(timeout, worker ? 20000 : human ? 90000 : 45000);
      cancelActive = fail;
      function clear() {
        if (cancelActive===fail) cancelActive = null;
        clearTimeout(timer);
        signal.removeEventListener('abort', fail);
        download.abort();
      }
      function fail(reason) {
        if (download.signal.aborted) return;
        clear();
        stop();
        const issue = reason==='超时' ? '超时' : '失败';
        reject(Error(`本机陪练${stage}${issue}。可重试或继续手动摆棋。`));
      }
      async function run() {
        if (signal.aborted) return fail();
        signal.addEventListener('abort', fail, {once:true});
        let binary, model;
        if (!worker) {
          report(human?'首次加载真人模型约 98 MB，建议使用 Wi-Fi。':'正在加载本机引擎和棋力模型（约 12 MB）…');
          const simd = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]));
          const name = simd ? 'katago' : 'katago-nosimd';
          [binary, model] = await Promise.all([asset(name+'.wasm', download.signal),
            human ? humanModel(key,download.signal,report) : asset('go-net.data', download.signal)]);
          if (download.signal.aborted) return;
          clearTimeout(timer);
          stage = '启动引擎';
          timer = setTimeout(timeout,20000);
          worker = new Worker(root + name + '.js?v=20261216-guide-1');
          workerKey = key;
        }
        report(human?'本机真人陪练正在思考…':task==='analysis'?'本机正在分析候选点和变化…':profile?'KataGo 正在本机思考…':'正在用第一手棋测算本机速度…');
        worker.onerror = worker.onmessageerror = fail;
        worker.onmessage = ({data}) => {
          if (download.signal.aborted) return;
          if (data?.error==='query') stage = '计算';
          const result = human ? data?.policy : task==='analysis' ? data?.analysis : data?.move;
          if (!result) return fail();
          if (task==='move') {
            if (!data.profile || !data.grade) return fail();
            profiles.set(position.size, {profile:data.profile, grade:data.grade});
          }
          clear();
          worker.onmessage = worker.onerror = worker.onmessageerror = null;
          resolve(result);
        };
        worker.postMessage({position, profile, binary, model, task}, binary ? [binary, model] : []);
      }
      run().catch(fail);
    });
  }
  const move = (board,signal,report)=>compute(board,signal,report,'move');
  const analyze = (board,signal,report)=>compute(board,signal,report,'analysis');

  async function humanMove(board,level,signal,report) {
    if (!Number.isInteger(level) || level<1 || level>6) throw Error('无效陪练档位');
    const size = board.board.length;
    const policy = await compute(board,signal,report,'human',level);
    if (board.moves.at(-1)?.pass || policy.at(-1)===Math.max(...policy)) {
      const check = await move(board,signal,report);
      if (check.pass) return check;
    }
    const weights = policy.slice(0,-1).map((weight,index)=>
      board.board[Math.floor(index/size)][index%size] ? 0 : Math.max(0,weight));
    let target = Math.random()*weights.reduce((total,weight)=>total+weight,0);
    for (const [index,weight] of weights.entries()) {
      target -= weight;
      if (target<0) return {x:index%size,y:Math.floor(index/size)};
    }
    throw Error('本机未找到合法应手。');
  }
  return {supported, move, analyze, humanMove, stop, grade};
})();
