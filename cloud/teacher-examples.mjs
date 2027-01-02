import {clone,coord,group,key,neighbors,play,boardFor} from './rules.mjs';
import {eyeShape,walledAreas,lessonFamily} from './explain.mjs';
import {grade} from './curriculum.mjs';

const name=color=>color===1?'黑':'白';
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const at=(board,p)=>coord(p[0],p[1],board.length);
const eyeLabel=/^(眼|乙|丙|丁|眼\d+)$/;

export function eyePoints(board,owner){
 return walledAreas(board,owner).filter(area=>area.length===1&&eyeShape(board,owner,area[0])?.status==='true').map(area=>area[0]);
}

export function labelEyeFrame(board,owner,frame,points=eyePoints(board,owner)){
 if(points.length<2)return frame;
 const marks=(frame.marks||[]).filter(mark=>!eyeLabel.test(mark.label)&&!points.some(p=>p[0]===mark.x&&p[1]===mark.y));
 const legend=points.map((p,i)=>({label:'眼'+(i+1),text:at(board,p)+'，这一处是独立的空点。'}));
 return {...frame,marks:[...marks,...points.map(([x,y],i)=>({x,y,label:'眼'+(i+1)}))],legend};
}

// Compare the order of two moves in a small enclosed space. Both replies must
// actually be legal, and the final empty regions must differ after capture.
export function orderExamples(replay,owner,played){
 if(replay.steps.length!==3)return [];
 const [first,reply,last]=replay.steps.map(step=>step.move);
 if(!first||!reply||!last||first.pass||reply.pass||last.pass||
    first.color!==owner||reply.color!==3-owner||last.color!==owner)return [];
 const initial=replay.initial_board,ours=name(owner),theirs=name(3-owner);
 const choseReply=played&&played.x===reply.x&&played.y===reply.y;
 const alternate=choseReply?reply:last,remaining=choseReply?last:reply;
 let start;
 try{start=moveFrame(initial,{...alternate,color:owner});}catch{return [];}
 const area=walledAreas(start.board,owner,5).find(points=>
  points.length>=4&&points.filter(([x,y])=>!start.board[y][x]).length===2&&
  [first,remaining].every(m=>points.some(([x,y])=>x===m.x&&y===m.y&&!start.board[y][x])));
 if(!area)return [];
 const point=m=>coord(m.x,m.y,initial.length);
 const examples=[];
 for(const [response,take] of [[first,remaining],[remaining,first]]){
  let second,end;
  try{
   second=moveFrame(start.board,{...response,color:3-owner});
   end=moveFrame(second.board,{...take,color:owner});
  }catch{return [];}
  if(second.captured||end.captured!==area.length-1)return [];
  const spaces=enclosedSpaces(end.board,owner,area);
  if(spaces.flat().length!==end.captured)return [];
  const split=spaces.length>=2;
  const square=end.captured===4&&!split&&[0,1].every(i=>new Set(spaces[0].map(p=>p[i])).size===2);
  const labels=spaces.map(space=>space.map(p=>at(initial,p)).join('、'));
  const result=split?`${labels.join('、')} 分成了 ${spaces.length} 处眼位。`:
    `${labels[0]} 连成${square?'一块方四':'一片'}，还没有分成两只眼。`;
  const description=`试试先下 ${point(alternate)}。看${theirs}棋选哪个点，会怎样影响提子后的空位？`;
  second.text=`${theirs}棋下在 ${point(response)}。现在${ours}棋可以下在 ${point(take)} 提子。`;
  end.text=`${ours}棋下在 ${point(take)}，提掉 ${end.captured} 颗${theirs}子。${result}`;
  end.marks=spaces.flatMap((space,i)=>space.map(([x,y])=>({x,y,label:split?['甲','乙','丙','丁'][i]:'空'})));
  const steps=ruleFrames(initial,[{...start,text:description},second,end]);
  if(!steps)return [];
  examples.push({title:`${ours} ${point(alternate)} → ${theirs} ${point(response)}`,initial_board:initial,steps,split});
 }
 if(examples[0].split!==examples[1].split)return examples;
 return choseReply&&!examples[0].split?examples.slice(0,1):[];
}

