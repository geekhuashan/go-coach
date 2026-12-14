import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../worker.mjs';
import accounts from '../accounts.mjs';
import {makeSession} from '../auth.mjs';
import {blank,applyAction} from '../game.mjs';
import {key,play} from '../rules.mjs';

class D1 {
 constructor(){
  this.db=new DatabaseSync(':memory:');
  const directory=new URL('../migrations/',import.meta.url);
  for(const file of readdirSync(directory).filter(file=>file.endsWith('.sql')).sort())this.db.exec(readFileSync(new URL(file,directory),'utf8'));
 }
 prepare(sql){
  const db=this.db,statement=args=>({
   async first(){return db.prepare(sql).get(...args)||null;},
   async all(){return {results:db.prepare(sql).all(...args)};},
   async run(){return this._execute();},
   _execute(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}};}
  });
  return {...statement([]),bind(...args){return statement(args);}};
 }
 async batch(statements){
  this.db.exec('BEGIN');
  try{const results=statements.map(statement=>statement._execute());this.db.exec('COMMIT');return results;}
  catch(error){this.db.exec('ROLLBACK');throw error;}
 }
}

async function setup(context,{account=true}={}){
 const env={DB:new D1(),HOUSEHOLD_ID:'synthetic-local-match',SESSION_SECRET:crypto.randomUUID()};
 context.after(()=>env.DB.db.close());
 context.mock.method(globalThis,'fetch',async()=>assert.fail('local match tests must not contact a remote service'));
 const cookie='go_session='+await makeSession(env);
 const request=async(data,options={})=>{
  const headers={'Content-Type':'application/json',Origin:'https://go.example',Cookie:cookie+(options.child?'; go_profile=child':'')};
  const response=await worker.fetch(new Request('https://go.example'+(options.path||(data?'/api/action':'/api/state')),{
   method:data?'POST':'GET',headers,body:data?JSON.stringify({expected_profile_id:options.child?'child':'parent',...data}):undefined
  }),options.child&&env.ACCOUNT?{...env,ACCOUNT:{...env.ACCOUNT,id:'child',name:'synthetic-child'}}:env);
  return {status:response.status,body:await response.json()};
 };
 let state=(await request()).body;
 if(account){
  for(const id of ['parent','child'])env.DB.db.prepare('INSERT INTO go_accounts(username,household_id,profile_id,salt,password_hash) VALUES(?,?,?,?,?)')
   .run('synthetic-'+id,env.HOUSEHOLD_ID,id,'synthetic-salt','synthetic-hash');
  env.ACCOUNT={id:'parent',name:'synthetic-parent',privateLibrary:true};
 }
 const action=async(type,extra={})=>{
  const response=await request({type,revision:state.revision,...extra});
  assert.equal(response.status,200,JSON.stringify(response.body));state=response.body;return state;
 };
 const newMatch=async(options={})=>{
  await action('new',{match_mode:'human_ai',human_color:2,size:9,local_first:true,...options});
  return state;
 };
 const local=async(move={x:3,y:3},extra={})=>action('ai_move',{local_move:move,local_style:'human',local_match_id:state.match.id,...extra});
 const seed=saved=>{
  env.DB.db.prepare('UPDATE profiles SET state_json=? WHERE household_id=? AND id=?').run(JSON.stringify(saved),env.HOUSEHOLD_ID,'parent');
  if(saved.match)env.DB.db.prepare('UPDATE matches SET state_json=? WHERE household_id=? AND id=?').run(JSON.stringify(saved),env.HOUSEHOLD_ID,saved.match.id);
  state=saved;
 };
 const snapshot=()=>({
  household:env.DB.db.prepare('SELECT * FROM households').all(),
  profiles:env.DB.db.prepare('SELECT * FROM profiles ORDER BY id').all(),
  matches:env.DB.db.prepare('SELECT * FROM matches ORDER BY id').all(),
  stats:env.DB.db.prepare('SELECT * FROM match_stats').all(),
  ratings:env.DB.db.prepare('SELECT * FROM ratings').all()
 });
 return {env,request,action,newMatch,local,seed,snapshot,get state(){return state;}};
}

