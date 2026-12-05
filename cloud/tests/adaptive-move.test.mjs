import test from 'node:test';
import assert from 'node:assert/strict';
import {adaptiveMove} from '../adaptive-move.mjs';
import {blank} from '../game.mjs';
import {key,play} from '../rules.mjs';

function position(size=9,id='test'){
 const state=blank(size);state.match={id};return state;
}
function legal(state,move){
 return move.pass?state.board:play(state.board,move.x,move.y,state.to_play,[key(state.board),...state.history.map(frame=>key(frame.board))]).board;
}

test('six levels progressively increase engine use and preserve its backend',async()=>{
 const calls=[];
 for(let level=1;level<=6;level++){
  let count=0;
  for(let id=0;id<60;id++){
   const state=position(9,'share-'+id),move=await adaptiveMove(state,{level},async()=>{count++;return {x:4,y:4,engine_backend:'cloudflare'};});
   legal(state,move);assert.equal(move.opponent_level,level);
   if(move.engine_backend!=='adaptive')assert.equal(move.engine_backend,'cloudflare');
  }
  calls.push(count);
 }
 assert.equal(calls[0],0);assert.equal(calls[5],60);
 for(let i=1;i<calls.length;i++)assert.ok(calls[i]>calls[i-1],calls.join(','));
});

test('beginner capture and rescue rates are useful, imperfect and increase at level two',async()=>{
 for(const kind of ['capture','rescue']){
  const rates=[];
  for(const level of [1,2]){
   let hits=0;
   for(let id=0;id<100;id++){
    const state=position(9,'tactics-'+id),target=kind==='capture'?2:1;
    state.board[2][2]=target;state.board[1][2]=state.board[2][1]=state.board[3][2]=3-target;
    const move=await adaptiveMove(state,{level},async()=>{throw Error('offline');});
    legal(state,move);if(move.x===3&&move.y===2)hits++;
   }
   rates.push(hits);
  }
  assert.ok(rates[0]>=35&&rates[0]<=80,rates.join(','));
  assert.ok(rates[1]>=70&&rates[1]>rates[0],rates.join(','));
 }
});

test('the beginner sometimes sees a capture and sometimes misses it',async()=>{
 const found=new Set();
 for(let id=0;id<60;id++){
  const state=position(9,'capture-'+id);
  state.board[2][2]=2;state.board[1][2]=state.board[2][1]=state.board[3][2]=1;
  const move=await adaptiveMove(state,{level:1},()=>assert.fail('beginner invokes engine'));
  legal(state,move);found.add(move.x===3&&move.y===2);
 }
 assert.deepEqual(found,new Set([true,false]));
});

test('all levels recover from missing engines and reject illegal or repeated replies',async()=>{
 const state=position();state.board[4][4]=1;
 for(let level=1;level<=6;level++){
  const move=await adaptiveMove(state,{level},async()=>{throw new Error('warming');});legal(state,move);
  const invalid=await adaptiveMove(state,{level},async()=>({x:4,y:4,engine_backend:'cloudflare'}));legal(state,invalid);
 }
 const forbidden=play(state.board,5,4,1).board;
 state.history.push({board:forbidden});
 const move=await adaptiveMove(state,{level:5},async()=>({x:5,y:4}));
 assert.notDeepEqual(move,{x:5,y:4});legal(state,move);assert.equal(move.engine_backend,'adaptive');
});

test('local play leaves its enclosed eye empty and can pass at the end',async()=>{
 const state=position();
 state.board=Array.from({length:9},()=>Array(9).fill(1));state.board[4][4]=0;
 const move=await adaptiveMove(state,{level:1},()=>assert.fail());assert.equal(move.pass,true);
 const end=position();end.board=Array.from({length:9},(_,y)=>Array.from({length:9},(_,x)=>x<4?1:2));
 end.board[2][2]=end.board[5][2]=end.board[2][6]=end.board[5][6]=0;end.passes=1;
 assert.equal((await adaptiveMove(end,{level:1},()=>assert.fail())).pass,true);
 const large=position();large.board=structuredClone(end.board);
 for(let y=1;y<=3;y++)for(let x=0;x<=2;x++)large.board[y][x]=0;
 assert.equal((await adaptiveMove(large,{level:1},()=>assert.fail())).pass,true);
 const opening=position();opening.passes=1;
 assert.ok(!(await adaptiveMove(opening,{level:1},()=>assert.fail())).pass);
});

test('an enclosed corner group does not turn the open board into settled territory',async()=>{
 const state=position();state.to_play=2;
 state.board[0][0]=2;state.board[0][1]=state.board[1][1]=state.board[2][0]=1;
 const move=await adaptiveMove(state,{level:1},()=>assert.fail());
 assert.ok(!move.pass);legal(state,move);
});

test('retries are stable and the caller board and history stay untouched',async()=>{
 const state=position(),before=structuredClone(state);
 const one=await adaptiveMove(state,{level:2},async()=>({x:3,y:3}));
 const two=await adaptiveMove(state,{level:2},async()=>({x:3,y:3}));
 assert.deepEqual(one,two);assert.deepEqual(state,before);
});

test('local 9 and 19 line opponents alternate legal moves with opportunities to capture',async()=>{
 for(const [size,turns]of [[9,100],[19,36]]){
  const state=position(size,'alternating-'+size);let stones=0,captures=0;
  for(let turn=0;turn<turns;turn++){
   const move=await adaptiveMove(state,{level:turn%2?1:2},async()=>{throw new Error('offline');});
   if(move.pass){state.passes++;if(state.passes===2)break;}
   else{
    const next=play(state.board,move.x,move.y,state.to_play,[key(state.board),...state.history.map(frame=>key(frame.board))]);
    state.history.push({board:state.board});state.board=next.board;captures+=next.captured;stones++;state.passes=0;
   }
   state.moves.push({...move,color:state.to_play});state.to_play=3-state.to_play;
  }
  assert.ok(stones>=Math.min(turns,40));
  assert.ok(state.board.flat().includes(1)&&state.board.flat().includes(2));
  if(size===9)assert.ok(captures>0,'a normal local game should encounter captures');
 }
});


test('beginner games reach two passes without a human prompting the first pass',async()=>{
 for(let id=0;id<8;id++){
  const state=position(9,'natural-end-'+id);
  for(let turn=0;turn<250;turn++){
   const move=await adaptiveMove(state,{level:state.to_play},async()=>{throw Error('offline');});
   if(move.pass){state.passes++;if(state.passes===2)break;}
   else{
    const next=play(state.board,move.x,move.y,state.to_play,[key(state.board),...state.history.map(frame=>key(frame.board))]);
    state.history.push({board:state.board});state.board=next.board;state.passes=0;
   }
   state.moves.push({...move,color:state.to_play});state.to_play=3-state.to_play;
  }
  assert.equal(state.passes,2,'game '+id+' stayed unfinished');
  assert.ok(state.moves.length>=30);
 }
});


test('offline choices differ across stronger local levels and remain stable and legal',async()=>{
 const signatures=new Map([4,5,6].map(level=>[level,[]]));
 for(let id=0;id<16;id++){
  const state=position(9,'local-strength-'+id);
  state.board[4][3]=1;state.board[4][4]=2;state.board[3][4]=1;
  for(const level of signatures.keys()){
   const move=await adaptiveMove(state,{level},async()=>{throw Error('offline');});
   legal(state,move);signatures.get(level).push([move.x,move.y]);
  }
 }
 assert.notDeepEqual(signatures.get(4),signatures.get(5));
 assert.notDeepEqual(signatures.get(5),signatures.get(6));
});
