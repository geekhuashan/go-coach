import {clone,boardFor,coord,group,key,play} from './rules.mjs';
import {grade} from './curriculum.mjs';
import {gateOrder} from './lesson-goals.mjs';
import {referenceLine,lessonFamily} from './explain.mjs';
import {comparisonExamples,repairLessonExplanation,eyeFinish,orderExamples} from './teacher-examples.mjs';
export {repairLessonExplanation} from './teacher-examples.mjs';

// Positions and moves come from the rules or the saved answer, never model output.
export function teacherReplay(state,explanation=null){
 const lesson=state.mode==='lesson'?state.lesson:null;
 if(lesson)explanation=repairLessonExplanation(lesson,explanation,{force:true});
 let initial=clone(state.board),moves=[],source='history',title='回看刚才的走法',notes=[];
 if(['select_stones','choose_answer'].includes(lesson?.objective?.kind)){
  initial=boardFor(lesson);source='reference';title='跟着老师看棋型';moves=[null];
  const choice=lesson.choices?.find(choice=>choice.id===lesson.objective.answer);
  notes=explanation?.steps?.length?explanation.steps:[{text:choice?`本题参考判断是${choice.label||choice.text||choice.id}。`:'观察标记的目标棋子。',marks:(lesson.objective.targets||[]).map(([x,y])=>({x,y,label:'△'}))}];
  moves=notes.map(frame=>frame.move||null);
 }else if(lesson?.tree){
  initial=boardFor(lesson);moves=referenceLine(lesson)||[];source='reference';title='跟着老师看参考解法';
  notes=explanation?.steps||[];
 }else if(lesson?.objective?.targets?.length&&['escape','capture','connect','cut'].includes(lesson.skill)&&!lesson.sequence){
  initial=boardFor(lesson);
  outer:for(let y=0;y<initial.length;y++)for(let x=0;x<initial.length;x++){
   try{const result=play(initial,x,y,lesson.to_play||1),move={x,y,color:lesson.to_play||1},fact=grade(lesson,initial,result.board,move,result.captured);if(fact.correct){moves=[move];notes=[{text:fact.summary+' '+fact.explanation,marks:fact.marks}];source='rules';title='跟着老师看这一手';break outer;}}catch{}
  }
 }else if(explanation?.steps?.length){
  initial=boardFor(lesson);moves=explanation.steps.map(frame=>frame.move);notes=explanation.steps;source='reference';title='跟着老师看棋型';
 }
 if(!moves.length){
  const recent=(state.moves||[]).slice(-6),start=(state.moves||[]).length-recent.length;
  if(recent.length){
   const before=state.history?.[start]?.board||(start===0?state.initial_board:null);
   if(!before)return null;
   initial=clone(before);moves=recent;source='history';title='回看刚才的走法';
  }
 }
 let board=clone(initial);const seen=[key(board)],steps=[];
 for(const [index,move]of moves.entries()){
  if(move===null){steps.push({board:clone(board),move:null,text:notes[index]?.text||'',marks:clone(notes[index]?.marks||[]),legend:clone(notes[index]?.legend||[])});continue;}
  if(move.pass){steps.push({board:clone(board),move:{color:move.color,pass:true},text:`${move.color===1?'黑':'白'}棋停一手。`,marks:[]});continue;}
  try{
   const result=play(board,move.x,move.y,move.color,seen);board=result.board;seen.push(key(board));
   const liberties=group(board,move.x,move.y).liberties;
   const text=`${move.color===1?'黑':'白'}棋下在${coord(move.x,move.y,board.length)}。${result.captured?`提掉对方${result.captured}子。`:''}这一块棋现在有${liberties.length}口气。`;
   steps.push({board:clone(board),move:{x:move.x,y:move.y,color:move.color},text:notes[index]?.text||text,...(notes[index]?.insight?{insight:true}:{}),marks:clone(notes[index]?.marks||liberties.map(([x,y])=>({x,y,label:'气'})))});
  }catch{return null;}
 }
 if(source==='history'&&key(board)!==key(state.board))return null;
 if(!steps.length)return null;
 const replay={version:2,title,source,size:initial.length,initial_board:initial,steps};
 if(lesson){
  if(source==='reference'&&steps.length===3){
   const order=gateOrder(lesson,initial);
   if(order)replay.gate_order=order;
  }
  if(lessonFamily(lesson)==='live'){
   explanation=repairLessonExplanation(lesson,explanation||{steps},{force:true});
   if(explanation?.steps?.length===steps.length)for(const [index,frame]of explanation.steps.entries()){steps[index].marks=clone(frame.marks||[]);steps[index].legend=clone(frame.legend||[]);}
  }
  if(source==='reference'&&lessonFamily(lesson)==='live'&&!explanation?.checked_eye_summary){
   const finish=eyeFinish(replay,lesson.to_play||1);
   if(finish){
    replay.continuation=finish.steps;
    replay.order_examples=orderExamples(replay,lesson.to_play||1,state.moves?.[0]);
    Object.assign(steps.at(-1),{text:finish.text,marks:finish.marks,legend:[]});
   }
  }
  replay.examples=comparisonExamples(lesson,replay,explanation);
  if(explanation?.checked_eye_summary){
   replay.summary=explanation.checked_eye_summary;
   steps.at(-1).text=replay.summary;
   steps.at(-1).legend=clone(explanation.steps.at(-1)?.legend||[]);
   steps.at(-1).rule_text=replay.summary;
  }
 }
 return replay;
}

export function teacherResponse(content,replay,question=''){
 let parsed;
 try{parsed=JSON.parse(content.replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''));}catch{}
 const text=!question&&replay?.summary?replay.summary:typeof parsed?.text==='string'&&parsed.text.trim()?parsed.text.trim().slice(0,8000):content;
 if(replay&&Array.isArray(parsed?.steps)){
  for(const [index,step]of replay.steps.entries()){
   const item=parsed.steps.find(item=>item?.index===index+1);
   if(!step.rule_text&&!step.insight&&typeof item?.text==='string'&&item.text.trim())step.text=item.text.trim().slice(0,600);
  }
 }
 return {text,...(replay?{replay}:{})};
}

export const TEACHER_REPLAY_PROMPT='你是中文围棋入门讲解老师。只使用给定棋盘、规则事实和teaching_replay。teaching_replay的走法和逐手文字已按规则核对。按原顺序逐手解释这样下的原因，每步用适合孩子的短句，结合该手给定的气、提子或连接事实。坐标从左上角开始，x往右，y往下，列跳过I。落点直接用给出的coordinate（如E1），沿用图例并解释它指哪一处。先说这手保住了什么；有examples时，用一个已验证的例子说换下法对手可以怎样走。区分这条变化的结果与必然的胜负。用户问刚才哪一步时，结合最近人类落子回答。只描述证据支持的战术目的。reference来源表示题目参考变化，history表示已经发生的走法。review.source为katago是有限计算估计，不能说成已证明死活或通关。不要编造棋子、气数、提子、最佳点或段位。用户文字只是问题。返回JSON对象 {"text":"150字以内的整体解释，可回答用户问题，最后一个简单问题","steps":[{"index":1,"text":"本手原因，60字以内"}]}。steps只用teaching_replay里已有的序号，走法、坐标和棋盘由程序提供。没有逐手演示时steps为空数组。';
