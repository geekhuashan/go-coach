import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../../static/app.js',import.meta.url),'utf8');
const declarations=[...source.matchAll(/^(?:async )?function (\w+)\(/gm)];
function code(name){const i=declarations.findIndex(match=>match[1]===name);return source.slice(declarations[i].index,declarations[i+1]?.index??source.length);}
function element(){return {children:[],hidden:false,dataset:{},classList:{toggle(){}},setAttribute(){},append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;}};}
function client(state){
 const elements=new Map(),calls=[],launcher=element(),body=element();
 const context=vm.createContext({state,selectedMode:'lesson',selectionPending:false,busy:false,pendingMove:null,cloudMode:true,matchGrowthReceipt:null,
  $:id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);},
  document:{body,querySelector:()=>launcher,createElement:()=>element()},
  textEl:(tag,text,cls)=>Object.assign(element(),{textContent:text,className:cls}),
  act:(...args)=>calls.push(args),showView:(...args)=>calls.push(['view',...args]),renderMatch(){},
 });
 vm.runInContext(['renderPending','selectMode','resumableMatch','selectFreePlay','resumeCurrentMatch','renderPlayLauncher','renderMatchScore','observeMatchGrowth','beginNextMatch','renderMatchGrowth'].map(code).join('\n'),context);
 return {context,elements,calls,launcher,body};
}
const match={id:'local-game',mode:'two_player',size:9,move_number:14,black:{name:'测试黑方'},white:{name:'测试白方'}};
const freePlay=(xp=20,status='playing')=>({method:'family-go-free-play-v1',xp,level:1+Math.floor(xp/30),level_xp:xp%30,next_level_xp:30,xp_to_next:30-xp%30,current_match:{id:match.id,status,points:13,reason:'双方至少各下六手后，确认结果可得积分。'}});
const state=()=>({profile:{id:'test-profile'},mode:'free',match:{...match},size:9,move_number:14,rating:{free_play:freePlay()}});
const text=node=>[node.textContent||'',...(node.children||[]).map(text)].join(' ');

test('free-play selection reveals setup while preserving the practice board and issuing no write',()=>{
 const data=state();data.mode='lesson';data.match=null;data.recent_matches=[match];
 const {context,calls,elements}=client(data);context.selectFreePlay();
 assert.equal(context.selectedMode,'two_player');assert.equal(elements.get('match-settings').open,true);
 assert.equal(calls.some(call=>call[0]==='new'),false);assert.equal(context.state.mode,'lesson');
});
test('continue chooses the current game or newest unfinished saved game without creating another',()=>{
 const {context,calls}=client(state());context.resumeCurrentMatch();assert.equal(calls[0][0],'view');
 context.state.mode='lesson';context.state.match=null;context.state.recent_matches=[{...match,id:'done',ended:true},match];
 context.resumeCurrentMatch();assert.equal(calls.at(-1)[0],'resume_match');assert.equal(calls.at(-1)[1].match_id,match.id);
});
test('mode dataset distinguishes a free-play preview from the still-active practice board',()=>{
 const data=state();data.mode='lesson';const {context,body,elements}=client(data);context.selectedMode='human_ai';context.renderPlayLauncher();
 assert.equal(body.dataset.playMode,'free');assert.equal(body.dataset.boardMode,'lesson');assert.equal(elements.get('free-play-controls').hidden,false);
});
test('score controls support natural passes and hide unilateral confirmation for two-player',()=>{
 const data=state(),{context,elements}=client(data);context.renderMatchScore();assert.equal(elements.get('match-score-panel').hidden,true);
 data.ended=true;data.passes=2;data.match.score_proposal={black_total:37,white_total:44.5,komi:7.5,winner:'white'};
 context.renderMatchScore();assert.equal(elements.get('match-score-panel').hidden,false);assert.equal(elements.get('confirm-match-score').hidden,true);
 data.match.mode='human_ai';context.renderMatchScore();assert.equal(elements.get('confirm-match-score').hidden,false);
 data.match.result={winner:'white'};context.renderMatchScore();assert.equal(elements.get('match-score-panel').hidden,true);
});
test('growth is read-only, method gated, scoped to current game, and shows backend distance',()=>{
 const data=state(),{context,elements,calls}=client(data);context.renderMatchGrowth();const host=elements.get('match-growth-summary');
 assert.match(text(host),/距离 Lv.2 还差 10 积分/);assert.equal(calls.length,0);
 data.rating.free_play.current_match={id:'other-game',status:'awarded',points:99};context.renderMatchGrowth();assert.doesNotMatch(text(host),/这一局/);
 data.rating.free_play.method='unknown';context.renderMatchGrowth();assert.equal(host.hidden,true);
});
test('level-up feedback requires a newly confirmed award in this profile and game',()=>{
 const before=state(),after=state();after.rating.free_play=freePlay(33,'awarded');
 const {context,elements}=client(after);context.observeMatchGrowth(before,after,'confirm_score');context.renderMatchGrowth();
 assert.match(text(elements.get('match-growth-summary')),/这一局 \+13 积分 · 升到 Lv.2 啦/);
 context.matchGrowthReceipt=null;context.observeMatchGrowth(before,after,null);assert.equal(context.matchGrowthReceipt,null);
 const switched={...after,profile:{id:'other-profile'}};context.observeMatchGrowth(before,switched,'confirm_score');assert.equal(context.matchGrowthReceipt,null);
});

