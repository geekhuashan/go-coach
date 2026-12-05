import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,applyAction} from '../game.mjs';
import {countArea,freePlayAward,freePlayFor,scorePosition,scoreWithDead,verifyScore} from '../free-play.mjs';

const profiles=[{id:'parent',name:'大人'},{id:'child',name:'小孩'}];
const context=(profileId='parent',extra={})=>({profileId,profiles,helped:[],runs:{},catalog:[],...extra});
const action=(state,type,extra={},profileId='parent')=>applyAction(state,{type,...extra},context(profileId)).state;
function completed(winner='black',id='one') {
 let state=action(blank(),'new',{match_mode:'two_player'});
 state.match.id=state.match_id=id;
 for(let i=0;i<6;i++) {
  state=action(state,'play',{x:i,y:0});
  state=action(state,'play',{x:i,y:8});
 }
 state=action(state,'propose_result',{winner});
 return action(state,'confirm_result',{},'child');
}

test('confirmed outcomes use final six moves each and 30 points per growth level',()=>{
 const win=completed('black','win'),draw=completed('draw','draw'),loss=completed('white','loss');
 assert.equal(freePlayAward(win,'parent').points,13);
 assert.equal(freePlayAward(draw,'parent').points,11);
 assert.equal(freePlayAward(loss,'parent').points,10);
 const growth=freePlayFor([win,draw,loss],{profileId:'parent',currentState:loss});
 assert.equal(growth.xp,34);assert.equal(growth.level,2);assert.equal(growth.level_xp,4);assert.equal(growth.xp_to_next,26);
 assert.deepEqual([growth.wins,growth.draws,growth.losses],[1,1,1]);
 assert.equal(growth.current_match.points,10);assert.equal(growth.settled_matches,3);
});
test('legacy complete records, repeated reads and identical duplicates share one settlement',()=>{
 const state=completed(),before=structuredClone(state);
 const options={profileId:'parent',currentState:state};
 assert.deepEqual(freePlayFor([state,state],options),freePlayFor([state],options));
 assert.equal(freePlayFor([state],options).xp,13);assert.deepEqual(state,before);
 const conflicting=structuredClone(state);conflicting.match.result.winner='white';
 assert.equal(freePlayFor([state,conflicting],options).xp,0);
 assert.equal(freePlayFor([],{profileId:'parent',currentState:state}).current_match.status,'ineligible');
 assert.equal(freePlayAward(state,'outsider'),null);
});
test('short, pass-only, incomplete, contradictory and teaching records never earn',()=>{
 const complete=completed();
 const variants=[{mode:'lesson'},{ended:false},{initial_board:[[1]]},{moves:complete.moves.slice(0,10)},{moves:complete.moves.map(m=>({color:m.color,pass:true}))}];
 for(const extra of variants)assert.notEqual(freePlayAward({...complete,...extra},'parent')?.status,'awarded');
 for(const extra of [{confirmed_by:['parent']},{confirmed_by:['parent','parent']},{confirmed_by:['parent','outsider']},{confirmed_at:'unknown'}]){
  const state=structuredClone(complete);Object.assign(state.match.result,extra);assert.equal(freePlayAward(state,'parent').points,0);
 }
});
test('resignation is immediate and only the losing human can supply that evidence',()=>{
 let state=completed();delete state.match.result;state.ended=false;
 state=action(state,'resign');assert.equal(state.match.result.winner,'white');
 assert.equal(freePlayAward(state,'parent').points,10);assert.equal(freePlayAward(state,'child').points,13);
 state.match.result.confirmed_by=['child'];assert.equal(freePlayAward(state,'parent').points,0);
});
test('undo retains only final surviving moves, and confirmed games cannot be replayed for points',()=>{
 let state=completed();delete state.match.result;state.ended=false;
 state=action(state,'undo');state=action(state,'play',{x:5,y:8});
 state=action(state,'propose_result',{winner:'black'});state=action(state,'confirm_result',{},'child');
 assert.equal(freePlayAward(state,'parent').points,13);
 assert.throws(()=>action(state,'undo'));assert.throws(()=>action(state,'resign'));
 const resumed=applyAction(blank(),{type:'resume_match'},context('parent',{resumeState:state})).state;
 assert.equal(freePlayFor([resumed],{profileId:'parent'}).xp,13);
});
test('standing-stone area respects edge territory, shared empty points, neutral board and komi',()=>{
 const empty=blank().board;assert.deepEqual(countArea(empty),{method:'chinese-area-standing-v1',black_area:0,white_area:0,komi:7.5,black_total:0,white_total:7.5,winner:'white'});
 const board=blank().board;board[0][1]=board[1][0]=1;board[8][8]=2;
 const score=countArea(board);assert.equal(score.black_area,3);assert.equal(score.white_area,1);assert.equal(score.white_total,8.5);
 board[0][0]=2;assert.equal(countArea(board).white_area,2);
 assert.throws(()=>countArea([[0]]));
});
test('human-AI ending previews server area, allows continued review, and confirms its actual result',()=>{
 let state=action(blank(),'new',{match_mode:'human_ai',human_color:1});
 for(let i=0;i<6;i++) {
  state=action(state,'play',{x:i,y:0});
  state=applyAction(state,{type:'ai_move'},context('parent',{aiMove:{x:i,y:8}})).state;
 }
 const early=action(state,'count_score');assert.equal(early.ended,true);assert.equal(early.moves.length,state.moves.length);
 assert.equal(action(early,'continue_match').passes,0);
 state=action(state,'pass');state=applyAction(state,{type:'ai_move'},context('parent',{aiMove:{pass:true}})).state;
 assert.equal(state.match.result,undefined);state=action(state,'count_score');
 assert.equal(state.match.score_proposal.white_total,13.5);assert.equal(state.match.result,undefined);
 const preview=structuredClone(state);preview.match.score_proposal.winner='black';assert.throws(()=>action(preview,'confirm_score'));
 state=action(state,'continue_match');assert.equal(state.ended,false);assert.equal(state.match.score_proposal,undefined);assert.throws(()=>action(state,'confirm_score'));
 state=action(state,'pass');state=applyAction(state,{type:'ai_move'},context('parent',{aiMove:{pass:true}})).state;
 state=action(state,'count_score');state=action(state,'confirm_score',{winner:'black'});
 assert.equal(state.match.result.winner,'white');assert.equal(state.match.result.reason,'area_confirmed');
 assert.equal(freePlayAward(state,'parent').points,10);assert.throws(()=>action(state,'continue_match'));
 state.match.result.score.komi=0;assert.equal(freePlayAward(state,'parent').points,0);
});
test('computed two-player result still requires a second participant and play clears pending score',()=>{
 let state=completed();delete state.match.result;state.ended=false;
 state=action(state,'pass');state=action(state,'pass');state=action(state,'count_score');
 assert.throws(()=>action(state,'confirm_result'));assert.throws(()=>action(state,'confirm_score'));
 const agreed=action(state,'confirm_result',{},'child');assert.equal(agreed.match.result.reason,'area_confirmed');
 assert.equal(freePlayAward(agreed,'parent').points,10);
 state=action(state,'continue_match');state=action(state,'play',{x:7,y:0});assert.equal(state.match.result_proposal,undefined);assert.equal(state.match.score_proposal,undefined);
});

