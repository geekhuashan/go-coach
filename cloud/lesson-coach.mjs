import {coord,group,key,neighbors,play} from './rules.mjs';
import {teacherReplay} from './teacher-replay.mjs';
import {lessonFamily} from './explain.mjs';
import {bookLabels} from './study-path.mjs';
import {playedNotes,wrongTry} from './lesson-insights.mjs';

const name=color=>color===1?'黑':'白';
const sameMove=(left,right)=>left&&right&&left.color===right.color&&left.x===right.x&&left.y===right.y;
const isGate=lesson=>['闷吃','制造闷吃','门吃','制造门吃','关门吃','gate'].includes(lesson.study_path?.role==='main'?lesson.study_path.chapter:bookLabels(lesson).concept);

function highlight(block){
 return [
  ...block.stones.map(([x,y])=>({x,y,label:'△'})),
  ...block.liberties.map(([x,y])=>({x,y,label:'气'}))
 ];
}

function nearby(board,move,color){
 const blocks=[];
 for(const [x,y] of neighbors(board,move.x,move.y)){
  if(board[y][x]!==color||blocks.some(block=>block.stones.some(([col,row])=>col===x&&row===y)))continue;
  blocks.push(group(board,x,y));
 }
 return blocks.sort((left,right)=>left.liberties.length-right.liberties.length);
}

function describeMove(before,after,move,focus){
 const {x,y,color}=move,other=3-color,enemy=name(other),mine=name(color);
 const captured=nearby(before,move,other).filter(block=>block.liberties.length===1).flatMap(block=>block.stones);
 const own=group(after,x,y),friends=nearby(before,move,color);
 const threatened=nearby(after,move,other).filter(block=>block.liberties.length===1);
 const block=focus&&after[focus[1]][focus[0]]===other?group(after,...focus):threatened[0];
 if(captured.length)return {text:`填上最后一口气，${captured.length}颗${enemy}子就被提走了。看看空出来的位置。`,marks:captured.map(([x,y])=>({x,y,label:'×'}))};
 if(!focus&&threatened.length>=2)return {text:`一手让${threatened.length}块${enemy}棋都只剩一口气，${threatened.length===2?'这叫双打吃。':'看看它们各自的出口。'}`,marks:threatened.flatMap(highlight)};
 if(block){
  const old=group(before,...block.stones[0]).liberties.length,count=block.liberties.length;
  const change=count===old?`还有${count}口气`:`从${old}口气变成${count}口气`;
  return {text:`圈里的${enemy}棋${change}。${count===1?'这叫打吃。它要往哪儿跑？':'看看它能从哪边跑出去。'}`,marks:highlight(block)};
 }
 const count=own.liberties.length;
 const text=friends.length>1?`把${friends.length}块${mine}棋连起来了，连在一起就能共用这${count}口气。`:
  friends.length&&friends[0].liberties.length===1&&count>1?`${mine}棋原来只剩一口气，现在有${count}口气，暂时脱离打吃了。`:
  count===1?`这块${mine}棋自己只剩一口气了。对方能不能提走它？`:
  `这块${mine}棋有${count}口气。数一数圈边的空点，斜角不算。`;
 return {text,marks:highlight(own)};
}

function escapeExample(board,focus,color,seen){
 if(!focus||board[focus[1]][focus[0]]!==color)return null;
 const block=group(board,...focus),tries=[];
 for(const [x,y] of block.liberties){
  try{
   const next=play(board,x,y,color,seen).board,escaped=group(next,...focus);
   tries.push({board:next,move:{x,y,color},marks:highlight(escaped),count:escaped.liberties.length,
    text:`假如${name(color)}棋往${coord(x,y,board.length)}跑，这一块就有${escaped.liberties.length}口气。`});
  }catch{}
 }
 return tries.sort((left,right)=>right.count-left.count)[0]||null;
}

