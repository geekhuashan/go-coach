import {coord,group,key,neighbors,play} from './rules.mjs';
import {bookLabels} from './study-path.mjs';

const same=([left,top],[right,bottom])=>left===right&&top===bottom;
const contains=(points,point)=>points.some(other=>same(other,point));
const stone=(board,[column,row])=>board[row][column];
const name=color=>color===1?'黑':'白';
const gates=new Set(['闷吃','制造闷吃','门吃','制造门吃','关门吃','gate']);
const life=new Set(['做眼','做完整眼','三格眼位','四格眼位','五格六格眼位','直四曲四','做眼综合运用']);

function candidate(board,point,color,seen){
 try{return play(board,...point,color,seen).board;}catch{return null;}
}

function gateTarget(state,node){
 const before=state.history.at(-1).board,defender=state.to_play;
 let focus;
 for(const branch of node.children){
  if(!branch.correct||branch.children?.length)return null;
  const adjacent=neighbors(before,...branch.move).filter(point=>stone(before,point)===defender);
  if(adjacent.some(point=>group(before,...point).liberties.length===1))return null;
  const targets=adjacent.filter(point=>group(before,...point).liberties.length===2);
  if(!targets.length)return null;
  focus??=targets[0];
  const block=group(before,...focus);
  if(state.lesson.marks?.some(({x,y})=>before[y][x]===defender&&!contains(block.stones,[x,y])))return null;
  if(!targets.every(point=>contains(block.stones,point))||!contains(block.liberties,branch.move))return null;
 }
 return focus;
}

function groups(board,color){
 const blocks=[],visited=new Set();
 for(const [row,line] of board.entries())for(const [column,value] of line.entries()){
  if(value!==color||visited.has(`${column},${row}`))continue;
  const block=group(board,column,row);
  blocks.push(block);
  for(const member of block.stones)visited.add(String(member));
 }
 return blocks;
}

function solidEyes(board,block){
 const members=new Set(block.stones.map(String));
 return block.liberties.filter(point=>neighbors(board,...point).every(other=>members.has(String(other))));
}

function shapeProof(state,concept){
 const {board,initial_player:color,history,last_move:move}=state;
 if(!life.has(concept)&&concept!=='连接')return null;
 const before=history.at(-1).board,own=groups(before,color);
 const joined=group(board,move.x,move.y);
 if(!own.length||!own.every(block=>contains(joined.stones,block.stones[0])))return null;
 if(concept==='连接'){
  if(own.length<2||joined.liberties.length<2)return null;
  return {kind:'connection',explanation:`这手把原来的 ${own.length} 块${name(color)}棋直接连成了一块，共有 ${joined.liberties.length} 口气。`};
 }
 if(own.some(block=>solidEyes(before,block).length>=2))return null;
 const eyes=solidEyes(board,joined);
 if(eyes.length<2)return null;
 const places=eyes.slice(0,2).map(point=>coord(...point,board.length));
 return {kind:'life',explanation:`这块${name(color)}棋在 ${places.join(' 和 ')} 各围出了一只独立的眼。对手无法同时填掉这两口气。`};
}

function defenses(board,block,attacker){
 const points=new Map(),visited=new Set();
 for(const liberty of block.liberties)points.set(String(liberty),liberty);
 for(const position of block.stones){
  for(const point of neighbors(board,...position)){
   if(stone(board,point)!==attacker||visited.has(String(point)))continue;
   const adjacent=group(board,...point);
   for(const member of adjacent.stones)visited.add(String(member));
   if(adjacent.liberties.length===1){
    const [capture]=adjacent.liberties;
    points.set(String(capture),capture);
   }
  }
 }
 return [...points.values()];
}

function finish(board,targets,any,attacker,seen){
 for(const target of targets){
  const {liberties}=group(board,...target);
  if(liberties.length!==1)continue;
  const next=candidate(board,liberties[0],attacker,seen);
  if(next&&!stone(next,target)&&(any||targets.every(point=>!stone(next,point))))return liberties[0];
 }
 return null;
}

