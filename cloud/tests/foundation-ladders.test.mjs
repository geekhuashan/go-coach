import test from 'node:test';
import assert from 'node:assert/strict';
import {ladderLessons} from '../foundation-ladders.mjs';
import {validateLesson} from '../curriculum.mjs';
import {applyAction,lessonState} from '../game.mjs';

const width=9,columns='ABCDEFGHJ';
const indexOf=([x,y])=>y*width+x;
const coordinate=index=>columns[index%width]+String(width-Math.floor(index/width));
const parse=name=>columns.indexOf(name[0])+width*(width-Number(name.slice(1)));
const snapshot=board=>board.join('');
const initialBoard=lesson=> {
  const board=Array(width*width).fill(0);
  for(const stone of lesson.stones)board[indexOf([stone.x,stone.y])]=stone.color;
  return board;
};

function adjacent(index) {
  const neighbors=[];
  if(index%width>0)neighbors.push(index-1);
  if(index%width<width-1)neighbors.push(index+1);
  if(index>=width)neighbors.push(index-width);
  if(index<width*(width-1))neighbors.push(index+width);
  return neighbors;
}

function chain(board,start) {
  if(!board[start])return {stones:new Set(),liberties:new Set()};
  const stones=new Set(),liberties=new Set(),pending=[start];
  while(pending.length) {
    const current=pending.pop();
    if(stones.has(current))continue;
    stones.add(current);
    for(const neighbor of adjacent(current)) {
      if(!board[neighbor])liberties.add(neighbor);
      else if(board[neighbor]===board[start]&&!stones.has(neighbor))pending.push(neighbor);
    }
  }
  return {stones,liberties};
}

function place(board,index,color,history=[]) {
  if(index<0||index>=board.length||board[index])return null;
  const next=board.slice();
  next[index]=color;
  let captured=0;
  for(const neighbor of adjacent(index)) {
    if(next[neighbor]!==3-color)continue;
    const enemy=chain(next,neighbor);
    if(enemy.liberties.size)continue;
    captured+=enemy.stones.size;
    for(const stone of enemy.stones)next[stone]=0;
  }
  if(!chain(next,index).liberties.size||history.includes(snapshot(next)))return null;
  return {board:next,captured};
}

function immediateCapture(board,target,history) {
  if(board[target]!==2)return true;
  const liberties=chain(board,target).liberties;
  if(liberties.size!==1)return false;
  const result=place(board,[...liberties][0],1,history);
  return !!result&&result.board[target]!==2;
}

function legalWhiteReplies(board,history) {
  const replies=[];
  for(let index=0;index<board.length;index++) {
    const result=place(board,index,2,history);
    if(result)replies.push({move:index,...result});
  }
  replies.push({move:null,board,captured:0});
  return replies;
}

function ladderReader(target) {
  const cache=new Map();
  let searched=0;
  function winning(board,color,remaining,history) {
    if(board[target]!==2)return true;
    if(remaining<1)return false;
    const liberties=chain(board,target).liberties;
    if(liberties.size>2)return false;
    if(color===1&&immediateCapture(board,target,history))return true;
    const memoKey=`${color}:${remaining}:${snapshot(board)}:${history.join('/')}`;
    if(cache.has(memoKey))return cache.get(memoKey);
    searched++;
    let result;
    if(color===1) {
      result=[...liberties].some(move=>{
        const next=place(board,move,1,history);
        return next&&winning(next.board,2,remaining-1,[...history,snapshot(next.board)]);
      });
    } else {
      result=legalWhiteReplies(board,history).every(reply=>{
        const seen=reply.move===null?history:[...history,snapshot(reply.board)];
        if(immediateCapture(reply.board,target,seen))return true;
        return winning(reply.board,1,remaining-1,seen);
      });
    }
    cache.set(memoKey,result);
    return result;
  }
  return {winning,visited:()=>searched};
}

