let localEngine;
async function openEngine(binary, model) {
  const compiled = await WebAssembly.compile(binary);
  const engine = await KataGoModule({
    instantiateWasm(imports, ready) {
      ready(new WebAssembly.Instance(compiled, imports));
    }
  });
  engine.FS.writeFile('/model.bin.gz', new Uint8Array(model));
  if (!engine.ccall('kg_init', 'number', ['string'], ['/model.bin.gz'])) throw Error();
  return engine;
}

const levels = [
  {name:'节能', visits:4},
  {name:'标准', visits:12},
  {name:'增强', visits:32},
  {name:'高性能', visits:64}
];

function initialLevel(msPerVisit) {
  if (!(msPerVisit > 0)) return 0;
  if (msPerVisit <= 10) return 3;
  if (msPerVisit <= 22) return 2;
  if (msPerVisit <= 60) return 1;
  return 0;
}

function adjustLevel({level, fast}, elapsed, visits, warming) {
  const target = levels[level].visits;
  const measured = visits - (warming ? 1 : 0);
  if (visits < target || elapsed > 1100) {
    return {level:Math.max(0, Math.min(level-1, initialLevel(elapsed/measured))), fast:0};
  }
  const higher = levels[level+1];
  if (!higher || !(elapsed > 0) || elapsed * higher.visits > 500 * measured) return {level, fast:0};
  return fast >= 2 ? {level:level+1, fast:0} : {level, fast:fast+1};
}

function replyTo({size, stones, moves, player, turn}, profile, cold) {
  const request = {
    size, initialStones:stones, moves, initialPlayer:player, toPlay:turn,
    rules:'chinese', komi:7.5, pvLen:1
  };
  function search(visits, resume, maxTime=2) {
    const query = JSON.stringify({...request, visits, continue:resume, maxTime});
    const result = JSON.parse(localEngine.ccall('kg_query', 'string', ['string'], [query]));
    if (result.toPlay !== turn || !Number.isInteger(result.visits) || result.visits < 1) throw Error();
    return result;
  }
  const warming = cold || !profile;
  if (warming) search(1, false);
  const start = performance.now();
  let result;
  if (!profile) {
    result = search(4, true);
    const elapsed = performance.now() - start;
    const level = result.visits === 4 ? initialLevel(elapsed/3) : 0;
    profile = {level, fast:0};
    if (level > 0) result = search(levels[level].visits, true, (2000-elapsed)/1000);
  } else {
    result = search(levels[profile.level].visits, warming);
  }
  const next = adjustLevel(profile, performance.now()-start, result.visits, warming);
  const best = result.moveInfos?.find(candidate => candidate.order === 0)?.move;
  if (!best) throw Error();
  return {move:parseMove(best, size), profile:next, grade:levels[next.level]};
}

function parseMove(best, size) {
  if (best === 'pass') return {pass:true};
  const column = 'ABCDEFGHJKLMNOPQRST'.indexOf(best[0]);
  const row = size - Number(best.slice(1));
  if (column < 0 || column >= size || !Number.isInteger(row) || row < 0 || row >= size) throw Error();
  return {x:column, y:row};
}

self.onmessage = async ({data}) => {
  try {
    const cold = !localEngine;
    if (cold) localEngine = await openEngine(data.binary, data.model);
    self.postMessage(replyTo(data.position, data.profile, cold));
  } catch {
    self.postMessage({error:true});
  }
};
