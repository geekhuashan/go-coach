import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {applyAction,lessonState} from '../game.mjs';
import {lessonCoach} from '../lesson-coach.mjs';
import {group,key,play} from '../rules.mjs';

function gate(color=1){
 const stones=[[4,3],[4,5],[5,3],[5,5]].map(([x,y])=>({x,y,color}));
 stones.push({x:4,y:4,color:3-color});
 return {id:'practice-gate',concept:'闷吃',size:9,sequence:true,to_play:color,stones,
  objective:{kind:'authored_solution'},tree:{children:[{move:[3,4],correct:true,children:[]}]}};
}
function explanation(color=1){
 return {steps:[{move:{x:3,y:4,color},marks:[]}],demos:[{from:'after',frames:[
  {move:{x:5,y:4,color:3-color}},{move:{x:6,y:4,color}}
 ]}]};
}
function verifyLine(line){
 let board=line.initial_board;
 const seen=[key(board)];
 for(const step of line.steps){
  if(step.move){
   const {x,y,color}=step.move;
   board=play(board,x,y,color,seen).board;
   seen.push(key(board));
  }
  assert.equal(key(board),key(step.board));
  for(const mark of step.marks)if(mark.label==='气')assert.equal(board[mark.y][mark.x],0);
 }
}
test('gate replay follows legal replies, with a separate reverse-direction comparison in either color',()=>{
 for(const color of [1,2]){
  const start=lessonState(gate(color)),notes=explanation(color);
  assert.equal(lessonCoach(start,notes),null);
  const state=applyAction(start,{type:'play',x:3,y:4},{}).state,saved=structuredClone(state);
  const coach=lessonCoach(state,notes);
  assert.deepEqual(state,saved);
  assert.match(coach.text,color===1?/白棋闷住/:/黑棋闷住/);
  assert.equal(coach.marks.filter(mark=>mark.label==='气').length,1);
  const {steps,examples}=coach.replay;
  assert.equal(steps.length,3);
  assert.equal(steps.at(-1).board[4][4],0);
  assert.equal(group(examples[0].steps.at(-1).board,4,4).liberties.length,3);
  verifyLine(coach.replay);verifyLine(examples[0]);
  notes.demos[0].frames[0].move.x=4;
  assert.equal(lessonCoach(state,notes).replay.steps.length,1);
 }
});
test('an unlisted move shows a possible escape without judging it or replacing the played move',()=>{
 const state=applyAction(lessonState(gate()),{type:'play',x:5,y:4},{}).state;
 const coach=lessonCoach(state,explanation());
 assert.equal(state.assessment.correct,null);
 assert.match(coach.text,/3口气/);assert.doesNotMatch(coach.text,/错|失败/);
 assert.equal(coach.replay.steps[0].move.x,5);
 assert.equal(coach.replay.examples[0].steps[0].move.x,3);
 verifyLine(coach.replay);verifyLine(coach.replay.examples[0]);
 const reply=applyAction(state,{type:'ai_move'},{aiMove:{x:3,y:4}}).state;
 assert.equal(lessonCoach(reply,explanation()).replay.examples[0].title,'参考走法');
});
test('during a multi-move problem only the played moves are visible, with no future reference',()=>{
 const lesson=gate();
 lesson.tree.children[0].children=[{move:[5,4],children:[{move:[6,4],correct:true,children:[]}]}];
 const state=applyAction(lessonState(lesson),{type:'play',x:3,y:4},{}).state;
 assert.equal(state.lesson_attempted,false);
 const coach=lessonCoach(state,explanation());
 assert.equal(coach.replay.steps.length,2);
 assert.deepEqual(coach.replay.examples,[]);
 assert.equal(coach.replay.steps[1].board[4][6],0);
 assert.equal(lessonCoach({...state,demo_active:true}),null);
 assert.equal(lessonCoach({...state,mode:'free'}),null);
});
test('the small animated shape has two legal variations, one capture and one escape',()=>{
 const source=readFileSync(new URL('../../static/app.js',import.meta.url),'utf8');
 const code=['localInspection','gateSample'].map(name=>source.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}`,'m'))[0]).join('\n');
 for(const [shape,title,liberties] of [['gate','关门吃',3],['smother','闷吃',3],['make_smother','制造闷吃',2]]){
  const replay=vm.runInNewContext(code+`\ngateSample('${shape}')`);
  verifyLine(replay);verifyLine(replay.examples[0]);
  assert.equal(replay.title,`小棋形 · ${title}`);
  assert.equal(replay.steps.length,shape==='make_smother'?6:4);
  assert.equal(replay.steps.at(-1).board[3][3],0);
  assert.equal(group(replay.examples[0].steps.at(-1).board,3,3).liberties.length,liberties);
 }
});
test('choice feedback uses the checked answer and does not invent moves',()=>{
 const lesson={id:'choice',size:9,stones:[{x:4,y:4,color:1}],choices:[{id:'yes',label:'有气'},{id:'no',label:'没气'}],objective:{kind:'choose_answer',answer:'yes'}};
 const start=lessonState(lesson);
 assert.equal(lessonCoach(start),null);
 const state=applyAction(start,{type:'submit_answer',answer:'no'},{}).state;
 assert.equal(state.assessment.correct,false);
 const coach=lessonCoach(state);
 assert.match(coach.text,/有气/);
 assert.equal(coach.replay.steps[0].move,null);
});
