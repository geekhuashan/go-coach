// Teaching notes for multi-move problems: what the move is for, what the
// opponent does if it is missed, and how a tempting wrong move gets punished.
// lesson-insights.json holds offline KataGo evidence (moves and block fates
// that two networks agree on). Every sentence here is either a board fact
// recomputed through the app rules or a fate recorded in that evidence.
import {boardFor,coord,group,key,neighbors,play} from './rules.mjs';
import {walledAreas,referenceLine} from './explain.mjs';
import evidence from './lesson-insights.json' with {type:'json'};
import authorNotes from '../data/gogameguru/author-notes-zh.json' with {type:'json'};

const NAME={1:'黑',2:'白'};
const SETTLED=0.55;
const EMPTY='下在空处，先占住位置';
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const pid=p=>p.join(',');

function blocksNear(board,[x,y],color){
 const out=[];
 for(const [a,b] of neighbors(board,x,y))if(board[b][a]===color&&!out.some(g=>g.stones.some(s=>same(s,[a,b]))))out.push(group(board,a,b));
 return out;
}
function place(points,size){
 if(!points.length)return '';
 const mean=i=>points.reduce((sum,p)=>sum+p[i],0)/points.length,low=size/3,high=size-1-size/3;
 const x=mean(0)<low?'左':mean(0)>high?'右':'',y=mean(1)<low?'上':mean(1)>high?'下':'';
 return x&&y?x+y+'角':x||y?(x||y)+'边':'中间';
}

// Names the shape when the stone touches nothing: diagonal, one-point jump, knight's move.
function shape(board,[x,y],color){
 const has=pairs=>pairs.some(([dx,dy])=>board[y+dy]?.[x+dx]===color);
 const turn=(a,b)=>[[a,b],[a,-b],[-a,b],[-a,-b],[b,a],[b,-a],[-b,a],[-b,-a]];
 const clear=[[2,0],[-2,0],[0,2],[0,-2]].filter(([dx,dy])=>board[y+dy/2]?.[x+dx/2]===0);
 if(has(turn(1,1)))return `和旁边的${NAME[color]}棋斜着相连，这叫尖`;
 if(has(clear))return `和${NAME[color]}棋隔一格，这叫跳`;
 if(has(turn(2,1)))return `从${NAME[color]}棋旁边斜着伸出去，这叫飞`;
 return EMPTY;
}

// What the stone itself does, as facts read off the two boards.
export function moveFacts(before,after,[x,y],color,captured){
 const me=NAME[color],foe=NAME[3-color],facts=[],marks=[];
 const own=group(after,x,y),friends=blocksNear(before,[x,y],color),foes=blocksNear(after,[x,y],3-color);
 if(captured)facts.push(`提掉${captured}颗${foe}子`);
 const atari=foes.filter(g=>g.liberties.length===1);
 if(own.liberties.length===1&&!captured){
  let taken=false;
  try{const take=play(after,...own.liberties[0],3-color);taken=!take.board[y][x];}catch{}
  if(taken)facts.push(own.stones.length===1?'故意送一颗子，这叫扑':`这${own.stones.length}颗${me}子只剩一口气，对方可以提`);
 }
 if(atari.length>1)facts.push(`一手打吃${atari.length}块${foe}棋`);
 else if(atari.length)facts.push(`打吃${atari[0].stones.length}颗${foe}子`);
 if(friends.length>1)facts.push(`把${friends.length}块${me}棋连成一块`);
 const danger=friends.filter(g=>g.liberties.length===1);
 if(danger.length&&own.liberties.length>1)facts.push(`被打吃的${me}棋长到${own.liberties.length}口气`);
 const inside=owner=>walledAreas(before,owner,10).find(area=>area.some(p=>same(p,[x,y])));
 const theirs=!captured&&inside(3-color),mine=!theirs&&inside(color);
 if(theirs)facts.push(`点进${foe}棋围出的眼位里`);
 else if(mine){
  const parts=walledAreas(after,color,10).filter(area=>area.some(p=>mine.some(q=>same(p,q)))).length;
  if(parts>1)facts.push(`把${me}棋的眼位分成${parts}处`);
  else if(!facts.length)facts.push(`守住${me}棋自己的眼位`);
 }
 if(!facts.length){
  const tight=foes.filter(g=>g.liberties.length===2&&g.stones.length>1)[0];
  if(tight)facts.push(`把${tight.stones.length}颗${foe}子收紧到两口气`);
  else if(friends.length===1&&own.liberties.length>friends[0].liberties.length)facts.push(`往外长，气从${friends[0].liberties.length}口变成${own.liberties.length}口`);
  else if(foes.length&&friends.length)facts.push(`挡住${foe}棋`);
  else if(foes.length)facts.push(`紧住${foe}棋一口气`);
  else if(friends.length)facts.push(`向外扩一步`);
  else facts.push(shape(before,[x,y],color));
 }
 for(const g of atari)for(const [a,b] of g.liberties)marks.push({x:a,y:b,label:'气'});
 return {text:facts.slice(0,3).join('，'),marks,facts};
}