// Show an example only when a legal reply and capture open two separate spaces.
export function eyeFinish(replay,owner){
 const last=replay.steps.at(-1),move=last?.move;
 if(!move||move.pass||move.color!==owner)return null;
 const board=last.board,liberties=group(board,move.x,move.y).liberties;
 const seen=[key(replay.initial_board),...replay.steps.map(step=>key(step.board))];
 const candidates=new Map(liberties.map(point=>[point.join(','),point]));
 for(const [x,y] of neighbors(board,move.x,move.y)){
  if(board[y][x]!==3-owner)continue;
  const enemy=group(board,x,y);
  if(enemy.liberties.length===1){
   const point=enemy.liberties[0];
   candidates.set(point.join(','),point);
  }
 }
 for(const take of candidates.values()){
  const trapped=[];
  for(const [x,y] of neighbors(board,...take)){
   if(board[y][x]!==3-owner||trapped.some(p=>same(p,[x,y])))continue;
   const enemy=group(board,x,y);
   if(enemy.liberties.length===1)trapped.push(...enemy.stones);
  }
  if(trapped.length<2)continue;
  for(const attack of liberties){
   if(same(take,attack))continue;
   let reply,result;
   try{
    reply=play(board,...attack,3-owner,seen);
    result=play(reply.board,...take,owner,[...seen,key(reply.board)]);
   }catch{continue;}
   if(reply.captured||result.captured!==trapped.length)continue;
   const eyes=eyePoints(result.board,owner).filter(point=>trapped.some(stone=>same(stone,point)));
   const spaces=enclosedSpaces(result.board,owner,trapped);
   const singleAndThree=eyes.length===1&&spaces.length===2&&trapped.length===4&&spaces.flat().length===4;
   if(eyes.length<2&&!singleAndThree)continue;
   const labels=eyes.map(point=>at(board,point)).join('、');
   const common=at(board,take),enemy=name(3-owner),ours=name(owner);
   const marks=trapped.map(([x,y])=>({x,y,label:'△'}));
   marks.push({x:take[0],y:take[1],label:'气'});
   const capture={board:result.board,move:{x:take[0],y:take[1],color:owner},
    text:`${ours}棋下在 ${common}，一次提掉 ${result.captured} 颗${enemy}子。`};
   if(eyes.length>=2){
    capture.text+=`${labels} 空了出来，形成了${eyes.length===2?"两":eyes.length}只分开的眼。`;
   }else{
    capture.text+=`${labels} 单独成眼，另外三个空点连在一起。看看 ${common} 这颗棋子怎样把两处眼位隔开。`;
    capture.marks=trapped.map(([x,y])=>({x,y,label:same([x,y],eyes[0])?'眼':'空'}));
   }
   return {
    text:`圈里的 ${trapped.length} 颗${enemy}子都只剩 ${common} 这一口气。先留着它们，看看对方再紧一口气会怎样。`,
    marks,
    steps:[
     {board:reply.board,move:{x:attack[0],y:attack[1],color:3-owner},marks,
      text:`如果${enemy}棋下在 ${at(board,attack)}，圈里的${enemy}子还是只有 ${common} 一口气。${ours}棋下在哪里能一起提掉它们？`},
     labelEyeFrame(result.board,owner,capture,eyes)
    ]
   };
  }
 }
 return null;
}

export function ruleFrames(initial,frames){
 let board=clone(initial);const seen=[key(board)],steps=[];
 for(const frame of frames){
  const move=frame.move;
  if(move&&!move.pass){
   try{board=play(board,move.x,move.y,move.color,seen).board;seen.push(key(board));}catch{return null;}
  }
  steps.push({...clone(frame),board:clone(board),move:move?clone(move):null});
 }
 return steps;
}

// Old private explanation rows keep their version. Repair their presentation while reading.
export function repairLessonExplanation(lesson,explanation,{force=false}={}){
 if(!explanation||lessonFamily(lesson)!=='live')return explanation;
 if(!force&&!(explanation.steps||[]).some(frame=>(frame.marks||[]).some(mark=>/^(眼|乙|丙|丁)$/.test(mark.label))))return explanation;
 const initial=boardFor(lesson),steps=ruleFrames(initial,explanation.steps||[]);
 if(!steps?.length)return explanation;
 const owner=lesson.to_play||1,last=steps.at(-1);
 const played=steps.filter(frame=>frame.move&&!frame.move.pass).map(frame=>[frame.move.x,frame.move.y]);
 const areas=walledAreas(initial,owner).filter(area=>area.some(p=>played.some(q=>same(p,q))));
 const points=eyePoints(last.board,owner).filter(p=>areas.some(area=>area.some(q=>same(p,q))));
 if(points.length<2)return explanation;
 const cannotFill=points.every(p=>{
  try{play(last.board,...p,3-owner);return false;}catch(error){return error.message.includes('没有气');}
 });
 const reason=cannotFill?`${name(3-owner)}棋现在填进这些点都没有气，也提不掉${name(owner)}子，所以不能直接落子。这里保住了分开的眼位。`:'';
 const summary=`${name(owner)}棋这一手后，${points.map((p,i)=>'眼'+(i+1)+'在'+at(last.board,p)).join('，')}。这${points.length}处空点互不相连。${reason}`;
 const out=clone(explanation);
 out.steps=steps.map(frame=>labelEyeFrame(frame.board,owner,frame,eyePoints(frame.board,owner).filter(p=>areas.some(area=>area.some(q=>same(p,q))))));
 out.steps.at(-1).text=summary;
 out.summary=[summary];
 out.checked_eye_summary=summary;
 out.why=summary;
 return out;
}