function forcedLine(board,attacker,targets,any,seen,depth,budget){
 if(depth<=0||--budget.left<0)return null;
 const direct=finish(board,targets,any,attacker,seen);
 if(!direct)return null;
 const replies=new Map();
 for(const point of targets){
  const block=group(board,...point);
  if(block.liberties.length!==1||!same(block.liberties[0],direct))continue;
  for(const defense of defenses(board,block,attacker))replies.set(String(defense),defense);
 }
 let line=[],chase=false;
 for(const reply of replies.values()){
  const next=candidate(board,reply,3-attacker,seen);
  if(!next)continue;
  const past=[...seen,key(next)];
  const capture=finish(next,targets,any,attacker,past);
  let branch=capture?[reply,capture]:null;
  if(!branch&&targets.length===1){
   const block=group(next,...targets[0]);
   if(block.liberties.length!==2)return null;
   for(const attack of block.liberties){
    const pressed=candidate(next,attack,attacker,past);
    if(!pressed)continue;
    const continuation=forcedLine(pressed,attacker,targets,any,[...past,key(pressed)],depth-1,budget);
    if(continuation){branch=[reply,attack,...continuation.line];chase=true;break;}
   }
  }
  if(!branch)return null;
  if(branch.length>line.length||branch.length===line.length&&(!capture||!chase&&same(reply,direct)))line=branch;
 }
 return {direct,line,chase};
}

// A three-ply answer can be reached by playing the two attacking moves in
// reverse order. Replay it first: swapping coordinates alone ignores captures.
function shortAnswer(lesson,initial){
 if(!lesson?.sequence||lesson.objective?.kind!=='authored_solution')return null;
 const moves=[],boards=[initial],seen=[key(initial)];
 let node=lesson.tree,color=lesson.to_play||1;
 for(let index=0;index<3;index++){
  if(node?.children?.length!==1)return null;
  node=node.children[0];
  let next;
  try{next=play(boards.at(-1),...node.move,color,seen);}catch{return null;}
  if(next.captured)return null;
  moves.push(node.move);
  boards.push(next.board);
  seen.push(key(next.board));
  color=3-color;
 }
 return node.correct===true&&!node.children?.length?{moves,boards,seen}:null;
}

function atariTarget(board,move,defender){
 const adjacent=neighbors(board,...move).filter(point=>stone(board,point)===defender);
 const threats=adjacent.map(point=>group(board,...point)).filter(block=>block.liberties.length===1);
 const target=threats[0];
 if(!target||threats.some(block=>!contains(target.stones,block.stones[0])))return null;
 return target;
}

// Infer an unmarked target only when the final move traps one original
// block and every legal escape or neighbouring countercapture fails at once.
function trappedBlock(lesson,answer){
 if(!gates.has(bookLabels(lesson).concept))return null;
 const {boards,moves,seen}=answer,attacker=lesson.to_play||1,defender=3-attacker;
 const block=atariTarget(boards[3],moves[2],defender);
 if(!block||!block.stones.every(point=>stone(boards[0],point)===defender))return null;
 if(lesson.marks?.some(({x,y})=>boards[0][y][x]===defender&&!contains(block.stones,[x,y])))return null;
 const [focus]=block.stones;
 return forcedLine(boards[3],attacker,[focus],false,seen,1,{left:1})?block:null;
}

export function gateOrder(lesson,initial){
 if(!gates.has(bookLabels(lesson).concept))return null;
 const answer=shortAnswer(lesson,initial);
 if(!answer)return null;
 const {moves:[first,reply,last],boards}=answer,attacker=lesson.to_play||1;
 const target=trappedBlock(lesson,answer);
 const side=atariTarget(boards[1],first,3-attacker);
 if(!target||!side||!same(side.liberties[0],reply)||contains(target.stones,side.stones[0]))return null;
 const early=candidate(initial,last,attacker,[key(initial)]);
 if(!early)return null;
 const seen=[key(initial),key(early)];
 const sameReply=candidate(early,reply,3-attacker,seen);
 if(!sameReply)return null;
 const final=candidate(sameReply,first,attacker,[...seen,key(sameReply)]);
 if(!final||key(final)!==answer.seen[3])return null;
 const escape=candidate(early,first,3-attacker,seen);
 if(!escape)return null;
 const joined=group(escape,...first);
 if(joined.liberties.length<3||![...target.stones,...side.stones].every(point=>contains(joined.stones,point)))return null;
 return {target:target.stones[0],side:side.stones[0]};
}