// Replays a line; stops quietly at the first move the rules refuse.
function replay(board,moves,color,seen=[key(board)]){
 const frames=[];
 for(const move of moves){
  let result;
  try{result=play(board,...move,color,seen);}catch{break;}
  frames.push({move,color,before:board,board:result.board,captured:result.captured});
  board=result.board;seen=[...seen,key(board)];color=3-color;
 }
 return frames;
}

// Engine lines wander off once the fight is over. Keep the local part only.
function local(lesson,board,moves,fates){
 const points=[];
 (function walk(node){for(const child of node.children||[]){points.push(child.move);walk(child);}})(lesson.tree);
 for(const [x,y] of fates)if(board[y][x])points.push(...group(board,x,y).stones);
 const near=([x,y])=>points.some(([a,b])=>Math.abs(a-x)<=1&&Math.abs(b-y)<=1);
 const end=moves.findIndex(move=>!near(move));
 return (end<0?moves:moves.slice(0,end)).slice(0,9);
}

// Blocks whose fate the evidence settles one way with the answer and the other way without.
function outcome(lesson,board,fates){
 const me=lesson.to_play||1,saved=[],killed=[];
 for(const [x,y,good,bad] of fates||[]){
  const block=group(board,x,y).stones;
  if(board[y][x]===me){if(good>=SETTLED&&bad<=-SETTLED/2)saved.push(...block);}
  else if(good<=-SETTLED&&bad>=SETTLED/2)killed.push(...block);
 }
 return {saved,killed};
}
const where=(points,size)=>place(points,size)+'的';
const stones=(points,color,size,beside=[])=>(beside.length&&where(beside,size)===where(points,size)?'':where(points,size))+(points.length>5?`${NAME[color]}棋`:`${points.length}颗${NAME[color]}子`);
// A handful of stones that change hands along the way is not what the problem is about.
function focus({saved,killed}){
 if(killed.length>=6&&saved.length*2<killed.length)return {saved:[],killed};
 if(saved.length>=6&&killed.length*4<saved.length)return {saved,killed:[]};
 return {saved,killed};
}

function failure(lesson,board,fates){
 const me=lesson.to_play||1,{saved,killed}=focus(outcome(lesson,board,fates)),size=board.length,parts=[];
 if(killed.length)parts.push(`${stones(killed,3-me,size)}就${killed.length>5?'杀':'吃'}不掉了`);
 if(saved.length)parts.push(`${stones(saved,me,size,killed)}${killed.length?'也':'就'}保不住了`);
 return parts.join('，');
}

function noteFor(id,moves){return authorNotes.lessons[id]?.find(note=>note.moves.length===moves.length&&note.moves.every((p,i)=>same(p,moves[i])))?.text||'';}

