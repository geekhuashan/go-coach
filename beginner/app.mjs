import {lessons,chapters,storageKey,libertyGuide,readProgress,startLesson,answer,turnText,nextHint,nextIndex} from './practice.mjs';
import {coord,group} from '../cloud/rules.mjs';
import '../static/move-coach.js';
import '../static/ladder-drill.js';
import '../static/move-tactics.js';

const find=id=>document.getElementById(id);
let stored=null;
let canSave=true;
try{stored=localStorage.getItem(storageKey);}catch{canSave=false;}
const saved=readProgress(stored);
const done=saved.done;
let current,state,lesson;
let moveNotes=[];

function save(){
 try{
  localStorage.setItem(storageKey,JSON.stringify({done:[...done],current:lesson.id}));
 }catch{canSave=false;}
 find('storage').textContent=canSave?'进度只保存在当前浏览器':'当前浏览器无法保存进度；本次仍可练习';
}

function button(label,handler,style=''){
 const element=document.createElement('button');
 element.type='button';
 element.textContent=label;
 element.className=style;
 element.onclick=handler;
 return element;
}

function note(text,good=false){
 find('feedback').textContent=text;
 find('feedback').className=good?'good':'';
}

function draw(marks=[...(moveNotes.at(-1)?.marks||[]),...state.marks]){
 const board=find('board');
 const active=document.activeElement?.dataset.coord;
 board.replaceChildren();
 state.board.forEach((row,vertical)=>row.forEach((stone,horizontal)=>{
  const marker=marks?.find(item=>item.x===horizontal&&item.y===vertical);
  const mark=marker?.label||'';
  const last=state.moves.at(-1);
  const spot=button(mark,()=>touch(horizontal,vertical),'point');
  if(!vertical)spot.classList.add('top');
  if(!horizontal)spot.classList.add('left');
  if(vertical===8)spot.classList.add('bottom');
  if(horizontal===8)spot.classList.add('right');
  if(stone)spot.classList.add('stone',stone===1?'black':'white');
  else if(mark)spot.classList.add('mark');
  else if((Math.abs(horizontal-4)===2&&Math.abs(vertical-4)===2)||(vertical===4&&horizontal===4))spot.classList.add('star');
  if(!mark&&last?.x===horizontal&&last?.y===vertical)spot.classList.add('last');
  if(mark==='△'&&stone){
   spot.classList.add('circled');
   if(marker.danger!==undefined)spot.classList.add(marker.danger?'danger':'saved');
   spot.textContent='';
  }
  if(mark)spot.dataset.mark=mark;
  const name=coord(horizontal,vertical);
  spot.dataset.coord=name;
  spot.title=name;
  spot.setAttribute('aria-label',`${name} ${['空点','黑子','白子'][stone]}${mark?` ${mark}`:''}`);
  board.append(spot);
 }));
 if(active)board.querySelector(`[data-coord="${active}"]`)?.focus({preventScroll:true});
}

function showMoveNotes(){
 const list=find('move-notes');
 list.hidden=!moveNotes.length;
 list.replaceChildren(...moveNotes.map(({move,title,text})=>{
  const item=document.createElement('li');
  const heading=document.createElement('strong');
  heading.textContent=`${move.color===1?'黑棋':'白棋'} ${coord(move.x,move.y)} · ${title}`;
  const explanation=document.createElement('span');
  explanation.textContent=text;
  item.dataset.color=move.color;
  item.append(heading,explanation);
  return item;
 }));
}