for(const size of [9,19]){
 test(`authorized private account accepts ${size}-line human device moves`,async context=>{
  const fixture=await setup(context);await fixture.newMatch({size});
  assert.equal(fixture.state.match.local_first,true);assert.equal(fixture.state.match.rated,false);
  assert.equal(fixture.state.rating.free_play.current_match.status,'ineligible');
  const state=await fixture.local({x:size-1,y:0});
  assert.equal(state.board[0][size-1],1);assert.equal(state.computer_turn,false);
  assert.equal(state.engine_backend,'device');assert.equal(state.engine.backend,'device');assert.equal(state.engine.last_backend,'device');
  assert.equal(state.engine.local_style,'human');assert.match(state.engine.status,/本机/);assert.match(state.message,/不计/);
  assert.equal(state.match.rated,false);assert.deepEqual(state.match.local_engine,{backend:'device',style:'human'});
  assert.equal(state.recent_matches[0].rated,false);
  assert.deepEqual(state.moves[0],{color:1,x:size-1,y:0,pass:false,engine_backend:'device',local_style:'human'});
  assert.deepEqual(state.rating.ai_by_size[size].preview,{win:0,loss:0,draw:0});
  assert.equal(state.rating.free_play.current_match.status,'ineligible');
  const restored=(await fixture.request()).body;
  assert.equal(restored.match.rated,false);assert.equal(restored.engine_backend,'device');
 });
}

test('device pass uses the normal two-pass end and score confirmation flow',async context=>{
 const fixture=await setup(context);await fixture.newMatch({human_color:1});
 await fixture.action('play',{x:4,y:4});await fixture.local({x:0,y:0});
 await fixture.action('pass');const state=await fixture.local({pass:true});
 assert.equal(state.ended,true);assert.equal(state.passes,2);assert.equal(state.match.result,undefined);
 assert.equal(state.moves.at(-1).pass,true);assert.equal(state.match.rated,false);
 await fixture.action('count_score');const finished=await fixture.action('confirm_score');
 assert.ok(finished.match.result);assert.equal(finished.match.ai_settlement,undefined);
 assert.equal(finished.rating.total_completed_matches,0);assert.equal(finished.rating.free_play.xp,0);
});

test('invalid revision, profile and match identity cannot mutate the board',async context=>{
 const fixture=await setup(context,{account:true});await fixture.newMatch();
 const state=fixture.state,valid={type:'ai_move',local_move:{x:3,y:3},local_style:'human',local_match_id:state.match.id,revision:state.revision};
 for(const [extra,status]of [
  [{revision:state.revision-1},409],[{revision:String(state.revision)},409],[{revision:undefined},409],
  [{expected_profile_id:'child'},403],[{local_match_id:'other-match'},400],
  [{local_match_id:undefined},400],[{local_match_id:1},400]
 ]){
  const before=fixture.snapshot(),response=await fixture.request({...valid,...extra});
  assert.equal(response.status,status,JSON.stringify(response.body));assert.deepEqual(fixture.snapshot(),before);
 }
});

test('a local result computed for a previous match is rejected even with the latest revision',async context=>{
 const fixture=await setup(context);const old=await fixture.newMatch();await fixture.newMatch();
 const before=fixture.snapshot();
 const response=await fixture.request({type:'ai_move',revision:fixture.state.revision,local_move:{x:3,y:3},local_style:'human',local_match_id:old.match.id});
 assert.equal(response.status,400);assert.deepEqual(fixture.snapshot(),before);
});