function foundationFeedback(lesson,assessment,after,steps,index){
 if(!lesson.sequence){
  Object.assign(steps[0],{text:assessment.explanation,marks:assessment.marks});
  if(!assessment.correct&&lesson.skill==='cut'){
   const [x,y]=lesson.objective.point;
   const response=play(after,x,y,2);
   steps.splice(1,steps.length-1,{board:response.board,move:{x,y,color:2},marks:highlight(group(response.board,x,y)),text:'假如白棋抢到这个点，看看它们怎样接成一块。'});
  }
  return assessment.explanation;
 }
 if(assessment.correct!==null||steps.length===2)return assessment.explanation;
 const blocks=lesson.objective.targets.map(point=>group(after,...point));
 const counts=blocks.map(block=>block.liberties.length);
 const fork=lesson.concept.includes('double_atari');
 const countText=fork?`两块白棋分别有${counts[0]}口气和${counts[1]}口气。`:`目标白棋还有${counts[0]}口气。`;
 const tip=index===0?lesson.hint:fork?'找找哪块白棋只剩一口气。':'注意打吃的方向，想想白棋下一步会往哪边拐。';
 const text=countText+tip;
 Object.assign(steps[0],{text,marks:blocks.flatMap(highlight)});
 return text;
}

function reverseGate(board,move,focus,seen){
 const block=group(board,...focus);
 if(block.liberties.length!==2)return null;
 const point=block.liberties.find(([col,row])=>col!==move.x||row!==move.y);
 if(!point)return null;
 const [x,y]=point,color=move.color;
 let next;
 try{next=play(board,x,y,color,seen).board;}catch{return null;}
 const escape=escapeExample(next,focus,3-color,[...seen,key(next)]);
 if(!escape||escape.count<2)return null;
 return {title:'换边堵呢？',initial_board:board,steps:[
  {board:next,move:{x,y,color},marks:highlight(group(next,...focus)),text:`这次换一边堵。${name(3-color)}棋也只剩一口气，往外跑会怎样？`},
  {...escape,text:`${escape.text}这边能跑出更多的气。`}
 ]};
}

function gateFinish(reference,explanation){
 const last=reference.steps.at(-1),continuation=explanation?.demos?.find(demo=>demo.from==='after');
 const previous=reference.steps.at(-2)?.board||reference.initial_board;
 const seen=[key(reference.initial_board),...reference.steps.map(step=>key(step.board))];
 const defender=3-last.move.color,enemy=name(defender);
 let board=last.board,color=defender;
 const steps=[];
 for(const frame of continuation?.frames||[]){
  const move=frame.move;
  if(!move||move.color!==color||move.pass)return;
  let after;
  try{after=play(board,move.x,move.y,color,seen).board;}catch{return;}
  steps.push({board:after,move});
  seen.push(key(after));board=after;color=3-color;
 }
 const target=nearby(last.board,last.move,defender).find(block=>!steps.length||block.stones.every(([x,y])=>!board[y][x]));
 if(!target||target.liberties.length>2)return;
 const focus=target.stones[0],count=target.liberties.length;
 Object.assign(last,describeMove(previous,last.board,last.move,focus));
 if(!steps.length){
  if(count===1&&!escapeExample(last.board,focus,defender,seen)){
   last.text=`圈里的${enemy}棋只剩一口气。它自己填进去就没气了，不能这样逃。`;
  }
  return focus;
 }
 let prior=last.board;
 for(const [index,step] of steps.entries()){
  const details=describeMove(prior,step.board,step.move,focus);
  if(step.move.color===defender&&step.board[focus[1]][focus[0]]===defender){
   const block=group(step.board,...focus),remaining=block.liberties.length;
   details.text=`${index?'':'假如'}${enemy}棋往这里跑，${block.stones.length}颗子连在一起，${remaining===1?'还是只剩一口气！':'现在有'+remaining+'口气。'}`;
   details.marks=highlight(block);
  }
  Object.assign(step,details);
  prior=step.board;
 }
 // The order comparison still needs the original three moves.
 reference.steps=reference.steps.concat(steps);
 return focus;
}

// A counterexample explains the first move. Keep it through the demonstrated
// capture, but discard it as soon as the learner plays a different continuation.
function orderEvidence(reference,moves){
 if(!reference?.continuation?.length)return null;
 const line=reference.order_examples?.find(example=>!example.split&&
  sameMove(moves[0],example.steps[0].move)&&
  (moves.length<=2||example.steps.every((frame,i)=>sameMove(moves[i],frame.move))));
 if(!line)return null;
 return {steps:reference.steps,continuation:reference.continuation,order_examples:[line]};
}