function follow(lesson,line) {
  let board=initialBoard(lesson),node=lesson.tree;
  const history=[snapshot(board)],frames=[];
  for(const [depth,name] of line.trim().split(/\s+/).entries()) {
    const move=parse(name),child=node.children.find(item=>indexOf(item.move)===move);
    assert.ok(child,`${lesson.id}: missing ${name} at ply ${depth+1}`);
    const result=place(board,move,depth%2===0?1:2,history);
    assert.ok(result,`${lesson.id}: illegal ${name}`);
    board=result.board;
    history.push(snapshot(board));
    frames.push({...result,move,node:child});
    node=child;
  }
  return {board,node,history,frames};
}

function canonicalShape(lesson) {
  const targets=new Set(lesson.objective.targets.map(indexOf));
  const transforms=[
    (x,y)=>[x,y],(x,y)=>[-x,y],(x,y)=>[x,-y],(x,y)=>[-x,-y],
    (x,y)=>[y,x],(x,y)=>[-y,x],(x,y)=>[y,-x],(x,y)=>[-y,-x],
  ];
  return transforms.map(transform=>{
    const stones=lesson.stones.map(stone=>{
      const [x,y]=transform(stone.x,stone.y);
      return {x,y,color:stone.color,target:targets.has(indexOf([stone.x,stone.y]))};
    });
    const minimumX=Math.min(...stones.map(stone=>stone.x));
    const minimumY=Math.min(...stones.map(stone=>stone.y));
    return stones.map(stone=>`${stone.x-minimumX},${stone.y-minimumY},${stone.color},${Number(stone.target)}`).sort().join(';');
  }).sort()[0];
}

test('ten original black-first 9x9 lessons keep the agreed IDs, metadata and increasing levels',()=>{
  assert.equal(ladderLessons.length,10);
  const signatures=new Set();
  for(const [offset,lesson] of ladderLessons.entries()) {
    const number=offset%5+1,concept=offset<5?'ladder':'make_ladder';
    assert.equal(lesson.id,`foundation-${offset<5?'ladder':'make-ladder'}-0${number}`);
    assert.equal(lesson.concept,concept);
    assert.equal(lesson.skill,'capture');
    assert.equal(lesson.size,9);
    assert.equal(lesson.to_play,1);
    assert.equal(lesson.sequence,true);
    assert.equal(lesson.objective.kind,'capture');
    assert.equal(lesson.difficulty,number<=2?2:3);
    assert.deepEqual(lesson.source,{kind:'original',title:'基础闯关',problem:String(number)});
    assert.deepEqual(validateLesson(lesson),lesson);
    for(const text of [lesson.title,lesson.prompt,lesson.hint])assert.match(text,/[\u4e00-\u9fff]/);
    const board=initialBoard(lesson),target=indexOf(lesson.objective.targets[0]);
    const targetGroup=chain(board,target).stones;
    assert.equal(chain(board,target).liberties.size,2);
    assert.deepEqual(new Set(lesson.objective.targets.map(indexOf)),targetGroup);
    for(const mark of lesson.marks) {
      assert.equal(mark.label,'▲');
      assert.ok(targetGroup.has(indexOf([mark.x,mark.y])));
    }
    for(const stone of lesson.stones)assert.ok(chain(board,indexOf([stone.x,stone.y])).liberties.size);
    const signature=canonicalShape(lesson);
    assert.ok(!signatures.has(signature),`${lesson.id}: rotation/reflection/translation duplicate`);
    signatures.add(signature);
  }
});