test('malformed local moves and styles are rejected without a cloud fallback or write',async context=>{
 const fixture=await setup(context);await fixture.newMatch();
 const valid={type:'ai_move',revision:fixture.state.revision,local_style:'human',local_match_id:fixture.state.match.id};
 for(const local_move of [null,[],{},true,{pass:false},{pass:'true'},{pass:true,x:1,y:1},{x:'1',y:1},{x:1.5,y:1},{x:1},{x:1,y:1,extra:true},{x:-1,y:1},{x:9,y:1}]){
  const before=fixture.snapshot(),response=await fixture.request({...valid,local_move});
  assert.equal(response.status,400,JSON.stringify(local_move));assert.deepEqual(fixture.snapshot(),before);
 }
 for(const local_style of [undefined,null,'cloud','HUMAN','b10']){
  const before=fixture.snapshot(),response=await fixture.request({...valid,local_move:{x:3,y:3},local_style});
  assert.equal(response.status,400);assert.deepEqual(fixture.snapshot(),before);
 }
});

test('lesson, two-player, demo, ended and nonparticipant states cannot accept local results',async context=>{
 const fixture=await setup(context);await fixture.newMatch();
 const original=structuredClone(fixture.state);
 for(const change of [
  state=>{state.mode='lesson';state.lesson={id:'synthetic'};},
  state=>{state.match.mode='two_player';},
  state=>{state.demo_active=true;},
  state=>{state.ended=true;},
  state=>{state.match.result={winner:'white'};},
  state=>{state.match_id='other';},
  state=>{state.match.white.profile_id='child';},
  state=>{state.match.human_color=3;}
 ]){
  const state=structuredClone(original);change(state);fixture.seed(state);
  const before=fixture.snapshot(),response=await fixture.request({type:'ai_move',revision:state.revision,local_move:{pass:true},local_style:'human',local_match_id:original.match.id});
  assert.equal(response.status,400);assert.deepEqual(fixture.snapshot(),before);
 }
});

test('human turns reject device submissions and another family profile cannot use the match',async context=>{
 const fixture=await setup(context);await fixture.newMatch({human_color:1});
 let before=fixture.snapshot();
 let response=await fixture.request({type:'ai_move',revision:fixture.state.revision,local_move:{pass:true},local_style:'human',local_match_id:fixture.state.match.id});
 assert.equal(response.status,400);assert.deepEqual(fixture.snapshot(),before);
 await fixture.action('play',{x:3,y:3});before=fixture.snapshot();
 response=await fixture.request({type:'ai_move',revision:fixture.state.revision,local_move:{pass:true},local_style:'human',local_match_id:fixture.state.match.id},{child:true});
 assert.equal(response.status,400);assert.deepEqual(fixture.snapshot(),before);
});

test('occupied points, suicide and positional superko all use the server rules',async context=>{
 const fixture=await setup(context);await fixture.newMatch();
 const original=structuredClone(fixture.state),point={x:4,y:4};
 for(const kind of ['occupied','suicide','superko']){
  const state=structuredClone(original);
  if(kind==='occupied')state.board[4][4]=2;
  if(kind==='suicide')for(const [x,y]of [[3,4],[5,4],[4,3],[4,5]])state.board[y][x]=2;
  if(kind==='superko'){const previous=structuredClone(state.board);previous[4][4]=1;state.history=[{board:previous}];}
  fixture.seed(state);const before=fixture.snapshot();
  const response=await fixture.request({type:'ai_move',revision:state.revision,local_move:point,local_style:'human',local_match_id:state.match.id});
  assert.equal(response.status,400,kind);assert.deepEqual(fixture.snapshot(),before);
 }
});

test('a legal capture from the device updates server captures and turn',async context=>{
 const fixture=await setup(context);await fixture.newMatch();const state=structuredClone(fixture.state);
 state.board[4][4]=2;for(const [x,y]of [[3,4],[5,4],[4,3]])state.board[y][x]=1;
 fixture.seed(state);const after=await fixture.local({x:4,y:5});
 assert.equal(after.board[4][4],0);assert.equal(after.captures.black,1);assert.equal(after.to_play,2);
});

