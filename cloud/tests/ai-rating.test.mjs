import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,applyAction} from '../game.mjs';
import {aiPairing,aiSettlement,aiRatings,aiPreview,aiLevels} from '../ai-rating.mjs';

const profiles=[{id:'child',name:'小孩'},{id:'parent',name:'大人'}];
const context={profiles,profileId:'child',helped:[],runs:{},catalog:[]};
const action=(state,type,extra={},aiMove)=>applyAction(state,{type,...extra},{...context,aiMove}).state;
function completed({id='match',size=9,points=500,loss=false}={}){
 let state=action(blank(),'new',{match_mode:'human_ai',size,human_color:1});
 state.match_id=state.match.id=id;
 state.match.ai_pairing=aiPairing({points},1);
 for(let x=0;x<size;x++){
  state=action(state,'play',{x,y:Math.floor(size/3)});
  state=action(state,'ai_move',{}, {x,y:size-2});
 }
 if(loss)return action(state,'resign');
 state=action(state,'pass');state=action(state,'ai_move',{}, {pass:true});
 state=action(state,'count_score');return action(state,'confirm_score');
}

test('new players start with an entry opponent separately on each board size',()=>{
 const result=aiRatings([],'child');
 for(const size of [9,19]){
  assert.equal(result[size].points,500);assert.equal(result[size].games,0);
  assert.equal(result[size].level,2);assert.equal(result[size].provisional,true);
  assert.deepEqual(aiPairing(result[size]),{version:2,level:2,label:'入门陪练',points:500,player_points:500});
 }
 assert.equal(aiPairing({points:NaN}).player_points,500);
});
test('confirmed wins raise points, two successive wins unlock a stronger opponent',()=>{
 const first=completed(),before=structuredClone(first),one=aiRatings([first],'child');
 assert.equal(aiSettlement(first,'child').delta,24);assert.equal(one[9].points,524);
 const second=completed({id:'second',points:one[9].points});
 const after=aiRatings([first,second],'child');
 assert.ok(after[9].points>=540);assert.equal(after[9].games,2);
 assert.equal(after[9].level,3);assert.equal(aiPairing(after[9]).points,580);
 assert.equal(after[19].points,500);assert.deepEqual(first,before);
});
test('losses ease the next opponent and scoring uses opening strength',()=>{
 const loss=completed({loss:true});assert.equal(aiSettlement(loss,'child').delta,-24);
 const strongLoss=completed({loss:true,points:520,id:'strong-loss'});
 const settlement=aiSettlement(strongLoss,'child');
 assert.equal(settlement.level,2);assert.ok(settlement.delta<0);
 const win=completed({points:520,id:'strong-win'});
 assert.ok(aiSettlement(win,'child').delta>0);
 const games=[loss,completed({loss:true,id:'loss2',points:476})];
 assert.ok(aiRatings(games,'child')[9].points<476);
 assert.equal(aiPairing({points:479}).level,1);
 assert.equal(aiPairing({points:480}).level,2);
 assert.equal(aiPairing({points:539}).level,2);
 assert.equal(aiPairing({points:540}).level,3);
 assert.equal(aiPairing({points:650}).level,4);
 assert.equal(aiPairing({points:800}).level,5);
 assert.equal(aiPairing(aiRatings([loss],'child')[9]).level,1);
});
test('reads, duplicate matches and independent profiles cannot settle twice',()=>{
 const state=completed(),saved=structuredClone(state);
 assert.deepEqual(aiRatings([state,state],'child'),aiRatings([state],'child'));
 assert.deepEqual(aiRatings([state],'child'),aiRatings([state],'child'));
 assert.equal(aiRatings([state],'parent')[9].games,0);
 const conflict=structuredClone(state);conflict.match.ai_pairing.player_points=510;
 assert.equal(aiRatings([state,conflict],'child')[9].games,0);
 assert.deepEqual(state,saved);
});
test('old results, short matches, unconfirmed games and invalid snapshots are excluded',()=>{
 const state=completed();
 const variants=[{mode:'lesson'},{ended:false},{demo_active:true},{moves:[]},{moves:state.moves.slice(0,10)}];
 for(const extra of variants)assert.equal(aiSettlement({...state,...extra},'child'),null);
 for(const change of [
  {ai_pairing:undefined},{mode:'two_player'},
  {ai_pairing:{...state.match.ai_pairing,version:3}},
  {ai_pairing:{...state.match.ai_pairing,points:900}},
  {ai_pairing:{...state.match.ai_pairing,player_points:-1}},
  {result:undefined},{result:{...state.match.result,confirmed_by:[]}}
 ]){
  const copy=structuredClone(state);Object.assign(copy.match,change);
  assert.equal(aiSettlement(copy,'child'),null);
 }
});
test('nineteen-line results only update the nineteen-line rating and points stay bounded',()=>{
 const state=completed({size:19});const rating=aiRatings([state],'child');
 assert.equal(rating[19].points,524);assert.equal(rating[9].points,500);
 assert.equal(aiSettlement(completed({points:100,loss:true}),'child').delta,0);
 assert.equal(aiSettlement(completed({points:1200}),'child').delta,0);
});

