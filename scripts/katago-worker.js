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

function replyTo({size, stones, moves, player, turn}) {
  const request = {
    size, initialStones:stones, moves, initialPlayer:player, toPlay:turn,
    rules:'chinese', komi:7.5, visits:12, maxTime:2, pvLen:1
  };
  const result = JSON.parse(localEngine.ccall('kg_query', 'string', ['string'], [JSON.stringify(request)]));
  const best = result.moveInfos?.find(candidate => candidate.order === 0)?.move;
  if (result.toPlay !== turn || !result.visits || !best) throw Error();
  if (best === 'pass') return {pass:true};
  const column = 'ABCDEFGHJKLMNOPQRST'.indexOf(best[0]);
  const row = size - Number(best.slice(1));
  if (column < 0 || column >= size || !Number.isInteger(row) || row < 0 || row >= size) throw Error();
  return {x:column, y:row};
}

self.onmessage = async ({data}) => {
  try {
    if (!localEngine) localEngine = await openEngine(data.binary, data.model);
    self.postMessage({move:replyTo(data.position)});
  } catch {
    self.postMessage({error:true});
  }
};