test('explicit finish preserves actual moves and whose turn it is, supports resume and awards only after confirmation',()=>{
 let state=completed();delete state.match.result;state.ended=false;
 state=action(state,'pass');
 const before=structuredClone(state);
 state=action(state,'count_score');
 assert.equal(state.ended,true);assert.deepEqual(state.moves,before.moves);
 assert.equal(state.to_play,before.to_play);assert.equal(state.passes,1);
 assert.equal(freePlayAward(state,'parent').status,'awaiting_confirmation');
 assert.throws(()=>action(state,'play',{x:7,y:7}));
 const repeated=action(state,'count_score',{},'child');
 assert.deepEqual(repeated.match.result_proposal.confirmed_by,['parent']);
 const resumed=action(repeated,'continue_match',{},'child');
 assert.equal(resumed.passes,1);assert.equal(resumed.to_play,before.to_play);
 assert.deepEqual(resumed.moves,before.moves);assert.equal(resumed.match.score_request,undefined);
 assert.throws(()=>action(resumed,'confirm_result',{},'child'));
 state=action(resumed,'count_score');
 const confirmed=action(state,'confirm_result',{},'child');
 assert.equal(freePlayAward(confirmed,'parent').status,'awarded');
 const tampered=structuredClone(confirmed);tampered.match.score_request.move_number--;
 assert.equal(freePlayAward(tampered,'parent').points,0);
 const legacy=structuredClone(confirmed);delete legacy.match.score_request;
 assert.equal(freePlayAward(legacy,'parent').points,0);
 assert.equal(freePlayFor([confirmed,confirmed],{profileId:'parent'}).settled_matches,1);
});
test('human-AI explicit finish confirms without fabricated pass moves and leaves short games unawarded',()=>{
 let state=action(blank(),'new',{match_mode:'human_ai',human_color:1});
 for(let i=0;i<6;i++){
  state=action(state,'play',{x:i,y:0});
  state=applyAction(state,{type:'ai_move'},context('parent',{aiMove:{x:i,y:8}})).state;
 }
 const before=structuredClone(state);
 state=action(state,'count_score');state=action(state,'confirm_score');
 assert.deepEqual(state.moves,before.moves);assert.equal(state.passes,0);
 assert.equal(freePlayAward(state,'parent').status,'awarded');
 const zero=action(blank(),'new',{match_mode:'human_ai',human_color:1});
 assert.throws(()=>action(zero,'count_score'),/先落子/);
 const short=action(action(action(zero,'play',{x:4,y:4}),'count_score'),'confirm_score');
 assert.equal(freePlayAward(short,'parent').points,0);
});