function moveFrame(board,move){
 if(move.pass)return {board:clone(board),move:clone(move),text:name(move.color)+'棋这次先不补这里，让对手下一手。',marks:[]};
 const result=play(board,move.x,move.y,move.color);
 const liberties=group(result.board,move.x,move.y).liberties;
 return {board:result.board,move:clone(move),text:`${name(move.color)}棋下在${coord(move.x,move.y,board.length)}。${result.captured?'提掉对方'+result.captured+'颗棋子。':''}这块${name(move.color)}棋现在有${liberties.length}口气。`,marks:liberties.map(([x,y])=>({x,y,label:'气'})),captured:result.captured};
}

function enclosedSpaces(board,owner,area){
 return walledAreas(board,owner).filter(space=>space.some(p=>area.some(q=>same(p,q))));
}

function localCaptureResult(initial,board,owner,area){
 const contains=(x,y)=>area.some(p=>p[0]===x&&p[1]===y);
 for(let y=0;y<board.length;y++)for(let x=0;x<board.length;x++)if(!contains(x,y)&&board[y][x]!==initial[y][x])return false;
 if(area.some(([x,y])=>board[y][x]===3-owner))return false;
 const empty=area.filter(([x,y])=>!board[y][x]);
 if(!empty.length)return false;
 const todo=[empty[0]],seen=new Set();
 while(todo.length){const p=todo.pop(),id=p.join(',');if(seen.has(id))continue;seen.add(id);for(const q of neighbors(board,...p))if(empty.some(r=>same(q,r)))todo.push(q);}
 return seen.size===empty.length;
}

function oneLineAfterInvasion(board,owner,area,initial,depth=3,seen=[key(board)],color=owner){
 if(depth===0)return null;
 const possible=area.filter(([x,y])=>!board[y][x]).flatMap(([x,y])=>{
  try{const frame=moveFrame(board,{x,y,color});if(seen.includes(key(frame.board)))return [];return [frame];}catch{return [];}
 });
 if(!possible.length)possible.push(moveFrame(board,{color,pass:true}));
 for(const frame of possible){
  if(color===owner&&frame.captured>0&&localCaptureResult(initial,frame.board,owner,area))return [frame];
  const rest=oneLineAfterInvasion(frame.board,owner,area,initial,depth-1,[...seen,key(frame.board)],3-color);
  if(rest)return [frame,...rest];
 }
 return null;
}

