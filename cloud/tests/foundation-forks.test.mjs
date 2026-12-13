import test from 'node:test';
import assert from 'node:assert/strict';
import {forkLessons} from '../foundation-forks.mjs';
import {validateLesson} from '../curriculum.mjs';
import {boardFor,group,key,play} from '../rules.mjs';
import {applyAction,lessonState,sequenceNode} from '../game.mjs';

const pointKey=point=>point.join(',');
const sortedPoints=points=>points.map(pointKey).sort();
const legalMoves=(board,color,seen=[key(board)])=>{
 const moves=[];
 for(let y=0;y<board.length;y++)for(let x=0;x<board.length;x++){
  try{moves.push({move:[x,y],...play(board,x,y,color,seen)});}catch{}
 }
 return moves;
};
const targetGroups=(board,lesson)=>lesson.objective.targets.map(point=>group(board,...point));
const saved=(board,point)=>board[point[1]][point[0]]===2&&group(board,...point).liberties.length>=2;
const captured=(board,lesson)=>lesson.objective.targets.some(([x,y])=>board[y][x]!==2);
const isFork=(before,after,lesson)=>{
 const old=targetGroups(before,lesson),next=targetGroups(after,lesson);
 return !captured(after,lesson)&&old.every(block=>block.liberties.length>=2)
  &&next.every(block=>block.liberties.length===1)
  &&!next[0].stones.some(point=>pointKey(point)===pointKey(lesson.objective.targets[1]));
};
function paths(node,prefix=[]){
 if(!node.children.length)return [prefix];
 return node.children.flatMap(child=>paths(child,[...prefix,child]));
}
function shapeKey(lesson){
 const variants=[];
 for(const swap of [false,true])for(const horizontal of [-1,1])for(const vertical of [-1,1]){
  const points=lesson.stones.map(({x,y,color})=>[horizontal*(swap?y:x),vertical*(swap?x:y),color]);
  const minX=Math.min(...points.map(point=>point[0])),minY=Math.min(...points.map(point=>point[1]));
  variants.push(points.map(([x,y,color])=>[x-minX,y-minY,color].join(',')).sort().join(';'));
 }
 return variants.sort()[0];
}

test('ten original black-first nine-line lessons validate and progress from easy to harder',()=>{
 assert.equal(forkLessons.length,10);
 for(const [concept,prefix]of [['double_atari','foundation-fork'],['make_double_atari','foundation-make-fork']]){
  const lessons=forkLessons.filter(lesson=>lesson.concept===concept);
  assert.equal(lessons.length,5);
  assert.deepEqual(lessons.map(lesson=>lesson.difficulty),lessons.map(lesson=>lesson.difficulty).sort());
  for(const [index,lesson]of lessons.entries()){
   assert.equal(lesson.id,`${prefix}-${String(index+1).padStart(2,'0')}`);
   assert.equal(validateLesson(lesson).id,lesson.id);
   assert.equal(lesson.size,9);assert.equal(lesson.to_play,1);assert.equal(lesson.skill,'capture');
   assert.equal(lesson.sequence,true);assert.equal(lesson.objective.kind,'capture_any');
   assert.ok(lesson.difficulty>=1&&lesson.difficulty<=3);
   assert.deepEqual(lesson.source,{kind:'original',title:'基础闯关',problem:String(index+1)});
   for(const field of ['title','prompt','hint'])assert.match(lesson[field],/[\u3400-\u9fff]/);
   const blocks=targetGroups(boardFor(lesson),lesson);
   assert.equal(blocks.length,2);
   assert.deepEqual(blocks.map(block=>block.liberties.length),[2,2],lesson.id);
   assert.ok(!blocks[0].stones.some(point=>pointKey(point)===pointKey(lesson.objective.targets[1])));
  }
 }
});

test('all ten starting shapes differ under translation, rotation and reflection',()=>{
 assert.equal(new Set(forkLessons.map(shapeKey)).size,10);
});

test('every direct fork is exactly one move attacking two previously safe, separate white blocks',()=>{
 for(const lesson of forkLessons.filter(lesson=>lesson.concept==='double_atari')){
  const before=boardFor(lesson),candidates=legalMoves(before,1).filter(result=>isFork(before,result.board,lesson));
  assert.deepEqual(sortedPoints(candidates.map(result=>result.move)),sortedPoints(lesson.tree.children.map(node=>node.move)),lesson.id);
  assert.equal(candidates.length,1,lesson.id);
 }
});

