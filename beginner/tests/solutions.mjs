import {lessons,startLesson,answer} from '../practice.mjs';
import {sequenceNode} from '../../cloud/game.mjs';
import {coord} from '../../cloud/rules.mjs';
import {fileURLToPath} from 'node:url';

export const singleMoves=[
 [4,5],[6,8],
 [4,4],[3,2],[4,3],[1,0],[4,5],
 [4,3],[6,4],[3,4],[4,8],[3,3],
];

export function solution(index){
 const lesson=lessons[index];
 let state=startLesson(index);
 const actions=[];
 if(lesson.choices){
  actions.push({type:'submit_answer',answer:['4','2','3'][index]});
 }else if(!lesson.sequence){
  const [horizontal,vertical]=singleMoves[index-3];
  actions.push({type:'play',x:horizontal,y:vertical});
 }else{
  while(!state.lesson_attempted){
   const [horizontal,vertical]=sequenceNode(state).children[0].move;
   const action={type:'play',x:horizontal,y:vertical};
   actions.push(action);
   state=answer(state,action);
  }
 }
 return {
  index,id:lesson.id,title:lesson.title,sequence:!!lesson.sequence,
  actions:actions.map(action=>({...action,...(action.type==='play'?{coord:coord(action.x,action.y)}:{})})),
 };
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 process.stdout.write(JSON.stringify(lessons.map((lesson,index)=>solution(index))));
}
