import {freePlayAward,MIN_FREE_PLAY_MOVES} from './free-play.mjs';

const START_POINTS=500;
const MIN_POINTS=100;
const MAX_POINTS=1200;
const LEVELS=[
 {level:1,min:MIN_POINTS,points:420,label:'轻松陪练',description:'模仿初学棋手，陪你练习认气和吃子'},
 {level:2,min:480,points:500,label:'入门陪练',description:'模仿入门棋手，开始注意救棋和占空地'},
 {level:3,min:540,points:580,label:'基础对手',description:'模仿有些经验的棋手，更常发现打吃和救棋'},
 {level:4,min:650,points:720,label:'进阶对手',description:'模仿进阶棋手，会留意对方的反击'},
 {level:5,min:800,points:900,label:'挑战对手',description:'模仿熟练棋手，会比较吃子和逃跑的方法'},
 {level:6,min:1000,points:1100,label:'高手陪练',description:'模仿更有经验的棋手，下棋更周全'}
];

const PLAYER_TITLES=[
 {points:START_POINTS,label:'围棋新芽'},
 {points:540,label:'小小棋手'},
 {points:650,label:'棋盘巧手'},
 {points:800,label:'对弈能手'},
 {points:1000,label:'棋院之星'}
];

function titleFor(peak){
 return PLAYER_TITLES.findLast(title=>peak>=title.points);
}

function validPoints(points){
 return Number.isInteger(points)&&points>=MIN_POINTS&&points<=MAX_POINTS;
}

function levelFor(points,version=2){
 return LEVELS.findLast(level=>points>=level.min&&(version!==1||level.level<=5))||LEVELS[0];
}

export function aiLevels(){
 return LEVELS.map(({level,min,label,description})=>({level,min,label,description}));
}


// Both players keep the opening match strength until this game has finished.
export function aiPairing(rating={},version=2){
 const playerPoints=validPoints(rating.points)?rating.points:START_POINTS;
 const {level,points,label}=levelFor(playerPoints,version);
 return {version,level,label,points,player_points:playerPoints};
}

export function aiSettlement(state,profileId,currentRating){
 const match=state?.match,pairing=match?.ai_pairing;
 if(match?.mode!=='human_ai'||typeof match.id!=='string'||!match.id||![1,2].includes(pairing?.version)||
  !validPoints(pairing.player_points))return null;
 const expectedPairing=aiPairing({points:pairing.player_points},pairing.version);
 if(pairing.level!==expectedPairing.level||pairing.points!==expectedPairing.points)return null;
 const award=freePlayAward(state,profileId);
 if(award?.status!=='awarded')return null;
 const scoringVersion=match.ai_scoring_version===2||pairing.version===2?2:1;
 const change=scoreChange(pairing,award.outcome,scoringVersion);
 const result={id:match.id,size:state.size,raw_delta:change,outcome:award.outcome,
  player_points:pairing.player_points,opponent_points:pairing.points,
  level:pairing.level,confirmed_at:match.result.confirmed_at,
  ...(scoringVersion===2?{scoring_version:2}:{})};
 return applyDelta(result,currentRating?.points,currentRating?.games);
}

function scoreChange(pairing,outcome,version=2){
 const expected=1/(1+10**((pairing.points-pairing.player_points)/400));
 if(version===1)return Math.round(48*({win:1,draw:0.5,loss:0}[outcome]-expected));
 if(outcome==='draw')return 0;
 return outcome==='win'?Math.max(8,Math.min(40,Math.round(48*(1-expected)))):
  -Math.max(8,Math.min(24,Math.round(32*expected)));
}

export function aiPreview(rating,pairing=aiPairing(rating)){
 return Object.fromEntries(['win','loss','draw'].map(outcome=>{
  const settlement=applyDelta({raw_delta:scoreChange(pairing,outcome),player_points:pairing.player_points},rating.points);
  return [outcome,settlement.delta];
 }));
}