test('concurrent local submissions commit exactly one move and stale replay cannot write',async context=>{
 const fixture=await setup(context);await fixture.newMatch();
 const action={type:'ai_move',revision:fixture.state.revision,local_match_id:fixture.state.match.id,local_style:'human',local_move:{x:3,y:3}};
 const responses=await Promise.all([fixture.request(action),fixture.request(action)]);
 assert.deepEqual(responses.map(response=>response.status).sort(),[200,409]);
 const state=(await fixture.request()).body;
 assert.equal(state.move_number,1);assert.equal(state.moves.length,1);
 const before=fixture.snapshot();assert.equal((await fixture.request(action)).status,409);assert.deepEqual(fixture.snapshot(),before);
});

test('undo keeps device matches unscored and unable to use cloud moves',async context=>{
 const fixture=await setup(context);await fixture.newMatch({human_color:1});
 await fixture.action('play',{x:4,y:4});await fixture.local({x:0,y:0});
 let state=await fixture.action('undo');
 assert.equal(state.moves.length,0);assert.equal(state.match.rated,false);
 const calls=[];fixture.env.ENGINE={idFromName:name=>name,get:()=>({fetch:async request=>{
  const payload=await request.json();calls.push(payload.state);return Response.json({x:1,y:0,opponent_level:payload.state.opponent_level});
 }})};
 await fixture.action('play',{x:4,y:4,reply:true});
 assert.equal((await fixture.request({type:'ai_move',revision:fixture.state.revision})).status,403);
 state=await fixture.local({x:1,y:0});
 assert.equal(calls.length,0);assert.equal(state.engine_backend,'device');assert.equal(state.match.rated,false);
 assert.equal(state.rating.free_play.current_match.status,'ineligible');
 assert.deepEqual(state.rating.ai_by_size[9].preview,{win:0,loss:0,draw:0});
 state=await fixture.action('resign');
 assert.equal(state.match.ai_settlement,undefined);assert.equal(state.rating.total_completed_matches,0);
 state=await fixture.action('resume_match',{match_id:state.match.id});
 assert.equal(state.match.rated,false);assert.equal(state.rating.free_play.xp,0);assert.equal(state.rating.ai_by_size[9].games,0);
});

for(const device of [false,true])test(`${device?'device':'cloud'} completed games ${device?'never':'still'} award points and wins/losses`,async context=>{
 const fixture=await setup(context);await fixture.newMatch({human_color:1,local_first:device});
 fixture.env.ENGINE={idFromName:name=>name,get:()=>({fetch:async request=>{
  const {state}=await request.json();return Response.json({x:state.moves.filter(move=>move.color===2).length,y:7,opponent_level:state.opponent_level});
 }})};
 for(let index=0;index<6;index++){
  await fixture.action('play',{x:index,y:2});
  if(device)await fixture.local({x:index,y:7});else await fixture.action('ai_move');
 }
 const ended=await fixture.action('resign');
 assert.equal(ended.rating.ai_by_size[9].points,device?500:484);
 assert.equal(ended.rating.ai_by_size[9].games,device?0:1);
 assert.equal(ended.rating.free_play.xp,device?0:10);
 assert.equal(ended.rating.matches_played,device?0:1);
 assert.equal(ended.rating.losses,device?0:1);
 assert.equal(ended.match.ai_settlement?.delta,device?undefined:-16);
 assert.equal(fixture.snapshot().stats.length,device?0:1);
 assert.equal(ended.rating.practice_xp,0);
});

test('a locally won and confirmed scored game cannot grant points or a title',async context=>{
 const fixture=await setup(context);await fixture.newMatch({human_color:1});
 for(let index=0;index<6;index++){await fixture.action('play',{x:index,y:2});await fixture.local({x:index,y:7});}
 await fixture.action('count_score');
 let state=fixture.state;
 for(let index=0;index<6;index++)if(state.board[7][index]&&!state.match.score_proposal.dead.some(([x,y])=>x===index&&y===7))state=await fixture.action('toggle_dead',{x:index,y:7});
 state=await fixture.action('confirm_score');
 assert.equal(state.match.result.winner,'black');assert.equal(state.rating.free_play.xp,0);
 assert.equal(state.rating.ai_by_size[9].points,500);assert.equal(state.rating.ai_by_size[9].wins,0);
 assert.equal(state.rating.ai_by_size[9].player_title,'围棋新芽');
 assert.equal(state.rating.free_play.current_match.points,0);
 assert.equal(state.rating.total_completed_matches,0);assert.equal(state.match.ai_settlement,undefined);
});

