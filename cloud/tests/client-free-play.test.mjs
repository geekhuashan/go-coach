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
 const context=vm.createContext({state,selectedMode:'lesson',selectionPending:false,busy:false,pendingMove:null,cloudMode:true,matchGrowthReceipt:null,cols:'ABCDEFGHJKLMNOPQRST',
  $:id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);},
  document:{body,querySelector:()=>launcher,createElement:()=>element(),createTextNode:text=>({textContent:text})},
  textEl:(tag,text,cls)=>Object.assign(element(),{textContent:text,className:cls}),
  act:(...args)=>calls.push(args),showView:(...args)=>calls.push(['view',...args]),renderMatch(){},
 });
 vm.runInContext(['renderPending','selectMode','resumableMatch','selectFreePlay','resumeCurrentMatch','renderPlayLauncher','localInspection','scoreBreakdown','scoreExplanation','renderScoreBreakdown','renderScoreMap','renderMatchScore','observeMatchGrowth','beginNextMatch','renderMatchGrowth'].map(code).join('\n'),context);
 return {context,elements,calls,launcher,body};
}
const match={id:'local-game',mode:'two_player',size:9,move_number:14,black:{name:'测试黑方'},white:{name:'测试白方'}};
const freePlay=(xp=20,status='playing')=>({method:'family-go-free-play-v1',xp,level:1+Math.floor(xp/30),level_xp:xp%30,next_level_xp:30,xp_to_next:30-xp%30,current_match:{id:match.id,status,points:13,reason:'双方至少各下六手后，确认结果可得积分。'}});
const state=()=>({profile:{id:'test-profile'},mode:'free',match:{...match},size:9,move_number:14,board:Array.from({length:9},()=>Array(9).fill(0)),rating:{free_play:freePlay()}});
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
 assert.match(text(elements.get('match-growth-summary')),/这一局 \+13 成长积分 · 升到 Lv.2 啦/);
 context.matchGrowthReceipt=null;context.observeMatchGrowth(before,after,null);assert.equal(context.matchGrowthReceipt,null);
 const switched={...after,profile:{id:'other-profile'}};context.observeMatchGrowth(before,switched,'confirm_score');assert.equal(context.matchGrowthReceipt,null);
});

test('a finished game keeps one next-game action and replaces move feedback with confirmed scoring',()=>{
 const data=state();data.ended=true;data.match.result={winner:'white',reason:'area_confirmed',score:{black_total:33,white_total:43.5,komi:7.5}};
 const {context,elements}=client(data);
 vm.runInContext(code('aiSettlementText')+code('renderFinishedMatch'),context);
 context.renderPlayLauncher();assert.equal(elements.get('match-settings').hidden,true);
 context.renderMatchGrowth();assert.equal(elements.get('match-growth-summary').children.filter(node=>node.textContent==='再下一局').length,1);
 context.renderFinishedMatch();assert.match(text(elements.get('inline-assessment')),/白棋赢 10.5.*43.5/);assert.equal(elements.get('inspection').textContent,'');
 context.selectionPending=true;context.renderPlayLauncher();context.renderMatchGrowth();
 assert.equal(elements.get('match-settings').hidden,false);assert.equal(elements.get('match-growth-summary').children.filter(node=>node.textContent==='再下一局').length,0);
});

test('finish opens an unscored review without passes and stays available on resumed games',()=>{
 const data=state(),{context,elements,body}=client(data);
 context.selectedMode='human_ai';data.match.mode='human_ai';data.match.black.profile_id=data.profile.id;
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
 assert.match(text(elements.get('match-score-detail')),/预计你赢 11.5/);
 assert.equal(elements.get('confirm-match-score').hidden,false);
 data.match.result={winner:'black'};context.renderPlayLauncher();context.renderMatchScore();
 assert.equal(body.dataset.matchState,'finished');
 assert.equal(elements.get('match-score-panel').hidden,true);
 data.match=null;data.mode='lesson';context.renderMatchScore();
 assert.equal(elements.get('finish-game').hidden,true);
});

test('scoring explains removed stones, empty points and komi overturning the board lead',()=>{
 const data=state();data.match.mode='human_ai';data.match.black.profile_id=data.profile.id;
 data.board[0][0]=1;data.board[0][1]=1;data.board[1][0]=2;data.board[1][1]=2;
 const score={black_area:40,white_area:37,black_total:40,white_total:44.5,komi:7.5,winner:'white',dead:[[1,1]]};
 const {context}=client(data),prediction=context.scoreExplanation(score,data.board);
 assert.match(prediction,/移除白棋 1 颗死子/);
 assert.match(prediction,/黑棋 2 活子 \+ 38 空点 = 40/);
 assert.match(prediction,/白棋 1 活子 \+ 36 空点 \+ 7.5 补偿 = 44.5/);
 assert.match(prediction,/黑棋空地多 2 个/);assert.match(prediction,/盘面黑棋多 3 个点，白棋加上 7.5 目补偿后反超/);
 data.match.result={score};assert.match(context.scoreExplanation(score,data.board),/你输 4.5/);
 assert.doesNotMatch(context.scoreExplanation(score,data.board),/预计/);
});