test('manufacturing starts without a direct fork and forces the local escape before the fork',()=>{
 for(const lesson of forkLessons.filter(lesson=>lesson.concept==='make_double_atari')){
  const initial=boardFor(lesson),first=lesson.tree.children[0],reply=first.children[0];
  assert.equal(legalMoves(initial,1).filter(result=>isFork(initial,result.board,lesson)).length,0,lesson.id);
  const attacked=play(initial,...first.move,1,[key(initial)]).board,targets=lesson.objective.targets;
  assert.deepEqual(targetGroups(attacked,lesson).map(block=>block.liberties.length),[1,2],lesson.id);
  const replies=legalMoves(attacked,2,[key(initial),key(attacked)]).filter(result=>saved(result.board,targets[0]));
  assert.deepEqual(sortedPoints(replies.map(result=>result.move)),[pointKey(reply.move)],lesson.id);
  const escaped=replies[0].board;
  assert.deepEqual(targetGroups(escaped,lesson).map(block=>block.liberties.length),[2,2],lesson.id);
  const forks=legalMoves(escaped,1).filter(result=>isFork(escaped,result.board,lesson));
  assert.deepEqual(sortedPoints(forks.map(result=>result.move)),sortedPoints(reply.children.map(node=>node.move)),lesson.id);
  assert.equal(forks.length,1,lesson.id);
 }
});

test('both genuine white rescues are included, and every line ends with the child capturing',()=>{
 let checkedLines=0;
 for(const lesson of forkLessons){
  const make=lesson.concept==='make_double_atari',forkDepth=make?3:1,initial=boardFor(lesson);
  assert.equal(paths(lesson.tree).length,2,lesson.id);
  for(const nodes of paths(lesson.tree)){
   let board=initial,seen=[key(board)];
   assert.equal(nodes.length,make?5:3,lesson.id);
   for(const [index,node]of nodes.entries()){
    const depth=index+1,color=depth%2?1:2,before=board,result=play(before,...node.move,color,seen);
    board=result.board;seen.push(key(board));
    assert.match(node.explanation,/[\u3400-\u9fff]/);
    assert.ok(node.explanation.length>=12,lesson.id);
    if(depth===forkDepth){
     assert.equal(isFork(before,board,lesson),true,lesson.id);
     assert.equal(result.captured,0,lesson.id);
     const defenses=legalMoves(board,2,seen).filter(candidate=>lesson.objective.targets.some(point=>saved(candidate.board,point)));
     assert.equal(defenses.length,2,lesson.id);
     assert.deepEqual(sortedPoints(defenses.map(candidate=>candidate.move)),sortedPoints(node.children.map(child=>child.move)),lesson.id);
     for(const candidate of defenses)assert.equal(lesson.objective.targets.filter(point=>saved(candidate.board,point)).length,1,lesson.id);
    }
    if(depth===forkDepth+1){
     const remaining=targetGroups(board,lesson).filter(block=>block.liberties.length===1);
     assert.equal(remaining.length,1,lesson.id);
     const finishes=legalMoves(board,1,seen).filter(candidate=>captured(candidate.board,lesson));
     assert.deepEqual(sortedPoints(finishes.map(candidate=>candidate.move)),sortedPoints(node.children.map(child=>child.move)),lesson.id);
     assert.equal(finishes.length,1,lesson.id);
    }
    if(index<nodes.length-1)assert.equal(captured(board,lesson),false,lesson.id);
    else{
     assert.equal(color,1);assert.ok(result.captured>0,lesson.id);
     assert.equal(captured(board,lesson),true,lesson.id);
     assert.equal(lesson.objective.targets.filter(point=>saved(board,point)).length,1,lesson.id);
    }
   }
   checkedLines++;
  }
 }
 assert.equal(checkedLines,20);
});

test('the game automatically plays both defense branches and awards success only after the last black move',()=>{
 for(const original of forkLessons){
  const lesson=validateLesson(original),observed=new Set();
  for(const seed of [0,1]){
   let state=lessonState(lesson);state._branch_seed=seed;
   const context={profileId:'child',catalog:[lesson],helped:[],runs:{}};
   while(!state.lesson_attempted){
    const choice=sequenceNode(state).children[0],before=state.moves.length;
    const result=applyAction(state,{type:'play',x:choice.move[0],y:choice.move[1]},context);
    state=result.state;
    if(state.lesson_attempted){
     assert.equal(state.moves.length,before+1,lesson.id);
     assert.equal(result.event?.correct,true,lesson.id);
     assert.equal(result.event?.move.color,1,lesson.id);
    }else{
     assert.equal(state.moves.length,before+2,lesson.id);
     assert.equal(state.moves.at(-1).color,2,lesson.id);
     assert.equal(result.event,null,lesson.id);
    }
   }
   assert.equal(state.lesson_progress.status,'solved',lesson.id);
   assert.ok(state.captures.black>0,lesson.id);
   observed.add(state.moves.map(move=>pointKey([move.x,move.y])).join(';'));
  }
  const expected=paths(lesson.tree).map(nodes=>nodes.map(node=>pointKey(node.move)).join(';'));
  assert.deepEqual([...observed].sort(),expected.sort(),lesson.id);
 }
});