const cache=new Map();
// The theme decides the chapter, the goal becomes the question the learner reads.
export function lessonTheme(lesson){
 const record=evidence.lessons[lesson?.id];
 if(!record||!lesson.tree||!lesson.stones)return null;
 if(cache.has(lesson.id))return cache.get(lesson.id);
 const board=boardFor(lesson),me=lesson.to_play||1,note=noteFor(lesson.id,record.line),size=board.length;
 const merged=new Map();
 for(const fate of [record.skip,...(record.wrong||[])].flatMap(item=>item?.fates||[]))if(!merged.has(pid(fate)))merged.set(fate.slice(0,2).join(),fate);
 const {saved,killed}=focus(outcome(lesson,board,[...merged.values()])),goals=[];
 const enclosed=killed.length>=6;
 if(killed.length)goals.push(`${enclosed?'杀掉':'吃掉'}${stones(killed,3-me,size)}`);
 if(saved.length)goals.push(`${killed.length?'救出':'救活'}${stones(saved,me,size,killed)}`);
 const ko=/打劫|紧劫|万年劫|的劫/.test(note)&&!/不用打劫|躲开打劫|避开打劫/.test(note),seki=/双活/.test(note)&&!/暂时双活/.test(note);
 const name=ko?'打劫':seki?'双活':killed.length&&saved.length?'对杀':enclosed?'杀棋':killed.length?'吃子':saved.length?'做活':'综合攻防';
 const theme={name,goal:goals.join('，'),ko,seki};
 cache.set(lesson.id,theme);return theme;
}

const HINTS={
 做活:'先看自己的眼位能不能再大一点，再找能分成两只眼的那个点。',
 杀棋:'先从外面缩小对方的眼位，再想对方最想下在哪里，抢先占住。',
 吃子:'数一数目标的气，再看它往哪边跑。能堵住出路的点先试。',
 对杀:'两边各数一遍气。谁的气少，谁就危险。找能一手紧气又不丢气的点。',
 打劫:'直接做活或直接杀都不成的时候，看看能不能逼成打劫。',
 双活:'两只眼做不出来时，看看能不能让双方谁都不敢先动手。',
 综合攻防:'先想对手最想下哪里，再看你下在那里会怎样。',
};
// Replaces only the importer's generic wording; ids, positions and answers stay untouched.
export function teachingLesson(lesson){
 if(lesson.source?.kind!=='licensed')return lesson;
 const theme=lessonTheme(lesson);if(!theme)return lesson;
 const side=NAME[lesson.to_play||1],extra=theme.ko?'走成打劫就算完成。':theme.seki?'走成双活就算完成。':'';
 return {...lesson,theme:theme.name,prompt:`${side}先。${theme.goal||'找出这里最好的一手'}。${extra}`,hint:HINTS[theme.name]};
}

function contrast(lesson,board,item,{title,lead,start}){
 const me=lesson.to_play||1,size=board.length,frames=[...start.frames];
 if(!item.lesser&&!failure(lesson,board,item.fates))return null;
 const reply=item.lesser?item.reply.slice(0,15):local(lesson,board,item.reply,item.fates||[]);
 if(!reply.length)return null;
 const played=replay(start.board,reply,3-me,start.seen);
 if(!played.length)return null;
 const answer=evidence.lessons[lesson.id].line[0];
 played.forEach((frame,index)=>{
  const fact=moveFacts(frame.before,frame.board,frame.move,frame.color,frame.captured),at=coord(...frame.move,size);
  const point=index===0&&same(frame.move,answer)?'，正好抢走了最要紧的点':'';
  frames.push({move:{x:frame.move[0],y:frame.move[1],color:frame.color},text:`${NAME[frame.color]}棋${index?'':'就'}下在 ${at}${point}${fact.text===EMPTY?'':`：${fact.text}`}。`,marks:fact.marks});
 });
 const result=item.lesser?`这样走只能变成${item.lesser==='ko'?'打劫':'双活'}，原题还有更好的结果。`:`这样一来，${failure(lesson,board,item.fates)}。`;
 frames.at(-1).text+=result;
 return {title,from:'start',insight:true,outcome:lead+result,
  description:item.lesser?'原题作者画出的另一种走法。':`${item.author?'原题作者也画过这种走法。':''}后面的应手由 KataGo 推算，是其中一种走法。`,frames};
}

