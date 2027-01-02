import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import evidence from '../lesson-insights.json' with {type:'json'};
import notes from '../../data/gogameguru/author-notes-zh.json' with {type:'json'};
import {lessonInsight,lessonTheme,teachingLesson,playedNotes,wrongTry} from '../lesson-insights.mjs';
import {foundationLessons} from '../foundation.mjs';
import {boardFor,key,play} from '../rules.mjs';
import {lessonState,applyAction,blank} from '../game.mjs';
import {insightReview,reviewPosition} from '../lesson-review.mjs';

const catalog=JSON.parse(readFileSync(new URL('../builtin-lessons.json',import.meta.url)));
const all=[...foundationLessons,...catalog].filter(l=>evidence.lessons[l.id]);
const byId=new Map(all.map(l=>[l.id,l]));
function walk(board,moves,color,seen=[key(board)]){
 for(const move of moves){
  if(!move.pass){assert.equal(move.color,color);board=play(board,move.x,move.y,color,seen).board;seen=[...seen,key(board)];}
  color=3-color;
 }
 return {board,color,seen};
}

test('every licensed multi-move problem has evidence for its current reference answer',()=>{
 for(const lesson of catalog.filter(l=>l.tree&&l.source?.kind==='licensed')){
  const insight=lessonInsight(lesson);
  assert.ok(insight,`${lesson.id}: evidence is missing or belongs to another answer`);
  assert.ok(lessonTheme(lesson).name,lesson.id);
 }
 assert.ok(all.length>=417);
});

test('reference steps and every contrast replay legally, and say something about each move',()=>{
 for(const lesson of all){
  const insight=lessonInsight(lesson);if(!insight)continue;
  const board=boardFor(lesson),me=lesson.to_play||1,end=walk(board,insight.steps.map(s=>s.move),me);
  for(const step of insight.steps)assert.match(step.text,/。$/,lesson.id);
  for(const demo of insight.demos){
   if(demo.from==='after')walk(end.board,demo.frames.map(f=>f.move),end.color,end.seen);
   else walk(board,demo.frames.map(f=>f.move),me);
   assert.ok(demo.frames.length>1,`${lesson.id} ${demo.title}`);
   for(const frame of demo.frames)assert.ok(frame.text&&!/undefined|NaN|，，|。。|：。/.test(frame.text),`${lesson.id}: ${frame.text}`);
  }
  const text=JSON.stringify(insight);assert.doesNotMatch(text,/undefined|NaN/,lesson.id);
 }
});

test('a move the author accepts is never listed as a wrong try',()=>{
 for(const lesson of all)for(const item of evidence.lessons[lesson.id].wrong||[])
  assert.ok(!lesson.tree.children.some(c=>c.move[0]===item.move[0]&&c.move[1]===item.move[1]),`${lesson.id} ${item.move}`);
});

test('an edited answer drops its stored evidence instead of explaining the wrong line',()=>{
 const lesson=structuredClone(byId.get('ggg-easy-02'));
 lesson.tree.children=lesson.tree.children.map(c=>({...c,move:[0,0],children:[]}));
 assert.equal(lessonInsight(lesson),null);
});

test('another accepted branch keeps the note of the shared move and describes the rest from the board',()=>{
 const lesson=byId.get('ggg-easy-02'),line=lessonInsight(lesson).steps.map(s=>s.move);
 const other=lesson.tree.children.find(c=>c.move[0]===line[0].x&&c.move[1]===line[0].y).children.find(c=>c.move[0]!==line[1].x||c.move[1]!==line[1].y);
 const played=playedNotes(lesson,[line[0],{x:other.move[0],y:other.move[1]}]);
 assert.equal(played[0].text,lessonInsight(lesson).steps[0].text);
 assert.match(played[1].text,/^白棋下在 /);
});

test('a known wrong try shows its refutation without grading or evidence',()=>{
 const lesson=byId.get('ggg-easy-02'),known=evidence.lessons[lesson.id].wrong[0],[x,y]=known.move;
 const demo=wrongTry(lesson,[{x,y}]);assert.deepEqual(demo.reply,known.reply[0]);
 assert.equal(wrongTry(lesson,[{pass:true}]),null);
 const reply={x:known.reply[0][0],y:known.reply[0][1]};
 assert.ok(wrongTry(lesson,[{x,y},reply]));assert.equal(wrongTry(lesson,[{x,y},{x:0,y:0}]),null);
 const state=applyAction(Object.assign(blank(19),lessonState(lesson)),{type:'play',x,y},{helped:[],runs:{},profileId:'p'}).state;
 const review=insightReview(reviewPosition(state),demo);
 assert.equal(review.source,'insight');assert.equal(review.correct,undefined);assert.deepEqual([review.pv[0].x,review.pv[0].y],known.reply[0]);
});

test('teaching wording leaves ids, stones and answers alone, and only touches licensed problems',()=>{
 for(const lesson of catalog){
  const view=teachingLesson(lesson);
  assert.equal(view.id,lesson.id);assert.equal(view.stones,lesson.stones);assert.equal(view.tree,lesson.tree);
  if(lesson.source?.kind!=='licensed')assert.equal(view,lesson);
  else assert.match(view.prompt,/^[黑白]先。.+。$/,lesson.id);
 }
});

test('translated author notes sit on real lines of the problem',()=>{
 for(const [id,list] of Object.entries(notes.lessons)){
  const lesson=catalog.find(l=>l.id===id);assert.ok(lesson,id);
  for(const note of list){walk(boardFor(lesson),note.moves.map(([x,y],i)=>({x,y,color:i%2?3-lesson.to_play:lesson.to_play})),lesson.to_play);assert.ok(note.text.trim());}
 }
});
