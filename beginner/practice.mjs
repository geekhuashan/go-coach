import {foundationLessons,foundationExplanation} from '../cloud/foundation.mjs';
import {applyAction,lessonState,sequenceNode} from '../cloud/game.mjs';
import {studyPath} from '../cloud/study-path.mjs';
import {coord} from '../cloud/rules.mjs';

export const lessons=foundationLessons.map(lesson=>({...lesson,path:studyPath(lesson)}))
 .sort((left,right)=>left.path.chapter_rank-right.path.chapter_rank||left.path.number-right.path.number);
export const chapters=[...new Set(lessons.map(lesson=>lesson.path.chapter))];
export const storageKey='beginner-go-local-v1';
export const libertyGuide='紧挨着棋子的空交叉点叫作「气」。只看上、下、左、右，斜着不算；相连棋子共用气，同一个空点只数一次。';

export function readProgress(text){
 let saved;
 try{saved=JSON.parse(text);}catch{}
 const validIds=new Set(lessons.map(lesson=>lesson.id));
 return {
  done:new Set(Array.isArray(saved?.done)?saved.done.filter(id=>validIds.has(id)):[]),
  current:Math.max(0,lessons.findIndex(lesson=>lesson.id===saved?.current)),
 };
}

export function startLesson(index){
 if(!Number.isInteger(index)||!lessons[index])throw new Error('找不到这道入门题。');
 return lessonState(lessons[index]);
}

export function answer(state,action){
 if(!['play','submit_answer'].includes(action.type))throw new Error('入门版只支持落子或选答案。');
 if(state.lesson_attempted&&action.type!=='play')throw new Error('本次练习已结束，请重练或选择下一题。');
 return applyAction(state,action,{explanation:foundationExplanation(state.lesson)}).state;
}

export function turnText(state){
 if(state.lesson_attempted){
 if(state.lesson_playout)return state.lesson_result?.correct?'本题完成，可以继续在棋盘上手动走棋。':state.lesson_progress?.status==='unlisted'?'这手未收录，暂不判对错。可以继续在棋盘上手动走棋，也可以重练本题。':'可以继续在棋盘上手动走棋，也可以重练本题。';
  if(state.assessment?.correct)return '本题完成！可以重练、选题或继续下一题。';
  return state.lesson_progress?.status==='unlisted'
   ?'这手未收录，暂不判对错。请重练，再试另一条路。'
   :'请点「再试一次」，重新观察棋盘。';
 }
 if(state.lesson.choices)return '先数 ▲ 整块黑棋的气，再点下方的答案。';
 if(!state.lesson.sequence)return '你执黑。点空交叉点下黑棋；点已有棋子可以看气。';
 const last=state.moves.at(-1);
 const reply=last?.color===2?`白棋已自动下在 ${coord(last.x,last.y)}。`:'白棋会按示范变化自动应手。';
 return `你执黑。${reply}现在请下第 ${state.moves.filter(move=>move.color===1).length+1} 手黑棋。`;
}

export function nextHint(state){
 if(state.lesson_attempted)return {text:turnText(state),marks:state.marks};
 if(!state.lesson.sequence)return {text:state.lesson.hint,marks:state.marks};
 const next=sequenceNode(state)?.children?.[0];
 if(!next)return {text:'这条变化已结束，请重练或选择下一题。',marks:state.marks};
 const [horizontal,vertical]=next.move;
 return {
  text:`下一手黑棋可试 ${coord(horizontal,vertical)}。${next.explanation}`,
  marks:[...(state.lesson.marks||[]),{x:horizontal,y:vertical,label:'试'}],
 };
}

export function nextIndex(current,done){
 return current<lessons.length-1?current+1:Math.max(0,lessons.findIndex(lesson=>!done.has(lesson.id)));
}