export function reorderedProof(state,captured){
 const {lesson,initial_board,initial_player:attacker,moves,board,history}=state;
 if(moves.length<3||(moves.length>3&&!captured)||moves[1].pass)return null;
 const answer=shortAnswer(lesson,initial_board);
 if(!answer)return null;
 const [first,reply,last]=answer.moves;
 const matches=(move,point,color)=>!move.pass&&move.color===color&&same([move.x,move.y],point);
 if(!matches(moves[0],last,attacker)||!matches(moves[2],first,attacker))return null;
 const at=point=>coord(...point,board.length);
 if(moves.length===3&&matches(moves[1],reply,3-attacker)&&key(board)===answer.seen[3]){
  return {kind:'transposition',explanation:`你先下 ${at(last)}，${name(3-attacker)}棋应在 ${at(reply)}，你再下 ${at(first)}。这次两手换了顺序，最后的棋形和参考答案完全一样。`};
 }
 const target=trappedBlock(lesson,answer);
 if(!target||!target.stones.every(point=>history.every(frame=>stone(frame.board,point)===3-attacker)))return null;
 if(captured&&target.stones.every(point=>!stone(board,point))){
  const move=moves.at(-1);
  return {kind:'capture',explanation:`你在 ${at([move.x,move.y])} 提掉了目标里的 ${target.stones.length} 颗${name(3-attacker)}子，完成了这道题。`};
 }
 if(moves.length!==3)return null;
 const focus=target.stones[0],seen=[...history.map(frame=>key(frame.board)),key(board)];
 const proof=forcedLine(board,attacker,[focus],false,seen,1,{left:1});
 if(!proof)return null;
 return {kind:'forced_capture',line:proof.line,explanation:`这次换了顺序也闷住了目标棋。它只剩 ${at(proof.direct)} 一口气，已经逃不掉了。`};
}

export function goalProof(state,node){
 const {lesson,board,to_play:defender,initial_player:attacker,history}=state;
 const {kind}=lesson.objective,concept=bookLabels(lesson).concept;
 let targets;
 if(kind==='authored_solution'){
  if(gates.has(concept)){
   const focus=gateTarget(state,node);
   if(!focus)return null;
   targets=[focus];
  }else if(concept==='杀棋'){
   const enemy=groups(state.initial_board,defender);
   if(enemy.length!==1)return null;
   targets=[enemy[0].stones[0]];
  }else return shapeProof(state,concept);
 }else if(kind==='capture'||kind==='capture_any'){
  targets=lesson.objective.targets.filter(point=>history.every(frame=>stone(frame.board,point)===defender));
 }else return null;
 if(!targets.length||kind==='authored_solution'&&targets.some(point=>history.some(frame=>stone(frame.board,point)!==defender)))return null;
 if(targets.every(point=>!stone(board,point)))return {kind:'capture',explanation:'你已经把目标棋块完整提掉了。'};
 const before=history.at(-1).board,any=kind==='capture_any';
 targets=targets.filter(point=>stone(board,point)===defender);
 if(!targets.some(point=>group(before,...point).liberties.length===2&&group(board,...point).liberties.length===1))return null;
 const seen=[...history.map(frame=>key(frame.board)),key(board)];
 const proof=forcedLine(board,attacker,targets,any,seen,12,{left:64});
 if(!proof)return null;
 const {direct,line}=proof;
 const at=point=>coord(...point,board.length);
 const start=at([state.last_move.x,state.last_move.y]);
 const explanation=proof.chase
  ?`你下在 ${start}，对方即使抵抗也逃不掉。跟着演示看看怎样继续追吃。`
  :line.length
  ?`你下在 ${start}。${name(defender)}棋若下 ${at(line[0])}，${name(attacker)}棋再下 ${at(line[1])} 就能提子。换一种应对也逃不掉。`
  :`你下在 ${start}，对方挡不住你下一手在 ${at(direct)} 提子。`;
 return {kind:'forced_capture',explanation,line};
}

function transform(point,size,orientation){
 let [column,row]=point;
 if(orientation>=4)column=size-1-column;
 for(let turn=0;turn<orientation%4;turn++)[column,row]=[size-1-row,column];
 return [column,row];
}

function preservesProblem(state,map){
 const {lesson,initial_board:board}=state,marks=lesson.marks||[],targets=lesson.objective.targets||[];
 if(!lesson.stones.every(({x,y,color})=>stone(board,map([x,y]))===color))return false;
 if(!targets.every(point=>contains(targets,map(point))))return false;
 if(!marks.every(({x,y,label})=>marks.some(other=>other.label===label&&same([other.x,other.y],map([x,y])))))return false;
 return !/(左|右|上方|下方|上边|下边|上角|下角|[A-HJ-T]\d{1,2})/i.test(lesson.prompt||'');
}

export function equivalentNode(state){
 if(!state.moves.length||state.moves.some(move=>move.pass))return null;
 for(let orientation=1;orientation<8;orientation++){
  const map=point=>transform(point,state.size,orientation);
  let node=state.lesson.tree;
  for(const move of state.moves){
   node=node.children?.find(child=>same(map(child.move),[move.x,move.y]));
   if(!node)break;
  }
  if(!node||!preservesProblem(state,map))continue;
  const mapped=branch=>({move:map(branch.move),correct:branch.correct,explanation:'',children:(branch.children||[]).map(mapped)});
  return {...mapped(node),equivalent:true};
 }
 return null;
}