const insights=new WeakMap();
export function lessonInsight(lesson){
 if(!lesson||typeof lesson!=='object')return null;
 if(!insights.has(lesson))insights.set(lesson,buildInsight(lesson));
 return insights.get(lesson);
}
function buildInsight(lesson){
 const record=evidence.lessons[lesson?.id];
 if(!record||!lesson.tree)return null;
 const line=(referenceLine(lesson)||[]).map(({x,y})=>[x,y]);
 // Stored evidence belongs to one exact line; an edited answer silently drops it.
 if(line.length!==record.line.length||!line.every((p,i)=>same(p,record.line[i])))return null;
 const board=boardFor(lesson),me=lesson.to_play||1,size=board.length,theme=lessonTheme(lesson);
 const played=replay(board,line,me);if(played.length!==line.length)return null;
 const mine=NAME[me],foe=NAME[3-me],at=p=>coord(...p,size),first=line[0],demos=[];
 // The point the opponent also takes after a wrong try is the one to remember.
 const vital=(record.wrong||[]).find(item=>!item.lesser&&same(item.reply[0],first)),shared=vital||record.skip&&same(record.skip.reply[0],first);
 // A try whose only cost is a stray stone says little about the problem itself.
 const cost=item=>{const {saved,killed}=outcome(lesson,board,item.fates);return saved.length+killed.length;};
 const stake=Math.max(0,...[record.skip,...(record.wrong||[])].filter(item=>item?.fates).map(cost));
 const nearby=point=>local(lesson,board,[point],record.skip?.fates||[]).length>0;
 const skip=record.skip&&failure(lesson,board,record.skip.fates)&&local(lesson,board,record.skip.reply,record.skip.fates);
 const original=lesson.source?.kind==='original'&&!/^ggg-/.test(lesson.id);
 let node=lesson.tree;
 const steps=played.map((frame,index)=>{
  const fact=moveFacts(frame.before,frame.board,frame.move,frame.color,frame.captured),here=at(frame.move),last=index===played.length-1;
  const siblings=(node.children||[]).map(c=>c.move).filter(p=>!same(p,frame.move));
  node=node.children.find(c=>same(c.move,frame.move));
  const authored=original&&node.explanation?node.explanation.replace(/。?$/,'。'):'';
  let text=fact.text===EMPTY&&index===0&&shared?`${NAME[frame.color]}棋下在 ${here}，抢先占住双方都要的点。`:`${NAME[frame.color]}棋下在 ${here}，${fact.text}。`;
  if(authored)text=`${NAME[frame.color]}棋下在 ${here}。${authored}`;
  if(index===0&&skip?.length){
   text+=same(skip[0],first)?`这里双方都想要。${mine}棋不下，${foe}棋就会抢在 ${here}，${failure(lesson,board,record.skip.fates)}。`:
    `这手不能等。${mine}棋不下，${foe}棋就下 ${at(skip[0])}，${failure(lesson,board,record.skip.fates)}。${vital?`${mine}棋要是改下 ${at(vital.move)}，${foe}棋也会来抢 ${here}。`:''}`;
  }else if(frame.color===me&&index&&record.steps?.[index]){
   const danger=record.steps[index][0];
   text+=same(danger,frame.move)?`这里也是${foe}棋想抢的点，不能让给它。`:nearby(danger)?`这手不能省，不然${foe}棋会下在 ${at(danger)}。`:'这手也不能省。';
  }else if(frame.color!==me&&siblings.length)text+=`${foe}棋也可以改下 ${siblings.slice(0,2).map(at).join(' 或 ')}，${mine}棋要跟着换应法。`;
  if(last){
   const note=noteFor(lesson.id,line);
   if(note)text+=note;
   else if(theme.ko)text+='结果是打劫。';
   else if(theme.goal&&frame.color===me&&!frame.captured)text+=`到这里，就能${theme.goal}。`;
  }
  return {move:{x:frame.move[0],y:frame.move[1],color:frame.color},text,insight:true,marks:fact.marks};
 });
 const seen=[key(board)];
 for(const item of record.wrong||[]){
  if(!item.lesser&&cost(item)*3<stake)continue;
  const [trial]=replay(board,[item.move],me);if(!trial)continue;
  const fact=moveFacts(board,trial.board,item.move,me,trial.captured),here=at(item.move);
  const demo=contrast(lesson,board,item,{title:`改下 ${here} 呢？`,lead:`${mine}棋下在 ${here}，${foe}棋应在 ${at(item.reply[0])}。`,
   start:{board:trial.board,seen:[...seen,key(trial.board)],frames:[{move:{x:item.move[0],y:item.move[1],color:me},text:`换成下在 ${here}：${fact.text}。看起来也行，${foe}棋会怎么应？`,marks:fact.marks}]}});
  if(demo)demos.push({...demo,wrong:item.move,reply:item.reply[0]});
 }
 if(skip?.length){
  const demo=contrast(lesson,board,record.skip,{title:`${mine}棋不下呢？`,lead:`${foe}棋先下 ${at(skip[0])}。`,
   start:{board,seen,frames:[{move:{pass:true,color:me},text:`假如${mine}棋先去别处，这里让${foe}棋先下，会怎样？`,marks:[]}]}});
  if(demo)demos.push(demo);
 }
 const end=played.at(-1),turn=3-end.color,follow=local(lesson,board,record.follow||[],record.skip?.fates||record.wrong?.[0]?.fates||[]);
 const after=follow.length>1&&turn!==me&&!theme.ko?replay(end.board,follow,turn,[key(board),...played.map(f=>key(f.board))]):[];
 if(after.length>1&&!original&&theme.goal){
  const frames=after.map((frame,index)=>{
   const fact=moveFacts(frame.before,frame.board,frame.move,frame.color,frame.captured);
   return {move:{x:frame.move[0],y:frame.move[1],color:frame.color},text:`${index?'':`假如${foe}棋还想试一试，`}${NAME[frame.color]}棋下在 ${at(frame.move)}：${fact.text}。`,marks:fact.marks};
  });
  frames.at(-1).text+=`${mine}棋跟着应就行，还是能${theme.goal}。`;
  demos.push({title:`${foe}棋再挣扎呢？`,from:'after',insight:true,description:'从正解最后一手接着看，后面的应手由 KataGo 推算。',outcome:'',frames});
 }
 return {version:1,family:'insight',insight:true,theme:theme.name,why:steps.length>1?steps[0].text+steps.at(-1).text:steps[0].text,steps,demos,summary:[]};
}