function controls(){
 find('score').textContent=`已完成 ${done.size} / ${lessons.length} 题`;
 find('progress').max=lessons.length;
 find('progress').value=done.size;
 find('turn').textContent=turnText(state);
 find('steps').replaceChildren(...lessons.flatMap((item,index)=>{
  if(item.path.chapter!==lesson.path.chapter)return [];
  const complete=done.has(item.id);
  const step=button(complete?'✓':item.path.number,()=>openLesson(index),complete?'done':'');
  step.setAttribute('aria-label',`第${item.path.number}题${complete?' 已完成':''}`);
  step.setAttribute('aria-current',String(index===current));
  return [step];
 }));
 find('options').replaceChildren(...(lesson.choices||[]).map(choice=>{
  const option=button(choice.label,()=>submit({type:'submit_answer',answer:choice.id}));
  option.disabled=state.lesson_attempted;
  if(choice.id===state.assessment?.selected_answer)option.className=state.assessment.correct?'done':'';
  return option;
 }));
 const failed=state.lesson_attempted&&state.assessment?.correct===false;
 find('reset').className=failed?'primary':'';
 find('reset').textContent=failed?'再试一次':'重练';
 find('next').className=failed?'':'primary';
 find('next').textContent=current===lessons.length-1?(done.size===lessons.length?'从头练':'找未完成题'):'下一题 →';
}

function openLesson(index,focus=true){
 current=index;
 lesson=lessons[index];
 state=startLesson(index);
 moveNotes=[];
 showMoveNotes();
 find('title').textContent=lesson.title;
 find('topic').textContent=`第 ${lesson.path.chapter_rank+1} 关　${lesson.path.chapter}　·　第 ${lesson.path.number} 题`;
 find('prompt').textContent=lesson.prompt;
 find('guide').textContent=lesson.choices?libertyGuide:
  lesson.sequence?'你一直执黑，白棋会自动应手。等白棋下完，再下你的下一手；提示会随当前局面更新。':
  '上下左右相邻的同色棋连成一块，共用气。斜着不算连接；整块棋没有气时，会被提走。';
 find('chapters').replaceChildren(...chapters.map((chapter,rank)=>{
  const tab=button(`${rank+1} ${chapter}`,()=>{
   const pending=lessons.findIndex(item=>item.path.chapter===chapter&&!done.has(item.id));
   openLesson(pending>=0?pending:lessons.findIndex(item=>item.path.chapter===chapter));
  });
  tab.setAttribute('aria-current',String(chapter===lesson.path.chapter));
  return tab;
 }));
 const active=find('chapters').querySelector('[aria-current=true]');
 find('chapters').scrollLeft=active.offsetLeft-find('chapters').offsetLeft-12;
 controls();
 draw();
 note(lesson.choices?'可以点 ▲ 黑子，把整块棋的气标出来。':'先自己观察，也可以点「提示下一步」。');
 save();
 if(focus)find('title').focus({preventScroll:true});
}

function touch(horizontal,vertical){
 if(state.board[vertical][horizontal]){
  const block=group(state.board,horizontal,vertical);
  draw(block.liberties.map(([column,row])=>({x:column,y:row,label:'气'})));
  note(`这块棋有 ${block.stones.length} 颗子，共 ${block.liberties.length} 口气。相连的棋子共享气。`);
 }else if(lesson.choices)note('这题先数气，再点棋盘下方或右侧的选项。');
 else if(!state.lesson_attempted||state.lesson_playout)submit({type:'play',x:horizontal,y:vertical,manual:!!(state.lesson_playout&&state.to_play!==state.initial_player)});
 else note(turnText(state));
}

function submit(action){
 try{state=answer(state,action);}
 catch(error){note(error.message);return;}
 moveNotes=MoveTactics.recent(state);
 showMoveNotes();
 const result=state.assessment;
 if(result.correct)done.add(lesson.id);
 save();
 draw();
 controls();
 if(state.lesson_progress?.status==='unlisted'){
  note('这手还不能确定是否达成目标，暂不计对错。点「重练」后，可以用「提示下一步」查看一种走法。');
 }else if(result.correct){
  note((done.size===lessons.length?'35 题全部完成！':'答对了！')+(result.why||result.explanation||result.summary),true);
 }else note([result.summary,result.explanation].filter(Boolean).join(' '));
}

find('hint').onclick=()=>{
 const hint=nextHint(state);
 draw(hint.marks);
 note(hint.text);
};
find('reset').onclick=()=>openLesson(current);
find('next').onclick=()=>openLesson(nextIndex(current,done));
openLesson(saved.current,false);
