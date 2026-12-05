import {group,key,neighbors,play} from './rules.mjs';

const ENGINE_SHARE=[0,0,0.18,0.5,0.7,0.9,1];

// Stable sampling keeps retries of the same turn consistent.
function sample(state,salt){
 const text=`${state.match?.id||state.match_id||''}:${key(state.board)}:${state.to_play}:${salt}`;
 let value=2166136261;
 for(const character of text)value=Math.imul(value^character.charCodeAt(0),16777619);
 return (value>>>0)/4294967296;
}

function boardGroups(board){
 const groups=[],seen=new Set();
 for(let y=0;y<board.length;y++)for(let x=0;x<board.length;x++){
  if(!board[y][x]||seen.has(`${x},${y}`))continue;
  const found=group(board,x,y);
  for(const point of found.stones)seen.add(point.join(','));
  groups.push({...found,color:board[y][x]});
 }
 return groups;
}

function settledTerritory(board){
 const occupied=board.flat().filter(Boolean),colors=new Set(occupied);
 const area=board.length*board.length,developed=occupied.length>=area*0.3;
 const seen=new Set(),territory=new Set();
 for(let y=0;y<board.length;y++)for(let x=0;x<board.length;x++){
  if(board[y][x]||seen.has(`${x},${y}`))continue;
  const pending=[[x,y]],points=[],boundary=new Set();seen.add(`${x},${y}`);
  while(pending.length){
   const point=pending.pop();points.push(point);
   for(const [a,b]of neighbors(board,...point)){
    if(board[b][a])boundary.add(board[b][a]);
    else if(!seen.has(`${a},${b}`)){seen.add(`${a},${b}`);pending.push([a,b]);}
   }
  }
  if(boundary.size===1&&(points.length<=6||developed&&colors.size===2&&points.length<=area*0.35))for(const point of points)territory.add(point.join(','));
 }
 return territory;
}

function localMove(state,level){
 const board=state.board,color=state.to_play,size=board.length;
 const seen=[key(board),...(state.initial_board?[key(state.initial_board)]:[]),...(state.history||[]).map(frame=>key(frame.board))];
 const groups=boardGroups(board),territory=settledTerritory(board),candidates=[];
 const stones=groups.flatMap(item=>item.stones),last=state.moves?.findLast(move=>!move.pass);
 const noticeTactics=sample(state,'notice')<[0,0.6,0.82,0.95,1,1,1][level];
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  if(board[y][x])continue;
  let result;
  try{result=play(board,x,y,color,seen);}catch{continue;}
  const own=group(result.board,x,y);
  if(!result.captured&&(own.liberties.length<2||territory.has(`${x},${y}`)))continue;
  const adjacent=neighbors(board,x,y);
  // Preserve an enclosed eye even when filling it would be legal.
  if(!result.captured&&adjacent.every(([a,b])=>board[b][a]===color))continue;
  const saved=groups.filter(item=>item.color===color&&item.liberties.length===1&&item.liberties[0][0]===x&&item.liberties[0][1]===y)
   .reduce((total,item)=>total+(own.liberties.length>=2?item.stones.length:0),0);
  const threatened=groups.filter(item=>item.color!==color&&item.liberties.length===2&&item.liberties.some(point=>point[0]===x&&point[1]===y))
   .filter(item=>result.board[item.stones[0][1]][item.stones[0][0]]&&group(result.board,...item.stones[0]).liberties.length===1).length;
  const nearest=stones.length?Math.min(...stones.map(([a,b])=>Math.abs(a-x)+Math.abs(b-y))):size;
  const edge=Math.min(x,y,size-1-x,size-1-y);
  const distance=last?Math.abs(last.x-x)+Math.abs(last.y-y):size;
  const development=nearest>=2&&nearest<=4?3:nearest===1?1:0;
  const edgeScore=edge===0?-2:edge<=3?1.5:0.5;
  const response=distance>=1&&distance<=4?1:0;
  const tactics=noticeTactics?result.captured*6+saved*5+threatened*2:0;
  candidates.push({x,y,board:result.board,score:tactics+development+edgeScore+response,forcing:result.captured>0||saved>0});
 }
 if(!candidates.length)return {pass:true};
 const occupied=stones.length,late=occupied>=size*size*0.55||(state.moves?.length||0)>=size*size;
 if(state.passes>=1&&late&&!candidates.some(candidate=>candidate.forcing))return {pass:true};
 const urgent=noticeTactics?candidates.filter(candidate=>candidate.forcing):[];
 const considered=urgent.length?urgent:candidates;
 considered.sort((a,b)=>b.score-a.score||a.y-b.y||a.x-b.x);
 // Stronger local fallbacks inspect more plausible replies. Restrict the
 // reply points to endangered groups so a 19-line turn stays bounded.
 if(level>=4){
  const limit=[0,0,0,0,4,8,12][level];
  considered.splice(limit);
  for(const candidate of considered){
   const replies=new Map();
   const afterGroups=boardGroups(candidate.board);
   for(const item of afterGroups){
    if(item.liberties.length>2)continue;
    for(const point of item.liberties)replies.set(point.join(','),point);
   }
   let worst=0;
   for(const [x,y]of replies.values()){
    let reply;
    try{reply=play(candidate.board,x,y,3-color,[...seen,key(candidate.board)]);}catch{continue;}
    const escaped=afterGroups.filter(item=>item.color!==color&&item.liberties.length===1&&
      item.liberties[0][0]===x&&item.liberties[0][1]===y)
     .reduce((total,item)=>total+item.stones.length,0);
    const adjacentDanger=group(reply.board,x,y).liberties.length<2?0:escaped;
    worst=Math.max(worst,reply.captured*6+adjacentDanger*2);
   }
   candidate.score-=worst;
  }
  considered.sort((a,b)=>b.score-a.score||a.y-b.y||a.x-b.x);
 }
 const best=considered[0].score,tolerance=[0,4,2.5,1.5,0.8,0.3,0][level];
 const choices=considered.filter(candidate=>candidate.score>=best-tolerance);
 const chosen=choices[Math.floor(sample(state,'choice')*choices.length)];
 return {x:chosen.x,y:chosen.y};
}

/** The pairing is fixed when the match begins. It never reacts to who is ahead. */
export async function adaptiveMove(state,pairing,engineMove){
 const requested=Number(pairing?.level),level=Number.isFinite(requested)?Math.max(1,Math.min(6,Math.round(requested))):1;
 const useEngine=sample(state,'engine')<ENGINE_SHARE[level];
 if(useEngine){
  try{
   const result=await engineMove();
   if(result?.pass)return {...result,opponent_level:level};
   play(state.board,result?.x,result?.y,state.to_play,[key(state.board),...(state.initial_board?[key(state.initial_board)]:[]),...(state.history||[]).map(frame=>key(frame.board))]);
   return {...result,opponent_level:level};
  }catch{
   // An unavailable engine or illegal stale reply still gets a legal local move.
  }
 }
 return {...localMove(state,level),engine_backend:'adaptive',opponent_level:level};
}
