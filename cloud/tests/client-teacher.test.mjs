import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../../static/app.js',import.meta.url),'utf8');
const start=source.indexOf('function openTeacherReplay(result)');
const end=source.indexOf("$('llm-replay').onclick",start);
function node(){
 return {children:[],attrs:{},hidden:false,open:false,textContent:'',disabled:false,
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},
  setAttribute(key,value){this.attrs[key]=String(value)},showModal(){this.open=true}};
}
function client(){
 const elements=new Map(),renders=[],timers=new Map();
 const element=id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id)};
 const context=vm.createContext({
  state:{revision:3,profile:{id:'learner'}},teacherPlayback:null,teacherTimer:null,cols:'ABCDEFGHJKLMNOPQRST',
  $:element,textEl:(tag,text)=>Object.assign(node(),{textContent:text}),
  document:{createElement:node,createTextNode:text=>text},
  explanationContext:()=> 'same-position',lessonBoardBounds:()=>null,
  renderBoard:view=>renders.push(view),
  setTimeout:callback=>{const id=timers.size+1;timers.set(id,callback);return id},clearTimeout:id=>timers.delete(id),
 });
 vm.runInContext(source.slice(start,end),context);
 return {c:context,e:element,renders,timers};
}
const board=[[0,0],[0,0]],moved=[[1,0],[0,0]],reply=[[1,2],[0,0]];
const replay={version:2,size:2,initial_board:board,steps:[{board:moved,move:{color:1,x:0,y:0},text:'黑棋先占要点',marks:[{x:1,y:1,label:'眼1'}]}],
 examples:[{title:'白棋先占会怎样',initial_board:board,steps:[{board:reply,move:{color:2,x:1,y:0},text:'白棋抢先一步',marks:[]}]}]};
test('each comparison starts from its own board and uses its own reason',()=>{
 const {c,e,renders}=client();c.openTeacherReplay({replay,text:'完整回答'});
 assert.equal(e('teacher-variations').hidden,false);assert.equal(e('teacher-variations').children.length,2);
 assert.equal(e('teacher-next').hidden,true);assert.equal(e('teacher-auto').hidden,true);
 assert.match(e('teacher-legend').children[0].children[1],/B1/);
 c.selectTeacherExample(1);assert.equal(e('teacher-reason').textContent,'白棋抢先一步');assert.deepEqual(renders.at(-1).view.board,reply);
 c.teacherPlayback.original=true;c.renderTeacherStep();assert.deepEqual(renders.at(-1).view.board,board);
 assert.equal(e('teacher-original').textContent,'回到讲解');assert.equal(e('teacher-legend').hidden,true);
 c.selectTeacherExample(0);assert.equal(e('teacher-original').textContent,'看原局');assert.equal(e('teacher-reason').textContent,'黑棋先占要点');
 assert.equal(e('teacher-variations').children[0].attrs['aria-pressed'],'true');
});
test('old replay without examples remains readable and multi-step controls still work',()=>{
 const {c,e,renders}=client(),old={...replay,version:1,examples:undefined,outcome:'抢先占点，留住眼位。',steps:[...replay.steps,{board:reply,move:{x:1,y:0,color:2},text:'白棋应手',marks:[]}]};
 c.openTeacherReplay({replay:old});assert.equal(e('teacher-variations').hidden,true);
 assert.equal(e('teacher-next').hidden,false);assert.equal(e('teacher-prev').disabled,true);
 assert.equal(e('teacher-outcome').hidden,false);assert.equal(e('teacher-outcome').textContent,old.outcome);
 c.teacherStepBy(1);assert.equal(e('teacher-reason').textContent,'白棋应手');assert.deepEqual(renders.at(-1).view.board,reply);
 assert.equal(e('teacher-next').disabled,true);assert.equal(e('teacher-outcome').hidden,true);
 c.teacherStepBy(-1);assert.equal(e('teacher-reason').textContent,'黑棋先占要点');
});
