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

function replyTo({size, stones, moves, player, turn, bounds}, profile, cold) {
  const request = {
    size, initialStones:stones, moves, initialPlayer:player, toPlay:turn,
    rules:'chinese', komi:7.5, pvLen:1, policy:!!bounds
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
  if (bounds) {
    const [[left,right],[top,bottom]] = bounds;
    const inside = ({x,y}) => x>=left && x<=right && y>=top && y<=bottom;
    let move = result.moveInfos.slice().sort((first,second)=>first.order-second.order)
      .map(candidate=>parseMove(candidate.move,size)).find(inside);
    // A short full-board search can spend every visit outside the puzzle.
    // The same network also scores every legal point (-1 marks illegal moves).
    if (!move && result.policy?.length === size*size+1) {
      let highest = -1;
      for (let index=0; index<size*size; index++) {
        const weight = result.policy[index];
        const point = {x:index%size, y:Math.floor(index/size)};
        if (Number.isFinite(weight) && weight>=0 && weight<=1 && weight>highest && inside(point)) {
          highest = weight;
          move = point;
        }
      }
      if (!move && result.policy.at(-1)>=0) move = {pass:true};
    }
    if (!move) throw Error();
    return {move,profile:next,grade:levels[next.level]};
  }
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

function analyzePosition({size, stones, moves, player, turn}) {
  const query = {size,initialStones:stones,moves,initialPlayer:player,toPlay:turn,
    rules:'chinese',komi:7.5,slot:1,visits:256,maxTime:8,pvLen:12,ownership:true,continue:false};
  const result = JSON.parse(localEngine.ccall('kg_query','string',['string'],[JSON.stringify(query)]));
  if (result.toPlay !== turn || !(result.visits >= 4) || !result.moveInfos?.length ||
      result.ownership?.length !== size*size) throw Error();
  const black = turn === 'B';
  return {
    visits:result.visits,
    moves:result.moveInfos.slice().sort((left,right)=>left.order-right.order).slice(0,3)
      .map(({move,winrate,scoreLead,pv})=>({move,pv,winrate:black?winrate:1-winrate,scoreLead:black?scoreLead:-scoreLead})),
    ownership:result.ownership.map(value=>black?value:-value)
  };
}

function humanPolicy({size, stones, moves, player, turn}) {
  const query = {size,initialStones:stones,moves,initialPlayer:player,toPlay:turn,
    rules:'chinese',komi:7.5,visits:1,policy:true,continue:false};
  const result = JSON.parse(localEngine.ccall('kg_query','string',['string'],[JSON.stringify(query)]));
  if (result.toPlay !== turn || result.policy?.length !== size*size+1 ||
      !result.policy.every(value=>Number.isFinite(value) && (value===-1 || value>=0 && value<=1))) throw Error();
  return result.policy;
}

self.onmessage = async ({data}) => {
  try {
    const cold = !localEngine;
    if (cold) localEngine = await openEngine(data.binary, data.model);
    if (data.task === 'human') {
      const policy = humanPolicy(data.position);
      if (cold) localEngine.FS.unlink('/model.bin.gz');
      return self.postMessage({policy});
    }
    if (data.task === 'analysis') return self.postMessage({analysis:analyzePosition(data.position)});
    self.postMessage(replyTo(data.position, data.profile, cold));
  } catch {
    self.postMessage({error:localEngine?'query':'init'});
  }
};