test('ownership marks complete dead groups only when both searches agree and preserves the board',()=>{
 const board=blank().board;board[1][1]=board[1][2]=1;board[5][5]=2;
 const before=structuredClone(board),both=[Array(81).fill(0),Array(81).fill(0)];
 for(const values of both){values[10]=values[11]=-0.99;values[50]=-0.99;}
 const score=scorePosition(board,both);
 assert.deepEqual(score.dead,[[1,1],[2,1]]);assert.deepEqual(score.uncertain,[]);
 assert.equal(score.source,'katago');assert.equal(score.removed_black,2);assert.equal(score.white_stones,1);
 assert.equal(score.territory[1][1],2);assert.equal(score.territory[5][5],0);
 assert.deepEqual(board,before);assert.equal(verifyScore(board,score),true);
 const changed=structuredClone(score);changed.territory[1][1]=1;assert.equal(verifyScore(board,changed),false);
 changed.territory=score.territory;changed.white_total++;assert.equal(verifyScore(board,changed),false);
 both[1][11]=0.5;const disputed=scorePosition(board,both);
 assert.deepEqual(disputed.dead,[]);assert.deepEqual(disputed.uncertain,[[1,1],[2,1]]);
 for(const values of both)values[50]=0.99;
 assert.deepEqual(scorePosition(board,both).dead,[[5,5]]);
 assert.throws(()=>scoreWithDead(board,[[1,1]]),/整块/);
 assert.throws(()=>scoreWithDead(board,[[1,1],[2,1],[2,1]]),/重复/);
 assert.throws(()=>scorePosition([[0]],both));
 assert.equal(verifyScore(board,countArea(board)),true);
});

test('unavailable or malformed ownership leaves all stones pending and original areas intact',()=>{
 const board=blank().board;board[0][0]=1;board[8][8]=2;
 for(const values of [undefined,[],[Array(81).fill(0)],[Array(81).fill(NaN),Array(81).fill(0)],[Array(81).fill(1.1),Array(81).fill(0)]]){
  const score=scorePosition(board,values);
  assert.equal(score.source,'unavailable');assert.deepEqual(score.dead,[]);
  assert.deepEqual(score.uncertain,[[0,0],[8,8]]);
  assert.equal(score.black_area,countArea(board).black_area);assert.equal(verifyScore(board,score),true);
 }
});

test('manual changes reset two-player approval, retries preserve adjustments on failure, and results freeze',()=>{
 let state=completed();delete state.match.result;state.ended=false;
 state=action(state,'count_score');const before=structuredClone(state);
 state=action(state,'toggle_dead',{x:0,y:0},'child');
 assert.equal(state.match.score_proposal.dead.length,6);assert.equal(state.match.score_proposal.adjusted,true);
 assert.deepEqual(state.match.result_proposal.confirmed_by,['child']);
 assert.deepEqual(state.board,before.board);assert.deepEqual(state.moves,before.moves);assert.equal(state.to_play,before.to_play);
 assert.throws(()=>action(state,'confirm_result',{},'child'));
 const failed=action(state,'count_score',{retry:true});
 assert.deepEqual(failed.match.score_proposal,state.match.score_proposal);assert.deepEqual(failed.match.result_proposal,state.match.result_proposal);
 const restored=action(state,'toggle_dead',{x:3,y:0});assert.deepEqual(restored.match.score_proposal.dead,[]);
 const arrays=[Array(81).fill(0),Array(81).fill(0)];
 const retried=applyAction(state,{type:'count_score',retry:true},context('parent',{ownership:arrays})).state;
 assert.equal(retried.match.score_proposal.source,'katago');assert.equal(retried.match.score_proposal.adjusted,false);
 assert.deepEqual(retried.match.result_proposal.confirmed_by,['parent']);
 const result=action(retried,'confirm_result',{},'child');assert.equal(freePlayAward(result,'parent').status,'awarded');
 assert.throws(()=>action(result,'toggle_dead',{x:0,y:0}));
 const resumed=action(state,'continue_match');assert.equal(resumed.match.score_proposal,undefined);assert.deepEqual(resumed.board,before.board);
});

test('human-AI confirmed dead-stone review settles from the reviewed board and accepts legacy area records',()=>{
 let state=completed();delete state.match.result;state.ended=false;
 Object.assign(state.match,{mode:'human_ai',human_color:1,white:{type:'ai',name:'KataGo'}});
 state=action(state,'count_score');state=action(state,'toggle_dead',{x:0,y:8});
 state=action(state,'confirm_score');
 assert.equal(state.match.result.winner,'black');assert.equal(state.match.result.score.removed_white,6);
 assert.equal(freePlayAward(state,'parent').points,13);
 const legacy=structuredClone(state);legacy.match.result.score=countArea(state.board);legacy.match.result.winner=legacy.match.result.score.winner;
 assert.equal(freePlayAward(legacy,'parent').status,'awarded');
});