// The learner's first move, when the evidence already knows how it gets punished.
export function wrongTry(lesson,moves){
 if(!moves?.length||moves.length>2||moves[0].pass)return null;
 const demo=lessonInsight(lesson)?.demos.find(item=>item.wrong&&same(item.wrong,[moves[0].x,moves[0].y]));
 if(!demo)return null;
 if(moves[1]&&(moves[1].pass||!same(demo.reply,[moves[1].x,moves[1].y])))return null;
 return demo;
}

// Notes for a line the learner really played. Shared plies keep the full note;
// after another accepted branch only board facts and the author's remark remain.
export function playedNotes(lesson,moves){
 const insight=lessonInsight(lesson);
 if(!insight||moves.some(move=>move.pass))return null;
 const points=moves.map(({x,y})=>[x,y]),board=boardFor(lesson),frames=replay(board,points,lesson.to_play||1);
 if(frames.length!==points.length)return null;
 let shared=true;
 return frames.map((frame,index)=>{
  const step=insight.steps[index];
  shared&&=!!step&&same([step.move.x,step.move.y],frame.move);
  if(shared)return {text:step.text,marks:step.marks};
  const fact=moveFacts(frame.before,frame.board,frame.move,frame.color,frame.captured);
  return {text:`${NAME[frame.color]}棋下在 ${coord(...frame.move,board.length)}，${fact.text}。${noteFor(lesson.id,points.slice(0,index+1))}`,marks:fact.marks};
 });
}
