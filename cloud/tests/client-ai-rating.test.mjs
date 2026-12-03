import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../../static/app.js',import.meta.url),'utf8');
function client(state){
 const elements=new Map(),actions=[],timers=[];
 const element=id=>{
  if(!elements.has(id))elements.set(id,{hidden:false,textContent:'',value:id==='board-size'?'9':''});
  return elements.get(id);
 };
 const context=vm.createContext({state,selectedMode:'human_ai',$:element,busy:false,aiAttemptKey:null,aiFailedKey:null,
  act:type=>actions.push(type),setTimeout:callback=>timers.push(callback),playoutPaused:()=>false});
 vm.runInContext(source.slice(source.indexOf('function computerKey()'),source.indexOf('function selectMode(')),context);
 vm.runInContext(source.slice(source.indexOf('function aiSettlementText()'),source.indexOf('function renderMatch(){')),context);
 return {c:context,e:element,actions,timers};
}
function match(){return {mode:'free',size:9,profile:{id:'child'},revision:1,move_number:0,to_play:1,computer_turn:true,
 match:{id:'one',mode:'human_ai',ai_pairing:{version:1,points:200,level:1,label:'入门陪练'}},engine:{available:false,adaptive_available:true},
 rating:{ai_by_size:{9:{points:200,games:0,level:1,label:'入门陪练'},19:{points:380,games:6,level:2,label:'基础陪练'}}}};}

test('match setup switches board-specific scores and shows the fixed current opponent',()=>{
 const {c,e}=client(match());c.renderAiMatchmaking();
 assert.match(e('ai-matchmaking').textContent,/9 路对战分 200/);
 assert.match(e('ai-matchmaking').textContent,/前几局/);
 assert.equal(e('ai-opponent').hidden,false);assert.match(e('ai-opponent').textContent,/入门陪练 · 200 分/);
 e('board-size').value='19';c.renderAiMatchmaking();
 assert.match(e('ai-matchmaking').textContent,/19 路对战分 380/);
 assert.match(e('ai-matchmaking').textContent,/落败后/);
 assert.match(e('ai-opponent').textContent,/入门陪练 · 200 分/);
 assert.match(e('rating-ai').textContent,/9 路对战分 200.*19 路对战分 380/);
});
test('old local state and another learner clear AI details',()=>{
 const {c,e}=client(match());c.renderAiMatchmaking();c.state={mode:'lesson',profile:{id:'parent'}};c.renderAiMatchmaking();
 for(const id of ['ai-matchmaking','ai-opponent','rating-ai']){assert.equal(e(id).hidden,true);assert.equal(e(id).textContent,'');}
 assert.equal(c.computerAvailable(),false);
});
test('only settled results show signed score changes including draws',()=>{
 const state=match(),{c,e}=client(state);state.match.ai_settlement={delta:35};
 assert.equal(c.aiSettlementText(),'');state.match.result={winner:'black'};c.renderAiMatchmaking();
 assert.equal(c.aiSettlementText(),'本局对战分 +35 分');
 assert.doesNotMatch(e('ai-opponent').textContent,/本局对战分/);
 state.match.ai_settlement.delta=-21;assert.equal(c.aiSettlementText(),'本局对战分 -21 分');
 state.match.ai_settlement.delta=0;assert.equal(c.aiSettlementText(),'本局对战分 0 分');
 state.match.ai_settlement=null;assert.equal(c.aiSettlementText(),'');
});
test('AI playing black starts without KataGo when adaptive play is ready and retries do not loop',()=>{
 const {c,actions,timers}=client(match());assert.equal(c.computerAvailable(),true);
 c.scheduleComputer();timers.shift()();assert.deepEqual(actions,['ai_move']);
 c.aiFailedKey=c.computerKey();c.scheduleComputer();timers.shift()();assert.equal(actions.length,1);
 c.aiFailedKey=null;c.state.engine.adaptive_available=false;c.scheduleComputer();timers.shift()();assert.equal(actions.length,1);
 c.state.engine.available=true;assert.equal(c.computerAvailable(),true);
 c.state.mode='lesson';c.state.engine={adaptive_available:true};assert.equal(c.computerAvailable(),false);
});

test('players see their own title and next milestone separately from the opponent',()=>{
 const state=match(),r=state.rating.ai_by_size[9];
 Object.assign(r,{points:548,player_title:'小小棋手',next_player_title:{points:650,label:'棋盘巧手'}});
 const {c,e}=client(state);c.renderAiMatchmaking();
 assert.match(e('ai-matchmaking').textContent,/我的称号「小小棋手」.*对手「入门陪练」.*棋盘巧手.*650/);
 assert.match(e('ai-opponent').textContent,/我的称号「小小棋手」.*本局 AI/);
 assert.match(e('rating-ai').textContent,/我的称号「小小棋手」/);
 state.match.result={winner:'black'};state.match.ai_settlement={delta:24};
 r.match_title={label:'小小棋手',unlocked:true};assert.match(c.aiSettlementText(),/解锁新称号「小小棋手」/);
 r.match_title={label:'围棋新芽',unlocked:false};c.renderAiMatchmaking();
 assert.match(e('ai-opponent').textContent,/我的称号「围棋新芽」/);assert.doesNotMatch(c.aiSettlementText(),/解锁/);
});