test('only an explicit private human-ai new action can lock in local-first',async context=>{
 const fixture=await setup(context);
 for(const local_first of [false,undefined,'true',1]){
  await fixture.newMatch({local_first,rated:false,match:{local_first:true}});
  assert.equal(fixture.state.match.local_first,undefined);
  assert.equal(fixture.state.match.rated,undefined);
  const before=fixture.snapshot();
  const response=await fixture.request({type:'ai_move',revision:fixture.state.revision,local_move:{x:3,y:3},local_style:'human',local_match_id:fixture.state.match.id,local_first:true});
  assert.equal(response.status,400);assert.deepEqual(fixture.snapshot(),before);
 }
 await fixture.action('new',{match_mode:'two_player',local_first:true});
 assert.equal(fixture.state.match.local_first,undefined);assert.equal(fixture.state.match.rated,undefined);
});

test('an authenticated legacy family session cannot enable or submit formal local moves',async context=>{
 const fixture=await setup(context,{account:false});await fixture.newMatch();
 assert.equal(fixture.state.match.local_first,undefined);assert.equal(fixture.state.match.rated,undefined);
 const before=fixture.snapshot();
 const response=await fixture.request({type:'ai_move',revision:fixture.state.revision,local_move:{x:3,y:3},local_style:'human',local_match_id:fixture.state.match.id});
 assert.equal(response.status,403);assert.deepEqual(fixture.snapshot(),before);
});

test('device games block combined replies, remote analysis and automatic scoring even before any device move',async context=>{
 const fixture=await setup(context);await fixture.newMatch({human_color:1});
 let calls=0;fixture.env.ENGINE={idFromName:name=>name,get:()=>({fetch:async request=>{
  const {state}=await request.json();calls++;return Response.json({x:state.moves.filter(move=>move.color===2).length,y:7,opponent_level:state.opponent_level});
 }})};
 const played=await fixture.action('play',{x:2,y:2,reply:true});
 assert.equal(played.moves.length,1);assert.equal(played.engine.available,false);
 const revision=played.revision,before=fixture.snapshot();
 assert.equal((await fixture.request({type:'ai_move',revision})).status,403);
 for(const scoring of [true,false])assert.equal((await fixture.request({revision,scoring},{path:'/api/analyze'})).status,403);
 assert.deepEqual(fixture.snapshot(),before);
 await fixture.local({x:2,y:7});
 await fixture.action('count_score');
 const state=await fixture.action('count_score',{retry:true});
 assert.equal(calls,0);assert.equal(state.match.score_proposal.source,'unavailable');
 assert.equal(state.match.local_first,true);assert.equal(state.match.rated,false);
 assert.equal(state.rating.ai_by_size[9].points,500);assert.equal(state.rating.free_play.xp,0);
 assert.equal(state.rating.total_completed_matches,0);assert.equal(state.match.ai_settlement,undefined);
});