function qualification(state){
 if(state?.match?.mode!=='human_ai')return null;
 const counts={1:0,2:0};
 for(const move of state.moves||[])if(move&&!move.pass&&[1,2].includes(move.color))counts[move.color]++;
 const human=state.match.human_color;
 return {minimum_moves:MIN_FREE_PLAY_MOVES,black_moves:counts[1],white_moves:counts[2],
  human_moves:counts[human]||0,computer_moves:counts[3-human]||0,
  eligible:counts[1]>=MIN_FREE_PLAY_MOVES&&counts[2]>=MIN_FREE_PLAY_MOVES};
}

// A resumed game's opening strength sets its expected score. Its result is
// applied to the player's current total, which may include newer games.
function applyDelta(result,points,games){
 const before=validPoints(points)?points:result.player_points;
 const after=Math.max(MIN_POINTS,Math.min(MAX_POINTS,before+result.raw_delta));
 return {...result,delta:after-before,before_points:before,after_points:after,
  ...(Number.isInteger(games)&&games>=0?{sequence:games+1}:{})};
}

function receiptSequence(state,settlement){
 const receipt=state.match.ai_settlement;
 if(!Number.isInteger(receipt?.sequence)||receipt.sequence<1||!validPoints(receipt.before_points))return null;
 const expected=applyDelta(settlement,receipt.before_points,receipt.sequence-1);
 if(Object.keys(expected).some(key=>receipt[key]!==expected[key]))return null;
 return receipt.sequence;
}

export function aiRatings(completedStates,profileId,viewedMatchId=null,currentState=null){
 const unique=new Map(),conflicts=new Set();
 for(const state of completedStates||[]){
  const id=state?.match?.id;
  if(typeof id!=='string'||!id)continue;
  if(unique.has(id)&&JSON.stringify(unique.get(id))!==JSON.stringify(state))conflicts.add(id);
  else unique.set(id,state);
 }
 const eligible=[...unique].filter(([id])=>!conflicts.has(id))
  .map(([,state])=>({state,settlement:aiSettlement(state,profileId)}))
  .filter(entry=>entry.settlement)
  .sort((a,b)=>Date.parse(a.settlement.confirmed_at)-Date.parse(b.settlement.confirmed_at)||a.settlement.id.localeCompare(b.settlement.id));
 return Object.fromEntries([9,19].map(size=>{
  const entries=eligible.filter(entry=>entry.settlement.size===size)
   // The server assigns a per-size sequence while committing a confirmed
   // result. It preserves commit order when timestamps share a millisecond.
   .map((entry,index)=>({...entry,order:receiptSequence(entry.state,entry.settlement)??index+1}))
   .sort((a,b)=>a.order-b.order||Date.parse(a.settlement.confirmed_at)-Date.parse(b.settlement.confirmed_at)||a.settlement.id.localeCompare(b.settlement.id));
  let points=START_POINTS,peak=START_POINTS,matchTitle=null;
  const games=entries.map((entry,index)=>{
   // Recompute amounts from the result and opening strength, even when a
   // stored receipt supplies the order. Legacy rows use time and match ID.
   const settlement=applyDelta(entry.settlement,points,index);
   points=settlement.after_points;
   const previousPeak=peak;
   peak=Math.max(peak,points);
   if(settlement.id===viewedMatchId){
    const title=titleFor(peak);
    matchTitle={label:title.label,unlocked:previousPeak<title.points};
   }
   return settlement;
  });
  const {level,label}=levelFor(points),next=LEVELS[level];
  const nextPairing=aiPairing({points});
  const active=currentState?.size===size&&currentState.match?.mode==='human_ai'?currentState:null;
  const currentPairing=active&&!active.match.result?active.match.ai_pairing:null;
  return [size,{
   preview:aiPreview({points},currentPairing||nextPairing),next_preview:aiPreview({points},nextPairing),
   qualification:qualification(active),
   player_title:titleFor(peak).label,next_player_title:PLAYER_TITLES.find(title=>title.points>peak)??null,
   match_title:matchTitle,points,games:games.length,level,label,provisional:games.length<5,
   wins:games.filter(game=>game.outcome==='win').length,
   losses:games.filter(game=>game.outcome==='loss').length,
   draws:games.filter(game=>game.outcome==='draw').length,
   next_level_points:next?.min??null,last_match:games.at(-1)||null
  }];
 }));
}
