import {key,group,clone} from './rules.mjs';
export const FREE_PLAY_METHOD = 'family-go-free-play-v1';
export const MIN_FREE_PLAY_MOVES = 6;
const LEVEL_XP = 30;

// Chinese area counts remaining stones and empty regions bounded by one color.
export function countArea(board) {
 return areaScore(board).score;
}

function areaScore(board) {
 const size=board?.length;
 if (![9,19].includes(size) || board.some(row=>
  !Array.isArray(row)||row.length!==size||row.some(value=>![0,1,2].includes(value))
 )) throw new Error('棋盘无法数子。');
 const area={1:0,2:0},stones={1:0,2:0},territory=board.map(row=>row.map(()=>0)),seen=new Set();
 for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
  if(board[y][x]) {area[board[y][x]]++;stones[board[y][x]]++;continue;}
  const id=y*size+x;
  if(seen.has(id)) continue;
  const queue=[[x,y]],borders=new Set();seen.add(id);
  for(let i=0;i<queue.length;i++) {
   const [cx,cy]=queue[i];
   for(const [nx,ny] of [[cx-1,cy],[cx+1,cy],[cx,cy-1],[cx,cy+1]]) {
    if(nx<0||ny<0||nx>=size||ny>=size) continue;
    if(board[ny][nx]) borders.add(board[ny][nx]);
    else if(!seen.has(ny*size+nx)) {seen.add(ny*size+nx);queue.push([nx,ny]);}
   }
  }
  if(borders.size===1) {
   const owner=[...borders][0];area[owner]+=queue.length;
   for(const [cx,cy]of queue)territory[cy][cx]=owner;
  }
 }
 const komi=7.5,black=area[1],white=area[2]+komi;
 return {score:{
  method:'chinese-area-standing-v1',black_area:area[1],white_area:area[2],komi,
  black_total:black,white_total:white,
  winner:black===white?'draw':black>white?'black':'white'
 },stones,territory};
}

function stonePoints(board,points) {
 if(!Array.isArray(points))throw new Error('死子标记格式无效。');
 const found=new Set();
 for(const point of points){
  if(!Array.isArray(point)||point.length!==2||point.some(value=>!Number.isInteger(value)))throw new Error('死子坐标无效。');
  const [x,y]=point;
  if(!board[y]?.[x]||found.has(point.join(',')))throw new Error('死子标记须为互不重复的棋子。');
  found.add(point.join(','));
 }
 for(const [x,y]of points)if(!group(board,x,y).stones.every(point=>found.has(point.join(','))))throw new Error('请按整块棋标记死子。');
 return points.map(point=>[...point]).sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
}

export function scoreWithDead(board,dead,{uncertain=[],source='unavailable',adjusted=false}={}) {
 countArea(board);
 if(!['katago','unavailable'].includes(source)||typeof adjusted!=='boolean')throw new Error('数子来源无效。');
 const removed=stonePoints(board,dead),pending=stonePoints(board,uncertain);
 const ids=new Set(removed.map(point=>point.join(',')));
 if(pending.some(point=>ids.has(point.join(','))))throw new Error('死子和待核对棋子不能重叠。');
 const cleaned=clone(board),counts={1:0,2:0};
 for(const [x,y]of removed){counts[cleaned[y][x]]++;cleaned[y][x]=0;}
 const {score,stones,territory}=areaScore(cleaned);
 return {...score,dead:removed,uncertain:pending,territory,source,adjusted,
  removed_black:counts[1],removed_white:counts[2],black_stones:stones[1],white_stones:stones[2],
  black_territory:score.black_area-stones[1],white_territory:score.white_area-stones[2]};
}

export function scorePosition(board,ownership) {
 countArea(board);
 const size=board.length,valid=Array.isArray(ownership)&&ownership.length===2&&ownership.every(values=>
  Array.isArray(values)&&values.length===size*size&&values.every(value=>Number.isFinite(value)&&value>=-1&&value<=1));
 const dead=[],uncertain=[],seen=new Set();
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  if(!board[y][x]||seen.has(x+','+y))continue;
  const stones=group(board,x,y).stones,sign=board[y][x]===1?1:-1;
  for(const point of stones)seen.add(point.join(','));
  const agrees=threshold=>valid&&stones.every(([a,b])=>ownership.every(values=>values[b*size+a]*sign>=threshold));
  const opponent=valid&&stones.every(([a,b])=>ownership.every(values=>values[b*size+a]*sign<=-0.95));
  if(opponent)dead.push(...stones);
  else if(!agrees(0.8))uncertain.push(...stones);
 }
 return scoreWithDead(board,dead,{uncertain,source:valid?'katago':'unavailable'});
}

export function verifyScore(board,score) {
 try {
  if(!score||typeof score!=='object')return false;
  if(!('dead' in score)) {
   const expected=countArea(board);
   return Object.keys(expected).every(field=>score[field]===expected[field]);
  }
  const expected=scoreWithDead(board,score.dead,score);
  return Object.keys(expected).every(field=>JSON.stringify(score[field])===JSON.stringify(expected[field]));
 }catch{return false;}
}

export function scoringRequested(state) {
 const request=state.match?.score_request;
 return state.ended&&request?.version===1&&typeof request.profile_id==='string'&&Array.isArray(state.board)&&request.move_number===state.moves?.length&&
  request.passes===state.passes&&request.to_play===state.to_play&&
  request.board===key(state.board)&&
  ['black','white'].some(side=>state.match[side]?.profile_id===request.profile_id);
}

function validAreaResult(state,result) {
 try {
  const twoPasses=state.passes>=2&&state.moves?.at(-1)?.pass&&state.moves?.at(-2)?.pass;
  if(!result.score||!twoPasses&&!scoringRequested(state))return false;
  return verifyScore(state.board,result.score)&&result.winner===result.score.winner;
 } catch {return false;}
}