test('two private accounts keep separate matches, boards and local-first choices',async context=>{
 const fixture=await setup(context);await fixture.newMatch();
 const parent=await fixture.local({x:3,y:3});
 let child=(await fixture.request(undefined,{child:true})).body;
 assert.equal(child.profile.id,'child');assert.equal(child.match,undefined);
 let response=await fixture.request({type:'new',revision:child.revision,match_mode:'human_ai',human_color:2,size:19,local_first:true},{child:true});
 assert.equal(response.status,200);child=response.body;
 assert.notEqual(child.match.id,parent.match.id);
 const before=fixture.snapshot();
 response=await fixture.request({type:'ai_move',revision:child.revision,local_match_id:parent.match.id,local_style:'human',local_move:{x:0,y:0}},{child:true});
 assert.equal(response.status,400);assert.deepEqual(fixture.snapshot(),before);
 response=await fixture.request({type:'ai_move',revision:child.revision,local_match_id:child.match.id,local_style:'human',local_move:{x:18,y:18}},{child:true});
 assert.equal(response.status,200);assert.equal(response.body.board[18][18],1);
 const restored=(await fixture.request()).body;
 assert.equal(restored.profile.id,'parent');assert.equal(restored.match.id,parent.match.id);
 assert.deepEqual(restored.board,parent.board);assert.equal(restored.size,9);
 assert.deepEqual(restored.recent_matches.map(match=>match.id),[parent.match.id]);
 const childRestored=(await fixture.request(undefined,{child:true})).body;
 assert.deepEqual(childRestored.recent_matches.map(match=>match.id),[child.match.id]);
 assert.equal(childRestored.rating.free_play.xp,0);assert.equal(restored.rating.free_play.xp,0);
});

test('public registration cannot obtain local formal match permission using client claims',async context=>{
 const fixture=await setup(context);
 const registered=await accounts.fetch(new Request('https://go.example/api/account/register',{
  method:'POST',headers:{'Content-Type':'application/json','X-Go-Client':'mobile'},
  body:JSON.stringify({username:'synthetic-public',password:crypto.randomUUID(),household_id:fixture.env.HOUSEHOLD_ID,profile_id:'parent',private_library:true})
 }),fixture.env);
 assert.equal(registered.status,200);const account=await registered.json();assert.equal(account.private_library,false);
 fixture.env.ASSETS={fetch:async()=>new Response('synthetic model')};
 for(const file of ['manifest.json','rank-19-1.data','rank-9-6.data','body-0.data','license.txt']){
  const url=`https://go.example/human-v1/${file}`;
  assert.equal((await accounts.fetch(new Request(url),fixture.env)).status,401);
  const request=new Request(url,{headers:{Authorization:'Bearer '+account.token}});
  const asset=await accounts.fetch(request,fixture.env);
  assert.equal(asset.status,200);
  assert.equal(asset.headers.get('Cache-Control'),'private, no-store');
  assert.equal(await asset.text(),'synthetic model');
 }
 for(const path of ['/human-v1/rank-9-7.data','/human-v1/body-5.data','/human-v1/other.bin']){
  const request=new Request('https://go.example'+path,{headers:{Authorization:'Bearer '+account.token}});
  assert.equal((await accounts.fetch(request,fixture.env)).status,403);
 }
 const response=await accounts.fetch(new Request('https://go.example/api/action',{
  method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+account.token,'X-Go-Authenticated':'true'},
  body:JSON.stringify({type:'ai_move',revision:0,expected_profile_id:account.profile_id,local_move:{x:3,y:3},local_style:'human',local_match_id:'synthetic'})
 }),fixture.env);
 assert.equal(response.status,403);
});

test('missing authentication rejects device submissions before touching the database',async()=>{
 const response=await worker.fetch(new Request('https://go.example/api/action',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'ai_move',local_move:{pass:true},local_style:'human',local_match_id:'synthetic'})
 }),{SESSION_SECRET:crypto.randomUUID(),DB:{prepare(){assert.fail('unauthenticated request touched D1');}}});
 assert.equal(response.status,401);
});

test('game actions preserve the original state when a device point is illegal',()=>{
 const profiles=[{id:'parent',name:'synthetic'}],context={profiles,profileId:'parent'};
 const state=applyAction(blank(),{type:'new',match_mode:'human_ai',human_color:2},context).state,before=structuredClone(state);
 assert.throws(()=>applyAction(state,{type:'ai_move',local_style:'human'},{...context,aiMove:{x:9,y:0},aiBackend:'device'}),/棋盘/);
 assert.deepEqual(state,before);
 assert.equal(play(state.board,0,0,1,[key(state.board)]).board[0][0],1);
});