// The learner has just played a move whose refutation is on file.
function wrongCoach(state,mistake,explanation){
 const initial=state.initial_board,seen=[key(initial)],steps=[];
 let board=initial;
 for(const frame of mistake.frames){
  board=play(board,frame.move.x,frame.move.y,frame.move.color,seen).board;
  seen.push(key(board));
  steps.push({board,move:frame.move,text:frame.text,marks:frame.marks});
 }
 const reference=teacherReplay(state,explanation);
 const examples=reference?.source==='reference'?[{title:'参考走法',initial_board:reference.initial_board,steps:reference.steps},
  ...reference.examples.filter(example=>example.insight&&example.title!==mistake.title)]:[];
 return {text:`${mistake.outcome}退回去换一手，先想想对手最怕你下哪里。`,insight:true,mistake:true,marks:steps[1].marks,
  replay:{title:'这手差在哪',label:'刚才的走法',initial_board:initial,size:initial.length,steps,examples}};
}

export function lessonCoach(state,explanation){
 const {lesson,moves,assessment,lesson_progress:progress}=state;
 if(state.mode!=='lesson'||!lesson||state.demo_active||!assessment||lesson.id==='custom')return null;
 if(!moves?.length){
  if(!state.lesson_attempted||!['choose_answer','select_stones'].includes(lesson.objective?.kind))return null;
  const replay=teacherReplay(state,explanation);
  return {text:assessment.why||replay?.steps[0]?.text||assessment.summary,replay};
 }
 if(progress?.status==='ended')return null;
 const index=moves.length-(moves.at(-1).color===state.initial_player?1:2);
 const move=moves[index],before=state.history?.[index]?.board;
 if(!before||!move||move.pass||move.color!==state.initial_player)return null;
 const continuing=state.history[index].lesson_attempted;
 const gate=isGate(lesson);
 if(continuing&&!assessment.proof&&(moves.length>4||(!gate&&lessonFamily(lesson)!=='live')))return null;
 const after=state.history[index+1]?.board||state.board;
 const mistake=!continuing&&state.lesson_attempted&&assessment.correct===null?wrongTry(lesson,moves):null;
 if(mistake)return wrongCoach(state,mistake,explanation);
 const reference=state.lesson_attempted?teacherReplay(state,explanation):null;
 const swap=reference?.gate_order&&sameMove(moves[0],reference.steps[2].move)&&
  (moves.length<=2||sameMove(moves[2],reference.steps[0].move)||assessment.proof);
 const order=swap?{initial_board:reference.initial_board,steps:reference.steps,gate_order:reference.gate_order,result:assessment.proof?.explanation}:
  assessment.correct===true?null:orderEvidence(reference,moves);
 if(continuing&&assessment.proof){
  const start=Math.max(0,moves.length-8);
  const steps=moves.slice(start).map((played,i)=>{
   const board=state.history[start+i+1]?.board||state.board;
   const detail=played.pass?{text:name(played.color)+'棋停一手。',marks:[]}:describeMove(state.history[start+i].board,board,played);
   return {move:played,board,...detail};
  });
  return {text:assessment.explanation,order,replay:{title:'你是怎样做到的',label:'我的走法',
   initial_board:state.history[start].board,size:state.size,steps,examples:[]}};
 }
 if(continuing)return order?{order}:null;
 const exact=reference&&moves.length===reference.steps.length&&moves.every((played,ply)=>sameMove(played,reference.steps[ply]?.move));
 const comparable=reference&&reference.source!=='history'&&moves.slice(0,index).every((played,ply)=>sameMove(played,reference.steps[ply]?.move));
 const expected=comparable?reference.steps[index]:null;
 const different=expected?.move&&!sameMove(move,expected.move);
 const target=gate&&reference?.steps.at(-1)?.move?gateFinish(reference,explanation):null;
 const focus=exact?target:different&&gate?nearby(expected.board,expected.move,3-move.color)[0]?.stones[0]:null;
 const actual=describeMove(before,after,move,focus);
 const steps=[{board:after,move,...actual}];
 let text=actual.text;
 if(index+1<moves.length){
  const reply=moves[index+1];
  if(!reply.pass)steps.push({board:state.board,move:reply,...describeMove(after,state.board,reply)});
  text=`${name(move.color)}棋刚下在${coord(move.x,move.y,before.length)}。${reply.pass?'对手停了一手。':steps[1].text}轮到你了。`;
  // Only the two moves just played are explained, so nothing ahead is given away.
  const notes=!state.lesson_attempted&&!lesson.id.startsWith('foundation-')?playedNotes(lesson,moves):null;
  if(notes){
   steps[0].text=notes[index].text;steps[1].text=notes[index+1].text;
   return {text:`${steps[0].text}${steps[1].text}轮到你了。`,insight:true,marks:steps[1].marks,
    replay:{title:'老师带你看这一手',label:'我下的',initial_board:before,size:before.length,steps,examples:[]}};
  }
 }else if(different&&focus){
  const escape=escapeExample(after,focus,3-move.color,[...state.history.map(item=>key(item.board)),key(after)]);
  if(escape&&escape.count>1){
   steps.push(escape);
   text=`${escape.text}换个方向打吃，能把它赶向你的棋子吗？`;
  }
 }
 if(assessment.correct===false)text=assessment.review?.explanation||assessment.explanation||text;
 if(assessment.correct===true&&!gate&&assessment.why&&assessment.why_title!=='书上正解的思路')text=assessment.why;
 const insight=assessment.correct===true&&!gate&&!exact&&!assessment.proof&&!lesson.id.startsWith('foundation-')?playedNotes(lesson,moves):null;
 if(insight){
  const same=reference&&sameMove(moves[0],reference.steps[0]?.move);
  steps[0].text=insight[index].text;
  text=(same&&index?insight[0].text:'')+insight[index].text;
 }
 if(lesson.id?.startsWith('foundation-'))text=foundationFeedback(lesson,assessment,after,steps,index)||text;
 const replay={title:'老师带你看这一手',label:'我下的',initial_board:before,size:before.length,steps,examples:[]};
 if(assessment.correct===true&&assessment.proof){
  text=assessment.explanation;
  steps.length=1;
  steps[0].text=text;
  const seen=[...state.history.map(frame=>key(frame.board)),key(after)];
  let board=after,color=3-move.color;
  for(const [x,y] of assessment.proof.line||[]){
   const next=play(board,x,y,color,seen).board,played={x,y,color};
   const detail=describeMove(board,next,played);
   steps.push({board:next,move:played,marks:detail.marks,text:`${name(color)}棋下在 ${coord(x,y,board.length)}。${detail.text}`});
   board=next;seen.push(key(board));color=3-color;
  }
  if(reference&&reference.source!=='history')replay.examples.push({title:'另一种走法',initial_board:reference.initial_board,steps:reference.steps});
  return {text,marks:steps[0].marks,replay};
 }
 if(reference&&reference.source!=='history'){
  if(!exact){
   replay.examples.push({title:'参考走法',initial_board:reference.initial_board,steps:reference.steps});
  }else if(assessment.correct===true){
   replay.steps=reference.steps;replay.initial_board=reference.initial_board;
   if(reference.continuation){
    text=reference.steps.at(-1).text;
    steps[0].marks=reference.steps.at(-1).marks;
    replay.continuation=reference.continuation;
   }
   if(target){
    const next=reference.steps[moves.length],enemy=name(3-move.color);
    const count=group(after,...target).liberties.length;
    if(!next)text=expected.text;
    else if(count===1&&group(next.board,...target).liberties.length===1)text=`你把${enemy}棋闷住了。它往外跑一步，还是只剩一口气，再堵住就能提走！`;
    else text=`圈里的${enemy}棋还有${count}口气。跟我看看怎么继续追。`;
    const contrast=reverseGate(before,move,target,state.history.map(item=>key(item.board)));
    if(contrast)replay.examples.push(contrast);
   }
  }
  const known=(reference.examples||[]).filter(example=>example.insight);
  if(known.length)replay.examples.push(...known);
  else if(!gate)replay.examples.push(...(reference.examples||[]).slice(0,2));
 }
 return {text,marks:steps[index+1<moves.length?1:0]?.marks||[],replay,...(order?{order}:{})};
}
