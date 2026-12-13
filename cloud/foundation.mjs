import {boardFor,group} from './rules.mjs';
import {forkLessons} from './foundation-forks.mjs';
import {ladderLessons} from './foundation-ladders.mjs';

function position(type,number,title,prompt,hint,black,white,targets,objective){
 const concept={warmup:'liberties',connect:'connection',cut:'cutting'}[type];
 const skill=type==='warmup'?(objective.kind==='choose_answer'?'escape':'capture'):type;
 return {
  id:`foundation-${type}-${String(number).padStart(2,'0')}`,title,prompt,hint,concept,skill,
  size:9,to_play:1,sequence:false,difficulty:number>3&&type!=='warmup'?2:1,
  source:{kind:'original',title:'基础闯关',problem:String(number)},
  stones:[...black.map(([x,y])=>({x,y,color:1})),...white.map(([x,y])=>({x,y,color:2}))],
  marks:targets.map(([x,y])=>({x,y,label:'▲'})),objective:{targets,...objective},
 };
}
function count(number,title,hint,black,white){
 const lesson=position('warmup',number,title,'数一数，▲ 所在的整块黑棋有几口气？',hint,black,white,[black[0]],{kind:'choose_answer'});
 lesson.choices=[1,2,3,4,5,6].map(count=>({id:String(count),label:`${count} 口气`}));
 lesson.objective.answer=String(group(boardFor(lesson),...black[0]).liberties.length);
 return lesson;
}
function connect(number,title,hint,black,white,targets){
 return position('connect',number,title,'黑先。下一手，把标着 ▲ 的黑棋连成一块。',hint,black,white,targets,{kind:'connect'});
}
function cut(number,title,hint,white,black,targets,point){
 return position('cut',number,title,'黑先。抢占一个点，让标着 ▲ 的白棋不能一手连成一块。',hint,black,white,targets,{kind:'cut',point});
}
export const foundationLessons=[
 count(1,'棋盘中央的一颗子','手指沿着线往上、下、左、右各走一步。斜着的空点不算。',[[4,4]],[]),
 count(2,'边上的气','棋盘外面没有气，白棋占住的点也不能算。',[[5,0]],[[4,0]]),
 count(3,'一起呼吸的三颗子','沿着弯弯的黑棋找空点。拐角里那个空点挨着两颗子，也只数一次。',[[0,1],[0,0],[1,0]],[]),
 position('warmup',4,'堵住最后一口气','黑先。找到 ▲ 白棋仅剩的气，提掉它。','看一看白棋上下左右，哪一边还空着？',[[3,4],[4,3],[5,4]],[[4,4]],[[4,4]],{kind:'capture'}),
 position('warmup',5,'一手提一串','黑先。两颗白棋连着，怎样把它们一起提走？','沿着边线看完整串白棋。它们共用最后一口气。',[[3,8],[4,7],[5,7]],[[4,8],[5,8]],[[4,8],[5,8]],{kind:'capture'}),
 connect(1,'搭一座小桥','从两颗黑子出发，沿横线各走一步，在哪里碰头？',[[3,4],[5,4]],[],[[3,4],[5,4]]),
 connect(2,'斜着还没连上','斜着的两颗黑子之间有两个拐角，白棋占了其中一个。',[[2,2],[3,3]],[[2,3]],[[2,2],[3,3]]),
 connect(3,'把两队接起来','沿着 ▲ 找到这两队黑棋的队尾，看看哪里只差一步。',[[4,1],[4,2],[4,4],[5,4],[6,4]],[[3,2],[5,3]],[[4,1],[6,4]]),
 connect(4,'救出角上的伙伴','角上的黑子只剩一口气。能让它和边上的伙伴共用气吗？',[[0,0],[2,0],[2,1]],[[0,1],[1,1],[3,0]],[[0,0],[2,1]]),
 connect(5,'三队会合','试着找一个空点，它的三个方向都挨着黑棋。',[[3,5],[4,4],[5,5],[6,5]],[[3,4],[4,6],[5,4]],[[3,5],[4,4],[6,5]]),
 cut(1,'不让白棋搭桥','假如轮到白棋，它会下在哪里把两颗子接上？',[[4,2],[4,4]],[[3,3]],[[4,2],[4,4]],[4,3]),
 cut(2,'抢先占住拐角','一处拐角已经是黑棋了，另一处也要抢先占住。',[[5,4],[6,5]],[[5,5],[6,3]],[[5,4],[6,5]],[6,4]),
 cut(3,'别只看三角','从 ▲ 沿白棋走到队尾，再找两队共用的空点。',[[1,3],[2,3],[2,4],[4,4],[4,5]],[[3,5],[1,4]],[[1,3],[4,5]],[3,4]),
 cut(4,'守住边线','白棋想在边线上连起来。黑棋从哪儿伸下来能挡住它？',[[3,8],[3,7],[5,8],[6,8]],[[4,7],[5,7],[2,8]],[[3,7],[6,8]],[4,8]),
 cut(5,'三条路的交点','如果白棋只下一手就能连起三队，那个点一定挨着每一队。',[[2,3],[3,2],[3,1],[4,3],[4,4]],[[3,4],[2,2],[4,2]],[[2,3],[3,1],[4,4]],[3,3]),
 ...forkLessons,...ladderLessons,
];

export function foundationExplanation(lesson){
 if(lesson.objective.kind==='choose_answer'){
  const {liberties}=group(boardFor(lesson),...lesson.objective.targets[0]);
  const why=`${lesson.hint} 数一数标着「气」的空点，一共有${liberties.length}口气。`;
  return {why,steps:[{text:why,marks:liberties.map(([x,y])=>({x,y,label:'气'}))}],demos:[]};
 }
 if(!lesson.tree)return null;
 const steps=[];
 for(let node=lesson.tree.children[0];node;node=node.children[0]){
  const [x,y]=node.move;
  steps.push({move:{x,y,color:steps.length%2?2:1},text:node.explanation,marks:[]});
 }
 return {steps,demos:[]};
}
