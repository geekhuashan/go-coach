import test from 'node:test';
import assert from 'node:assert/strict';
import {bridge} from '../worker.mjs';
import {blank} from '../game.mjs';
import {play} from '../rules.mjs';

function matchedState(level=2,version=2){
 const state=blank();
 state.match={id:'synthetic-fixed-opponent',mode:'human_ai',ai_pairing:{version,level}};
 return state;
}
function container(handler){
 return {idFromName:name=>name,get:()=>({fetch:handler})};
}

test('every saved matching level uses KataGo for both pairing versions with a stable game seed',async()=>{
 for(const version of [1,2])for(let level=1;level<=(version===1?5:6);level++){
  const state=matchedState(level,version),payloads=[];
  const env={ENGINE:container(async request=>{
   assert.equal(request.headers.get('x-engine-budget-ms'),'10000');
   const payload=(await request.json()).state;payloads.push(payload);
   return Response.json({x:4,y:4,opponent_level:level});
  })};
  for(let retry=0;retry<2;retry++){
   const result=await bridge(env,'move',state);
   assert.equal(result.engine_backend,'cloudflare');
   assert.equal(result.opponent_level,level);
  }
  assert.deepEqual(payloads.map(p=>[p.opponent_level,p.opponent_seed]),[[level,state.match.id],[level,state.match.id]]);
 }
});

test('missing, wrong-level and illegal engine moves use the other backend at the same level',async t=>{
 const state=matchedState();
 state.board[4][4]=1;
 state.board[0][1]=2;state.board[1][0]=2;
 const forbidden=play(state.board,2,0,state.to_play).board;
 state.history=[{board:forbidden}];
 const badReplies=[{x:0,y:2},{x:0,y:2,opponent_level:3},{x:4,y:4,opponent_level:2},{x:2,y:0,opponent_level:2},{x:0,y:0,opponent_level:2},{x:9,y:0,opponent_level:2}];
 const payloads=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(String(url),'https://second.example/move');
  assert.equal(init.redirect,'manual');
  payloads.push(JSON.parse(init.body).state);
  return Response.json({x:1,y:1,opponent_level:2});
 });
 for(const reply of badReplies){
  const env={ENGINE:container(async request=>{
   payloads.push((await request.json()).state);return Response.json(reply);
  }),ENGINE_URL:'https://second.example',ENGINE_TOKEN:'test-only'};
  const result=await bridge(env,'move',state,{region:{left:0,top:0,right:0,bottom:0}});
  assert.deepEqual([result.x,result.y,result.opponent_level,result.engine_backend],[1,1,2,'vps']);
 }
 assert.equal(payloads.length,badReplies.length*2);
 assert.ok(payloads.every(p=>p.opponent_level===2&&p.opponent_seed===state.match.id));
 assert.ok(payloads.every(p=>p.region===undefined));
});

test('a same-level pass reaches the caller unchanged',async()=>{
 const result=await bridge({ENGINE:container(async()=>Response.json({pass:true,opponent_level:2}))},'move',matchedState());
 assert.deepEqual(result,{pass:true,opponent_level:2,engine_backend:'cloudflare'});
});

test('a cold matched engine receives one bounded warm retry after both initial channels fail',async t=>{
 const headers=[],payloads=[];
 const env={ENGINE:container(async request=>{
  headers.push(request.headers);payloads.push((await request.json()).state);
  return headers.length===1?new Response('{}',{status:503}):Response.json({x:3,y:3,opponent_level:2});
 }),ENGINE_URL:'https://second.example',ENGINE_TOKEN:'test-only'};
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  payloads.push(JSON.parse(init.body).state);return new Response('{}',{status:503});
 });
 const result=await bridge(env,'move',matchedState());
 assert.equal(result.engine_backend,'cloudflare');
 assert.equal(headers.length,2);
 assert.equal(headers[0].get('x-engine-warm-only'),'1');
 assert.equal(headers[1].get('x-engine-warm-only'),null);
 assert.equal(headers[1].get('x-engine-budget-ms'),'15000');
 assert.ok(payloads.every(p=>p.opponent_level===2&&p.opponent_seed==='synthetic-fixed-opponent'));
});

test('a lone cold engine also gets a warm retry and repeated failure never invents a move',async()=>{
 const headers=[];
 const env={ENGINE:container(async request=>{headers.push(request.headers);return new Response('{}',{status:503});})};
 await assert.rejects(bridge(env,'move',matchedState()),error=>error.status===503&&/请稍后重试/.test(error.message));
 assert.equal(headers.length,2);
 assert.equal(headers[1].get('x-engine-warm-only'),null);
 await assert.rejects(bridge({},'move',matchedState()),error=>error.status===503);
});

test('all same-level channels being outdated rejects the move without a full-strength fallback',async t=>{
 let calls=0;
 const env={ENGINE:container(async()=>{calls++;return Response.json({x:3,y:3});}),ENGINE_URL:'https://second.example',ENGINE_TOKEN:'test-only'};
 t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({x:4,y:4});});
 await assert.rejects(bridge(env,'move',matchedState()),error=>error.status===503);
 assert.equal(calls,2);
});

test('unpaired games and analysis keep their original engine protocol',async()=>{
 const payloads=[];
 const env={ENGINE:container(async request=>{
  const state=(await request.json()).state;payloads.push(state);
  if(new URL(request.url).pathname==='/move')return Response.json({x:4,y:4});
  return Response.json({revision:state.revision,moves:[]});
 })};
 await bridge(env,'move',blank());
 await bridge(env,'analyze',matchedState());
 for(const payload of payloads){assert.equal(payload.opponent_level,undefined);assert.equal(payload.opponent_seed,undefined);}
});

test('corrupt pairing levels never silently become full-strength games',async()=>{
 let calls=0;
 const env={ENGINE:container(async()=>{calls++;return Response.json({x:4,y:4});})};
 for(const level of [0,7,'2',null])await assert.rejects(bridge(env,'move',matchedState(level)),error=>error.status===503);
 assert.equal(calls,0);
});