function datedCopy(state,id,index){
 const copy=structuredClone(state);copy.match.id=copy.match_id=id;
 copy.match.result.confirmed_at=new Date(Date.UTC(2026,0,1,0,0,index)).toISOString();
 return copy;
}
test('concurrent opening snapshots clamp each result without hidden debt or credit',()=>{
 const loss=completed({loss:true}),win=completed();
 const losses=Array.from({length:17},(_,i)=>datedCopy(loss,'loss-'+i,i));
 const floor=aiRatings(losses,'child')[9];assert.equal(floor.points,100);
 const nextWin=datedCopy(win,'next-win',17),receipt=aiSettlement(nextWin,'child',floor);
 assert.equal(receipt.raw_delta,24);assert.equal(receipt.delta,24);
 assert.equal(receipt.before_points,100);assert.equal(receipt.after_points,124);
 assert.equal(receipt.sequence,18);nextWin.match.ai_settlement=receipt;
 const afterWin=aiRatings([...losses,nextWin],'child')[9];
 assert.equal(afterWin.points,124);assert.deepEqual(afterWin.last_match,receipt);

 const wins=Array.from({length:30},(_,i)=>datedCopy(win,'win-'+i,i));
 const ceiling=aiRatings(wins,'child')[9];assert.equal(ceiling.points,1200);
 const nextLoss=datedCopy(loss,'next-loss',30);
 nextLoss.match.ai_settlement=aiSettlement(nextLoss,'child',ceiling);
 const afterLoss=aiRatings([...wins,nextLoss],'child')[9];
 assert.equal(afterLoss.points,1176);assert.equal(afterLoss.last_match.delta,-24);
 assert.equal(aiSettlement(loss,'child',{points:100,games:17}).delta,0);
 assert.equal(aiSettlement(win,'child',{points:1200,games:30}).delta,0);
});
test('validated server sequences preserve simultaneous settlements despite reversed IDs',()=>{
 const loss=completed({loss:true}),win=completed(),states=[];
 let current={points:500,games:0};
 for(let i=0;i<18;i++){
  const state=datedCopy(i===17?win:loss,'reverse-'+String(99-i),0);
  const receipt=aiSettlement(state,'child',current);state.match.ai_settlement=receipt;
  states.push(state);current={points:receipt.after_points,games:current.games+1};
 }
 const rating=aiRatings(states.reverse(),'child')[9];
 assert.equal(rating.points,124);assert.equal(rating.last_match.id,'reverse-82');
 assert.equal(rating.last_match.delta,24);assert.equal(rating.last_match.sequence,18);
 const invalid=datedCopy(win,'invalid',0);
 invalid.match.ai_settlement={...aiSettlement(invalid,'child',{points:500,games:0}),delta:10000,after_points:10500};
 assert.equal(aiRatings([invalid],'child')[9].points,524);
});