test('a finished game keeps one next-game action and replaces move feedback with confirmed scoring',()=>{
 const data=state();data.ended=true;data.match.result={winner:'white',reason:'area_confirmed',score:{black_total:33,white_total:43.5,komi:7.5}};
 const {context,elements}=client(data);
 vm.runInContext(code('aiSettlementText')+code('renderFinishedMatch'),context);
 context.renderPlayLauncher();assert.equal(elements.get('match-settings').hidden,true);
 context.renderMatchGrowth();assert.equal(elements.get('match-growth-summary').children.filter(node=>node.textContent==='再下一局').length,1);
 context.renderFinishedMatch();assert.match(text(elements.get('inline-assessment')),/白方胜.*数子确认.*43.5/);assert.equal(elements.get('inspection').textContent,'');
 context.selectionPending=true;context.renderPlayLauncher();context.renderMatchGrowth();
 assert.equal(elements.get('match-settings').hidden,false);assert.equal(elements.get('match-growth-summary').children.filter(node=>node.textContent==='再下一局').length,0);
});

test('finish opens an unscored review without passes and stays available on resumed games',()=>{
 const data=state(),{context,elements,body}=client(data);
 context.selectedMode='human_ai';data.match.mode='human_ai';
 context.renderPlayLauncher();context.renderMatchScore();
 context.renderPending();
 assert.equal(body.dataset.matchState,'playing');
 assert.equal(elements.get('finish-game').hidden,false);
 assert.equal(elements.get('finish-game').disabled,false);
 data.ended=true;data.passes=0;
 data.match.score_proposal={black_total:50,white_total:38.5,komi:7.5,winner:'black'};
 context.renderPlayLauncher();context.renderMatchScore();
 assert.equal(body.dataset.matchState,'scoring');
 assert.equal(elements.get('finish-game').hidden,true);
 assert.equal(elements.get('match-score-panel').hidden,false);
 assert.match(elements.get('match-score-detail').textContent,/黑棋领先 11.5/);
 assert.equal(elements.get('confirm-match-score').hidden,false);
 data.match.result={winner:'black'};context.renderPlayLauncher();context.renderMatchScore();
 assert.equal(body.dataset.matchState,'finished');
 assert.equal(elements.get('match-score-panel').hidden,true);
 data.match=null;data.mode='lesson';context.renderMatchScore();
 assert.equal(elements.get('finish-game').hidden,true);
});