export function freePlayAward(state, profileId) {
 const match = state?.match;
 if (typeof profileId!=='string' || state?.mode!=='free' || !match ||
  ![match.black?.profile_id,match.white?.profile_id].includes(profileId)) return null;
 const award = {id:match.id,status:'ineligible',points:0,outcome:null,reason:''};
 if (!match.result) {
  const pending=match.result_proposal||match.score_proposal;
  return {
   ...award,status:pending?'awaiting_confirmation':'playing',
   reason:match.result_proposal?'等待另一位参与者确认结果。':
    match.score_proposal?'请复核数子并确认结果。':'完成对局并确认结果后结算。'
  };
 }
 if (!state.ended || state.demo_active || state.match_id!==match.id ||
  ![9,19].includes(state.size) || !Array.isArray(state.initial_board) ||
  state.initial_board.length!==state.size || state.initial_board.some(row=>
   !Array.isArray(row)||row.length!==state.size||row.some(value=>value!==0)
  )) return {...award,reason:'这局缺少可核对的完整自由对局记录。'};
 const result = match.result;
 const humanIds = ['black','white'].filter(side=>match[side]?.type==='human').map(side=>match[side].profile_id);
 const confirmed = result.confirmed_by;
 if (!['black','white','draw'].includes(result.winner) ||
  !Number.isFinite(Date.parse(result.confirmed_at)) || !Array.isArray(confirmed) ||
  new Set(confirmed).size!==confirmed.length || confirmed.some(id=>!humanIds.includes(id))
 ) return {...award,reason:'对局结果缺少有效确认。'};
 if (result.reason==='area_confirmed'&&!validAreaResult(state,result)) return {...award,reason:'数子结果与最终棋盘不一致。'};
 if (match.mode === 'two_player') {
  const resignedSide=result.winner==='black'?'white':result.winner==='white'?'black':null;
  const resigned=result.reason==='resign'&&resignedSide&&confirmed.length===1&&confirmed[0]===match[resignedSide].profile_id;
  const agreed=['both_confirmed','area_confirmed'].includes(result.reason)&&confirmed.length===2;
  if (humanIds.length!==2 || new Set(humanIds).size!==2 || !resigned&&!agreed) return {...award,reason:'结果需要本人明确认输或双方确认。'};
 } else if (match.mode === 'human_ai') {
  const humanSide = match.human_color===1?'black':match.human_color===2?'white':null;
  const aiSide=humanSide==='black'?'white':'black';
  if (!humanSide || humanIds.length!==1 || match[humanSide]?.profile_id!==profileId ||
   match[aiSide]?.type!=='ai' || !['resign','area_confirmed'].includes(result.reason) ||
   result.reason==='resign'&&result.winner!==aiSide ||
   confirmed.length!==1 || confirmed[0]!==profileId
  ) return {...award,reason:'人机结果需要本人认输或确认服务端数子。'};
 } else return {...award,reason:'此模式没有自由对局积分。'};
 const counts = {1:0,2:0};
 if (!Array.isArray(state.moves)) return {...award,reason:'这局缺少落子记录。'};
 for (const [index,move] of state.moves.entries()) {
  if (!move || move.color!==1+index%2 || typeof move.pass!=='boolean' ||
   !move.pass&&(!Number.isInteger(move.x)||!Number.isInteger(move.y)||
    move.x<0||move.y<0||move.x>=state.size||move.y>=state.size)
  ) return {...award,reason:'这局落子记录无法核对。'};
  if (!move.pass) counts[move.color]++;
 }
 if (counts[1]<MIN_FREE_PLAY_MOVES || counts[2]<MIN_FREE_PLAY_MOVES) return {...award,reason:'双方各落子6手后完成的对局才积累自由积分，停一手不计入。'};
 const side = match.black.profile_id===profileId?'black':'white';
 const outcome = result.winner==='draw'?'draw':result.winner===side?'win':'loss';
 const points = {win:13,draw:11,loss:10}[outcome];
 return {...award,status:'awarded',points,outcome,reason:`本局已确认，获得${points}自由积分。`};
}

export function freePlayFor(states, {profileId, currentState=null}={}) {
 const unique = new Map();
 const conflicts = new Set();
 for (const state of states) {
  const id=state?.match?.id;
  if (typeof id!=='string' || !id) continue;
  if (unique.has(id) && JSON.stringify(unique.get(id))!==JSON.stringify(state)) conflicts.add(id);
  else unique.set(id,state);
 }
 const awards=[...unique].filter(([id])=>!conflicts.has(id))
  .map(([,state])=>freePlayAward(state,profileId)).filter(award=>award?.status==='awarded');
 const xp=awards.reduce((sum,award)=>sum+award.points,0);
 const current=freePlayAward(currentState,profileId);
 if (current?.status==='awarded' && !awards.some(award=>award.id===current.id&&award.points===current.points)) {
  Object.assign(current,{status:'ineligible',points:0,reason:'这局尚未保存为唯一确认结果。'});
 }
 return {
  method:FREE_PLAY_METHOD,xp,level:1+Math.floor(xp/LEVEL_XP),
  level_xp:xp%LEVEL_XP,next_level_xp:LEVEL_XP,xp_to_next:LEVEL_XP-xp%LEVEL_XP,
  settled_matches:awards.length,wins:awards.filter(award=>award.outcome==='win').length,
  draws:awards.filter(award=>award.outcome==='draw').length,
  losses:awards.filter(award=>award.outcome==='loss').length,current_match:current,
  note:'自由等级记录完整对局积累，正式围棋段位需另行评定。'
 };
}