test('player titles unlock by peak score per size and match replays show their original promotion',()=>{
 const win=completed(),loss=completed({loss:true});
 const games=[];
 const milestones=new Map([[2,'小小棋手'],[7,'棋盘巧手'],[13,'对弈能手'],[21,'棋院之星']]);
 for(let i=1;i<=21;i++){
  const state=datedCopy(win,'win-'+i,i);games.push(state);
  if(milestones.has(i)){
   const row=aiRatings(games,'child',state.match.id)[9];
   assert.equal(row.player_title,milestones.get(i));
   assert.deepEqual(row.match_title,{label:row.player_title,unlocked:true});
  }
 }
 games.push(datedCopy(loss,'loss',22));
 const all=aiRatings(games,'child','win-2');
 assert.equal(all[9].player_title,'棋院之星');assert.equal(all[9].next_player_title,null);
 assert.deepEqual(all[9].match_title,{label:'小小棋手',unlocked:true});
 assert.equal(aiRatings(games,'child','loss')[9].match_title.unlocked,false);
 assert.equal(all[19].player_title,'围棋新芽');
 assert.deepEqual(all[19].next_player_title,{points:540,label:'小小棋手'});
 assert.equal(aiRatings(games,'parent')[9].player_title,'围棋新芽');
});


test('new settlements distinguish wins and losses while completed legacy records retain their amounts',()=>{
 const legacy=completed({loss:true});
 assert.equal(aiSettlement(legacy,'child').delta,-24);
 const current=structuredClone(legacy);current.match.ai_scoring_version=2;
 assert.equal(aiSettlement(current,'child').delta,-16);
 const newLoss=completed({loss:true});newLoss.match.ai_pairing=aiPairing({points:500});
 assert.equal(aiSettlement(newLoss,'child').delta,-16);
 const win=completed();win.match.ai_pairing=aiPairing({points:500});
 assert.equal(aiSettlement(win,'child').delta,24);
 const mixed=aiRatings([datedCopy(legacy,'old',0),datedCopy(newLoss,'new',1)],'child');
 assert.equal(mixed[9].points,460);
 assert.equal(mixed[9].games,2);
 assert.deepEqual(aiRatings([legacy,legacy],'child'),aiRatings([legacy],'child'));
});

test('previews use locked opening strength, current score bounds and zero for a draw',()=>{
 assert.deepEqual(aiPreview({points:500}),{win:24,loss:-16,draw:0});
 assert.ok(aiPreview({points:600},aiPairing({points:500})).win<aiPreview({points:600},aiPairing({points:650})).win);
 assert.equal(aiPreview({points:100},aiPairing({points:500})).loss,0);
 assert.equal(aiPreview({points:1200},aiPairing({points:500})).win,0);
 const state=completed();delete state.match.result;state.ended=false;state.match.ai_pairing=aiPairing({points:650});
 const row=aiRatings([],'child',state.match.id,state)[9];
 assert.deepEqual(row.preview,aiPreview({points:500},state.match.ai_pairing));
 assert.deepEqual(row.next_preview,{win:24,loss:-16,draw:0});
 assert.equal(row.qualification.eligible,true);
 assert.equal(row.qualification.human_moves,9);
 assert.equal(row.qualification.computer_moves,9);
 assert.equal(row.qualification.minimum_moves,6);
 state.moves=state.moves.slice(0,10);
 assert.equal(aiRatings([],'child',state.match.id,state)[9].qualification.eligible,false);
 assert.equal(aiRatings([],'child',state.match.id,state)[19].qualification,null);
});

test('six matching levels have separate descriptions and old strongest pairings remain valid',()=>{
 assert.equal(aiPairing({points:999}).level,5);
 assert.equal(aiPairing({points:1000}).level,6);
 assert.equal(aiPairing({points:1000},1).level,5);
 assert.equal(aiSettlement(completed({points:1100,loss:true}),'child').level,5);
 assert.equal(aiLevels().length,6);
 assert.ok(aiLevels().every(row=>row.description&&row.min));
});