function eyeExamples(lesson,replay){
 if(lessonFamily(lesson)!=='live'||replay.steps.length!==1||!replay.steps[0].move)return [];
 const owner=lesson.to_play||1,last=replay.steps[0],points=(last.marks||[]).filter(mark=>/^眼\d+$/.test(mark.label)).map(mark=>[mark.x,mark.y]);
 if(points.length<2)return [];
 const first=last.move,initial=replay.initial_board,area=walledAreas(initial,owner).find(area=>area.length<=4&&area.every(([x,y])=>!initial[y][x])&&area.some(p=>same(p,[first.x,first.y])));
 const examples=[];
 for(const [i,p]of points.entries()){
  try{play(last.board,...p,3-owner);continue;}catch(error){if(!error.message.includes('没有气'))continue;}
  const label='眼'+(i+1),marks=(last.marks||[]).filter(mark=>mark.x!==p[0]||mark.y!==p[1]);
  const text=`试着让${name(3-owner)}棋下在${label}（${at(last.board,p)}）。它周围没有可供呼吸的空点，没有气，也提不掉${name(owner)}子，所以这一步不能落子。`;
  examples.push({title:`${name(3-owner)}棋能进${label}吗？`,outcome:`${name(3-owner)}棋下在${at(last.board,p)}没有气，不能落子。`,description:'从正确落子后的棋形看起。叉号是想下的位置。',initial_board:clone(last.board),steps:[{board:clone(last.board),move:null,text,marks:[...marks,{x:p[0],y:p[1],label:'×'}],legend:[{label:'×',text:`想下在${at(last.board,p)}，但这一步无气，不能落子。`}]}]});
 }
 if(examples.length>1){
  const steps=examples.flatMap(example=>example.steps);
  examples.splice(0,examples.length,{title:`${name(3-owner)}棋能填进这些眼吗？`,outcome:`这${steps.length}处空点，${name(3-owner)}棋现在都不能直接填。`,description:'逐点试一试。叉号表示想下的位置，棋子没有真正放进去。',initial_board:clone(last.board),steps});
 }
 if(!area)return examples;
 let invasion;
 try{invasion=moveFrame(initial,{x:first.x,y:first.y,color:3-owner});}catch{return examples;}
 const reply=oneLineAfterInvasion(invasion.board,owner,area,initial);
 if(reply){
  const skip=moveFrame(initial,{color:owner,pass:true});
  invasion.text=`${name(3-owner)}棋抢到${coord(first.x,first.y,initial.length)}，占住了中间要点。原来想做眼的空点挨着这颗${name(3-owner)}子，还没有围成分开的${name(owner)}眼。先看一种接法。`;
  const steps=[skip,invasion,...reply],end=steps.at(-1),spaces=enclosedSpaces(end.board,owner,area);
  end.text+=`剩下的空点${spaces[0].map(p=>at(end.board,p)).join('、')}连在一起，只算一处眼位。正确下法留下的${points.length}处独立空点，在这条变化里没有保住。整块棋后面能否在别处做活，还要继续看。`;
  examples.unshift({title:`如果${name(owner)}棋先不补这里`,outcome:`${name(3-owner)}棋先抢中间后，这条变化只留下一处相连的眼位。`,description:'把先手让给对手，比较同一个要点。后续展示一种合法应对。',initial_board:clone(initial),steps});
 }
 for(const p of area){
  if(same(p,[first.x,first.y]))continue;
  let wrong,invade;try{wrong=moveFrame(initial,{x:p[0],y:p[1],color:owner});invade=moveFrame(wrong.board,{x:first.x,y:first.y,color:3-owner});}catch{continue;}
  const follow=oneLineAfterInvasion(invade.board,owner,area,initial);
  if(!follow)continue;
  wrong.text=`如果${name(owner)}棋改下${at(initial,p)}，中间的${coord(first.x,first.y,initial.length)}还空着。`;
  invade.text=`${name(3-owner)}棋就可以抢占${coord(first.x,first.y,initial.length)}。继续看一种合法应对。`;
  const steps=[wrong,invade,...follow],end=steps.at(-1);
  end.text+='这条变化最后只留下一处相连的眼位，和正确下法的独立空点数不同。外围的死活还要另外判断。';
  examples.unshift({title:`改下${at(initial,p)}会怎样？`,outcome:`${name(3-owner)}棋抢到中间后，这条变化只留下一处眼位。`,description:'同一题换一个落点，再看对手怎样应。',initial_board:clone(initial),steps});break;
 }
 return examples;
}

function authorExamples(lesson,initial){
 const examples=[];let visited=0;
 function visit(node,board,color,line,seen){
  if(examples.length>=2||++visited>128)return;
  if(!node.children?.length){
   if(node.correct===false&&line.length){
    const steps=ruleFrames(initial,line);if(!steps)return;
    steps.at(-1).text+='这是原题作者明确标出的失败分支。';
    examples.push({title:'原题中的另一种下法'+(examples.length+1),outcome:'原题作者将这条完整变化标为失败。',description:'按原题收录的失败分支对照。',initial_board:clone(initial),steps});
   }
   return;
  }
  for(const child of node.children){
   let frame;try{frame=moveFrame(board,{x:child.move[0],y:child.move[1],color});}catch{continue;}
   if(seen.includes(key(frame.board)))continue;
   frame.text+=(child.explanation||'').replace(/参考变化：[黑白]\d+。\s*/g,'');
   visit(child,frame.board,3-color,[...line,frame],[...seen,key(frame.board)]);
  }
 }
 if(lesson.tree)visit(lesson.tree,initial,lesson.to_play||1,[],[key(initial)]);
 return examples;
}