test('unavailable and legacy previews offer retry while confirmed scoring stays read-only',()=>{
 const data=state();data.ended=true;data.match.score_proposal={black_area:40,white_area:37,black_total:40,white_total:44.5,komi:7.5,winner:'white',source:'unavailable',uncertain:[[0,0]]};
 const {context,elements}=client(data);context.renderMatchScore();
 assert.equal(elements.get('retry-score').hidden,false);assert.match(elements.get('score-help').textContent,/死活待核对/);
 assert.match(text(elements.get('score-map-note')),/AI 暂未完成判断/);
 data.match.score_proposal.source=undefined;context.renderMatchScore();assert.equal(elements.get('retry-score').hidden,false);
 data.match.score_proposal.source='katago';context.renderMatchScore();assert.equal(elements.get('retry-score').hidden,true);
 data.match.result={score:data.match.score_proposal};context.renderMatchScore();
 assert.equal(elements.get('match-score-panel').hidden,true);assert.match(text(elements.get('score-map-note')),/已确认的数子图/);
});

test('board scoring marks dead stones, uncertainty and territory and adjusts only a preview',()=>{
 const data=state();data.revision=1;data.board[1][1]=2;data.board[2][2]=1;
 const territory=data.board.map(row=>row.map(()=>0));territory[1][1]=1;territory[0][0]=1;territory[8][8]=2;
 const score={dead:[[1,1]],uncertain:[[2,2]],territory,source:'katago'};data.match.score_proposal=score;
 const elements=new Map(),calls=[];
 const node=(tag,attrs={},content='')=>({tag,attrs:{...attrs},children:[],dataset:{},textContent:content,classList:{toggle(){}},listeners:{},
  get childElementCount(){return this.children.length},append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},
  setAttribute(key,value){this.attrs[key]=value},getAttribute(key){return this.attrs[key]},removeAttribute(key){delete this.attrs[key]},addEventListener(type,listener){this.listeners[type]=listener}});
 const get=id=>{if(!elements.has(id))elements.set(id,node('div'));return elements.get(id)};
 const context=vm.createContext({state:data,$:get,svg:node,cols:'ABCDEFGHJKLMNOPQRST',lessonBoardBounds:()=>null,
  boardFocusKey:null,boardFocusFull:false,boardRenderKey:null,boardZoom:false,actionRequest:null,inspection:null,pendingMove:null,selectedPoints:[],busy:false,
  document:{querySelector:()=>get('shell')},act:(...args)=>calls.push(args)});
 vm.runInContext(code('renderBoard'),context);context.renderBoard();
 const descendants=node=>[node,...node.children.flatMap(descendants)];
 let all=descendants(get('board'));
 assert.equal(all.filter(n=>n.attrs.class==='score-dead').length,1);
 assert.equal(all.filter(n=>n.attrs.class==='score-uncertain').length,1);
 assert.equal(all.filter(n=>n.attrs.class==='score-territory').length,3);
 const point=all.find(n=>n.tag==='g'&&n.attrs['aria-label']?.startsWith('B8 '));
 assert.match(point.attrs['aria-label'],/死子.*点击切换整块死活/);point.listeners.click();
 assert.equal(calls.at(-1)[0],'toggle_dead');assert.deepEqual({...calls.at(-1)[1]},{x:1,y:1});
 data.match.result={score};context.renderBoard();all=descendants(get('board'));
 all.find(n=>n.tag==='g'&&n.attrs['aria-label']?.startsWith('B8 ')).listeners.click();assert.equal(calls.length,1);
 assert.equal(all.filter(n=>n.attrs.class==='score-dead').length,1);
 delete data.match.result;delete data.match.score_proposal;context.renderBoard();all=descendants(get('board'));
 assert.equal(all.filter(n=>String(n.attrs.class).startsWith('score-')).length,0);
});

test('an uncertain group with one liberty names its exact stone and remaining liberty',()=>{
 const data=state();data.board[3][8]=1;data.board[3][7]=2;data.board[4][8]=2;
 const {context}=client(data),score={black_area:1,white_area:2,black_total:1,white_total:9.5,komi:7.5,winner:'white',uncertain:[[8,3]]};
 const explanation=context.scoreExplanation(score,data.board);
 assert.match(explanation,/黑棋 J6 这块只剩 J7 一口气，暂按活棋算。拿不准就继续下/);
 assert.doesNotMatch(explanation,/必死/);
});