for(const lesson of ladderLessons) {
  test(`${lesson.id}: independent rules prove every branch, every legal white reply and alternative atari`,()=>{
    const targets=lesson.objective.targets.map(indexOf),target=targets[0],reader=ladderReader(target);
    const counters={leaves:0,nodes:0,replies:0,passes:0,alternatives:0,tenuki:0};
    function visit(node,board,history,depth=0,path=[]) {
      counters.nodes++;
      const prefix=`${lesson.id} ${path.map(coordinate).join(' ')}`;
      const complete=targets.every(stone=>board[stone]!==2);
      if(!node.children.length) {
        counters.leaves++;
        assert.ok(complete,`${prefix}: a leaf must actually capture every target`);
        assert.equal(depth%2,1);
        assert.ok(depth<=31);
        return;
      }
      assert.equal(complete,false,`${prefix}: moves continue after capture`);
      assert.equal(new Set(node.children.map(child=>indexOf(child.move))).size,node.children.length);
      if(depth%2===1) {
        assert.equal(chain(board,target).liberties.size,1,`${prefix}: black must keep atari`);
        for(const reply of legalWhiteReplies(board,history)) {
          counters.replies++;
          if(reply.move===null)counters.passes++;
          const seen=reply.move===null?history:[...history,snapshot(reply.board)];
          const saved=reply.move!==null&&node.children.some(child=>indexOf(child.move)===reply.move);
          if(saved)continue;
          assert.ok(immediateCapture(reply.board,target,seen),`${prefix}: omitted saving reply ${reply.move===null?'pass':coordinate(reply.move)}`);
          counters.tenuki++;
        }
      } else {
        const expected=[];
        for(const candidate of chain(board,target).liberties) {
          const result=place(board,candidate,1,history);
          if(!result)continue;
          if(reader.winning(result.board,2,30-depth,[...history,snapshot(result.board)]))expected.push(candidate);
        }
        assert.deepEqual(node.children.map(child=>indexOf(child.move)).sort((left,right)=>left-right),expected.sort((left,right)=>left-right),`${prefix}: missing or false alternative chase`);
        if(expected.length>1)counters.alternatives++;
      }
      for(const child of node.children) {
        const move=indexOf(child.move),color=depth%2===0?1:2,result=place(board,move,color,history);
        assert.ok(result,`${prefix}: illegal ${coordinate(move)}`);
        assert.match(child.explanation,/[\u4e00-\u9fff]/);
        assert.ok(!child.explanation.includes('按题目收录变化'));
        if(color===1&&result.board[target]===2) {
          assert.equal(chain(result.board,target).liberties.size,1);
          assert.ok(child.explanation.includes('打吃'));
        }
        visit(child,result.board,[...history,snapshot(result.board)],depth+1,[...path,move]);
      }
    }
    const board=initialBoard(lesson),history=[snapshot(board)];
    assert.ok(reader.winning(board,1,31,history),`${lesson.id}: target has a saving reply`);
    visit(lesson.tree,board,history);
    assert.ok(counters.replies>=150);
    assert.ok(counters.passes>0);
    assert.ok(counters.tenuki>0);
    if(lesson.id==='foundation-ladder-05'||lesson.concept==='make_ladder')assert.ok(counters.alternatives>0);
    console.log(`${lesson.id}: ${counters.leaves} leaves, ${counters.replies} white replies including ${counters.passes} passes, ${counters.alternatives} alternative-chase positions`);
  });
}