function basicExamples(lesson,replay){
 if(lesson.tree||!lesson.objective?.targets?.length||replay.steps.length!==1||!replay.steps[0].move)return [];
 const examples=[],board=replay.initial_board,answer=replay.steps[0].move,owner=lesson.to_play||1;
 const candidates=[...lesson.objective.targets,[answer.x,answer.y]].flatMap(([x,y])=>[[x-1,y],[x+1,y],[x,y-1],[x,y+1]]);
 const seen=new Set();
 for(const [x,y]of candidates){
  const id=x+','+y;if(seen.has(id)||x===answer.x&&y===answer.y)continue;seen.add(id);
  let frame,fact;try{frame=moveFrame(board,{x,y,color:owner});fact=grade(lesson,board,frame.board,frame.move,frame.captured);}catch{continue;}
  if(fact.correct!==false)continue;
  frame.text=fact.summary+' '+(fact.explanation||'');
  const steps=[frame],responses=[];
  for(let row=0;row<board.length;row++)for(let col=0;col<board.length;col++){
   if(Math.abs(col-answer.x)+Math.abs(row-answer.y)>4)continue;
   try{const response=moveFrame(frame.board,{x:col,y:row,color:3-owner});if(response.captured>0)responses.push(response);}catch{}
  }
  responses.sort((a,b)=>b.captured-a.captured);
  if(responses.length){const response=responses[0];response.text='接着看对手一种合法应对。'+response.text;steps.push(response);}
  examples.push({title:'改下'+coord(x,y,board.length)+'会怎样？',description:'从原题出发换一手，按规则核对当前结果。',outcome:fact.summary,initial_board:clone(board),steps});
  if(examples.length===2)break;
 }
 return examples;
}

function firstPointExample(lesson,replay){
 const first=replay.steps.find(step=>step.move&&!step.move.pass)?.move;
 if(!first||first.color!==(lesson.to_play||1))return null;
 const initial=replay.initial_board,owner=first.color;
 let invasion;try{invasion=moveFrame(initial,{x:first.x,y:first.y,color:3-owner});}catch{return null;}
 const point=coord(first.x,first.y,initial.length);
 invasion.text=`如果先让${name(3-owner)}棋下在${point}，这个交叉点就被对手占住了。${name(owner)}棋原参考第一手不能再直接下在这里。`+(invasion.captured?'这一步还提掉了'+invasion.captured+'颗'+name(owner)+'子。':'');
 const steps=[moveFrame(initial,{color:owner,pass:true}),invasion];
 const replies=[];
 for(const [x,y]of neighbors(invasion.board,first.x,first.y)){
  try{const response=moveFrame(invasion.board,{x,y,color:owner});if(response.captured)replies.push(response);}catch{}
 }
 replies.sort((a,b)=>b.captured-a.captured);
 if(replies.length){replies[0].text='再看一种实际应对。'+replies[0].text;steps.push(replies[0]);}
 steps.at(-1).text+='这条变化只展示对手先占这一点后的局部结果，后续还需要继续计算。';
 return {title:`如果${name(3-owner)}棋先占${point}`,description:'先让对手走，再比较参考第一手还能否照走。',outcome:invasion.captured?`${name(3-owner)}棋先占${point}，立即提掉${invasion.captured}颗${name(owner)}子。`:`${point}被对手先占，参考第一手需要重新考虑。`,initial_board:clone(initial),steps};
}

export function comparisonExamples(lesson,replay,explanation){
 const examples=eyeExamples(lesson,replay),owner=lesson.to_play||1;
 for(const demo of explanation?.demos||[]){
  const initial=demo.from==='after'?replay.steps.at(-1).board:replay.initial_board;
  const steps=ruleFrames(initial,demo.frames||[]);
  if(steps?.length)examples.push({title:demo.title,...(demo.insight?{insight:true,outcome:demo.outcome}:{}),description:demo.description||(demo.from==='after'?'从参考解法的最后一手继续看。':'回到原题，比较另一种变化。'),initial_board:clone(initial),steps:steps.map(frame=>lessonFamily(lesson)==='live'?labelEyeFrame(frame.board,owner,frame):frame)});
 }
 examples.push(...authorExamples(lesson,replay.initial_board));
 if(examples.length<2)examples.push(...basicExamples(lesson,replay));
 if(!examples.length){const conditional=firstPointExample(lesson,replay);if(conditional)examples.push(conditional);}
 return examples.filter(example=>ruleFrames(example.initial_board,example.steps)!==null).slice(0,8);
}