test('making a ladder really sacrifices first, forces another atari and joins white groups before the chase',()=>{
  const preparationLines=[
    'C6 C5 B7 C6 D5 A6 A7 A5 A4',
    'C6 D6 D7 C6 D5 A6 A7 A5 A4',
    'C6 B6 D7 C6 D5 B5 B4 A5 A4',
    'D7 D6 B7 D7 F7 D9 C9 E9 F9',
    'D7 D8 C6 D7 F7 E8 F8 E9 F9',
  ];
  for(const [offset,line] of preparationLines.entries()) {
    const lesson=ladderLessons[offset+5],target=indexOf(lesson.objective.targets[0]);
    const initial=initialBoard(lesson),initialSize=chain(initial,target).stones.size;
    const {frames,board}=follow(lesson,line);
    assert.equal(frames[0].captured,0);
    assert.equal(chain(frames[0].board,frames[0].move).liberties.size,1);
    assert.equal(frames[1].captured,1);
    assert.equal(frames[1].board[frames[0].move],0);
    assert.equal(chain(frames[1].board,target).liberties.size,2);
    assert.equal(chain(frames[2].board,target).liberties.size,1);
    assert.equal(frames[3].board[frames[0].move],2);
    assert.ok(chain(frames[3].board,target).stones.size>initialSize);
    assert.equal(chain(frames[3].board,target).liberties.size,2);
    assert.equal(chain(frames[4].board,target).liberties.size,1);
    assert.ok(lesson.objective.targets.every(point=>board[indexOf(point)]!==2));
    const wrong=chain(initial,target).liberties;
    wrong.delete(frames[0].move);
    assert.equal(wrong.size,1);
    const alternative=place(initial,[...wrong][0],1,[snapshot(initial)]);
    assert.ok(alternative);
    assert.equal(ladderReader(target).winning(alternative.board,2,30,[snapshot(initial),snapshot(alternative.board)]),false,`${lesson.id}: preparation must matter`);
  }
});

test('the white ladder breaker refutes the wrong direction, and the correct ladder leaves it uncaptured',()=>{
  const lesson=ladderLessons[3],target=parse('C7');
  let board=initialBoard(lesson);
  const history=[snapshot(board)];
  const wrongLine='C6 D7 E7 D6 D5 E6 E5 F6'.split(' ');
  for(const [depth,name] of wrongLine.entries()) {
    const result=place(board,parse(name),depth%2===0?1:2,history);
    assert.ok(result);
    board=result.board;
    history.push(snapshot(board));
  }
  assert.ok(chain(board,target).stones.has(parse('G6')));
  assert.ok(chain(board,target).liberties.size>=3);
  const right=follow(lesson,'D7 C6 C5 D6 E6 D5 D4 E5 F5 E4 E3 F4 G4');
  assert.equal(right.board[target],0);
  assert.equal(right.board[parse('G6')],2);
});

test('the final preparation handles both delayed capture and an alternative legal edge chase',()=>{
  const lesson=ladderLessons[9];
  const delayed=follow(lesson,'D7 C6 B6 C5 C4 B5 A5 B4 B3 D8 A4 D7 F7 E8 F8 E9 F9');
  assert.equal(delayed.frames[1].captured,0);
  assert.equal(delayed.frames[9].captured,1);
  assert.equal(delayed.board[parse('C7')],0);
  const alternative=follow(lesson,'D7 D8 C6 D7 F7 E8 E9 F8 G8 F9 G9');
  assert.equal(alternative.board[parse('C7')],0);
});

test('the normal sequence player completes every stored line with automatic white replies',()=>{
  let completed=0;
  for(const lesson of ladderLessons) {
    const paths=[];
    function collect(node,path=[]) {
      if(!node.children.length){paths.push(path);return;}
      for(const child of node.children)collect(child,[...path,child]);
    }
    collect(lesson.tree);
    for(const path of paths) {
      let state=lessonState(lesson);
      for(let depth=0;depth<path.length;depth+=2) {
        const black=path[depth],white=path[depth+1];
        if(white) {
          const replyIndex=black.children.indexOf(white);
          const turn=Math.floor((state.moves.length+1)/2);
          state._branch_seed=(replyIndex-turn%black.children.length+black.children.length)%black.children.length;
        }
        const [x,y]=black.move;
        state=applyAction(state,{type:'play',x,y},{catalog:[lesson],runs:{},helped:[]}).state;
      }
      assert.equal(state.lesson_progress.status,'solved',lesson.id);
      assert.equal(state.assessment.correct,true);
      for(const target of lesson.objective.targets)assert.notEqual(state.board[target[1]][target[0]],2);
      completed++;
    }
  }
  assert.ok(completed>=50);
});
