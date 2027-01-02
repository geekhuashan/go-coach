import {clone,group,play,key,coord,boardFor} from './rules.mjs';
import {grade,publicLesson,recommend,practice} from './curriculum.mjs';
import {goalProof,equivalentNode,reorderedProof} from './lesson-goals.mjs';
import {scorePosition,scoreWithDead,verifyScore,scoringRequested} from './free-play.mjs';
export function blank(size=9){if(![9,19].includes(size))throw new Error('请选择9路或19路棋盘。');const board=Array.from({length:size},()=>Array(size).fill(0));return {size,board,initial_board:clone(board),to_play:1,initial_player:1,move_number:0,moves:[],captures:{black:0,white:0},last_move:null,mode:'free',lesson:null,marks:[],message:'黑棋先行。',history:[],ended:false,passes:0,feedback:[],demo_active:false,demo_step:0,demo_total:0,lesson_attempted:false,lesson_playout:false,assisted:false,assessment:null,lesson_result:null,last_human_assessment:null};}
export function lessonState(lesson){const s=blank(lesson.size||9);s.mode='lesson';s.lesson=clone(lesson);s.board=boardFor(lesson);s.initial_board=clone(s.board);s.to_play=s.initial_player=lesson.to_play||1;s.message=lesson.prompt;s.marks=clone(lesson.marks||[]);if(lesson.sequence)s.lesson_progress={status:'playing',ply:0,message:'连续计算题：你落子后，对手会按收录变化自动应手。'};else if(lesson.objective?.kind==='choose_answer')s.lesson_progress={status:'choosing',ply:0,message:'选择一个答案，再提交判断。'};else if(lesson.objective?.kind==='select_stones')s.lesson_progress={status:'selecting',ply:0,message:'点选符合题意的白子，再提交答案。'};return s;}
export function lessonPlayoutActive(s){
 const lesson=s.lesson||{};
 if(s.mode!=='lesson'||!s.lesson||!s.lesson_attempted)return false;
 const status=s.lesson_progress?.status;
 const valid=lesson.sequence
  ? ['unlisted','failed','exploring','ended','solved'].includes(status)
  : lesson.id==='custom'||['exploring','ended','solved'].includes(status)||typeof s.assessment?.correct==='boolean';
 if(!valid)return false;
 return s.lesson_playout===true||s.lesson_playout===undefined||status==='solved';
}
export function normalizeLessonPlayout(s){s.lesson_playout=lessonPlayoutActive(s);return s.lesson_playout;}
export function normalizeLessonResult(s){
 if(s.lesson_result===undefined&&s.lesson_attempted&&typeof s.assessment?.correct==='boolean')s.lesson_result=clone(s.assessment);
 return s.lesson_result;
}
export function computerTurn(s){if(s.ended||s.demo_active)return false;if(lessonPlayoutActive(s))return s.to_play!==s.initial_player;return s.mode==='free'&&s.match?.[s.to_play===1?'black':'white']?.type==='ai';}
export function lessonTacticalReply(s){
 if(s.mode!=='lesson'||!lessonPlayoutActive(s)||s.lesson_result?.correct===true||s.ended)return null;
 const last=s.moves?.at(-1),move=s.last_move;
 if(!last||last.pass||!move||last.color!==3-s.to_play)return null;
 const target=group(s.board,move.x,move.y);
 if(!target.stones.length)return null;
 const seen=[key(s.board),...(s.history||[]).map(h=>key(h.board))],candidates=[];
 for(const [x,y] of target.liberties){
  try{
   const result=play(s.board,x,y,s.to_play,seen),removed=target.stones.filter(([a,b])=>result.board[b][a]===0);
   if(removed.length)candidates.push({x,y,captured:result.captured,priority:removed.length*100+result.captured,reply_reason:'capture_last_group'});
   else if(group(result.board,move.x,move.y).liberties.length===1)candidates.push({x,y,captured:0,priority:10,reply_reason:'atari_last_group'});
  }catch{}
 }
 return candidates.sort((a,b)=>b.priority-a.priority||a.y-b.y||a.x-b.x)[0]||null;
}
export function localMatchMove(s,a,profileId){
 const match=s.match,human=match?.human_color===1?'black':match?.human_color===2?'white':null;
 if(s.mode!=='free'||match?.mode!=='human_ai'||s.demo_active||match.result)throw new Error('本机应手仅支持进行中的正式人机对局。');
 if(match.local_first!==true)throw new Error('请新建本机练习局后再使用本机陪练。');
 if(typeof a.local_match_id!=='string'||!a.local_match_id||a.local_match_id!==match.id||s.match_id!==match.id)throw new Error('本机应手的对局编号已变化，请同步后重新计算。');
 if(!human||match[human]?.type!=='human'||match[human].profile_id!==profileId||match[human==='black'?'white':'black']?.type!=='ai')throw new Error('当前学习者不是这盘人机对局的参与者。');
 if(!computerTurn(s))throw new Error('当前没有轮到电脑。');
 if(a.local_style!=='human')throw new Error('正式本机对局只支持 human 风格。');
 const move=a.local_move;
 if(!move||typeof move!=='object'||Array.isArray(move))throw new Error('本机应手格式无效。');
 if(move.pass===true&&Object.keys(move).length===1)return {pass:true};
 if(Object.keys(move).length!==2||!Object.hasOwn(move,'x')||!Object.hasOwn(move,'y')||!Number.isInteger(move.x)||!Number.isInteger(move.y))throw new Error('本机应手需为整数坐标或停一手。');
 return {x:move.x,y:move.y};
}
function snap(s){const out={};for(const name of ['board','to_play','move_number','captures','last_move','passes','ended','marks','message','lesson_attempted','lesson_playout','lesson_progress','assisted','assessment','lesson_result','last_human_assessment'])if(s[name]!==undefined)out[name]=clone(s[name]);return out;}
export function ruleFeedback(before,after,x,y,color,captured){const g=group(after,x,y),colorName=color===1?'黑':'白',libs=g.liberties.length;return {correct:null,source:'rules',summary:`${colorName}棋落在${coord(x,y,after.length)}${captured?`，提走${captured}颗棋子`:''}。`,explanation:`落子后，这一整块${colorName}棋有${g.stones.length}颗棋子、${libs}口气。${libs===1?'只剩一口气，已经被打吃。':'气数是规则事实，不表示整盘优势或已经做活。'}`,marks:[]};}
function move(s,x,y,color=s.to_play){if(s.ended)throw new Error('本局已结束，请重新开始。');if(s.moves.length>=1000)throw new Error('本局已达1000手保存上限，请导出棋谱后新开一局。');if(s.match){delete s.match.result_proposal;delete s.match.score_proposal;}const before=clone(s.board),result=play(s.board,x,y,color,[key(s.board),...s.history.map(h=>key(h.board))]);s.history.push(snap(s));s.board=result.board;s.to_play=3-color;s.move_number++;s.last_move={x,y};s.moves.push({color,x,y,pass:false});s.passes=0;s.marks=[];s.captures[color===1?'black':'white']+=result.captured;s.message=`${color===1?'黑':'白'}棋落在${coord(x,y,s.size)}。`;
 if(s.mode==='free'&&!s.demo_active)s.assessment=ruleFeedback(before,s.board,x,y,color,result.captured);
 if(s.mode==='lesson'&&!s.demo_active&&!s.lesson.sequence&&!s.lesson_playout){
  s.lesson_attempted=true;
  s.assessment=s.lesson.id==='custom'?null:grade(s.lesson,before,s.board,{x,y,color},result.captured);
  if(s.assessment&&typeof s.assessment.correct==='boolean')s.lesson_result=clone(s.assessment);
  s.last_human_assessment=clone(s.assessment);
  s.lesson_playout=true;
  const solved=s.assessment?.correct===true;
  s.lesson_progress={status:solved?'solved':'exploring',ply:s.moves.length,message:solved?'题目完成，可以继续下棋。':'这手还没完成题目，可以继续下棋或重练。'};
 }
 if(s.assessment&&!s.demo_active){s.message=s.assessment.summary+' '+s.assessment.explanation;s.marks=clone(s.assessment.marks||[]);}return result;
}
export function sequenceNode(s){let node=s.lesson.tree;for(const m of s.moves){node=node.children?.find(c=>c.move[0]===m.x&&c.move[1]===m.y);if(!node)return equivalentNode(s);}return node;}
export function captureGoalComplete(s){const objective=s.lesson?.objective,targets=objective?.targets||[],captured=targets.map(([x,y])=>[s.board,...(s.history||[]).map(h=>h.board)].some(board=>board[y][x]!==3-s.initial_player));return !!targets.length&&(objective.kind==='capture'?captured.every(Boolean):objective.kind==='capture_any'?captured.some(Boolean):false);}
// Book trees only label each move ("参考变化：黑1。"), which says nothing the board does not show.
const authoredNote=text=>String(text||'').replace(/参考变化：[黑白]\d+。\s*/g,'');
function sequencePlay(s,x,y,ex){const node=sequenceNode(s);if(!node)throw new Error('当前变化未收录，请重试。');let child=node.children?.find(c=>c.move[0]===x&&c.move[1]===y);move(s,x,y);let summary,explanation,correct=null,status;
 const captured=captureGoalComplete(s);
 const proof=!captured&&!child?goalProof(s,node):null;
 if(!captured&&!child&&!proof)child=equivalentNode(s);
 const equivalent=node.equivalent||child?.equivalent;
 if(captured){s.lesson_attempted=true;status='solved';correct=true;summary='目标已提掉，这手完成了题目。';explanation=s.lesson.id?.startsWith('foundation-')?authoredNote(child?.explanation):'';}
 else if(proof){s.lesson_attempted=true;status='solved';correct=true;summary='这手也对，完成了题目目标。';explanation=proof.explanation;}
 else if(!child){s.lesson_attempted=true;s.lesson_playout=true;status='unlisted';summary='这手走出了参考变化，等待复核。';explanation='复核后 KataGo 会按当前局面应手，你仍可以继续下。';s.assisted=true;}
 else {explanation=authoredNote(child.explanation);if(child.children?.length){const replies=child.children,reply=replies[((s._branch_seed||0)+Math.floor(s.moves.length/2))%replies.length];move(s,...reply.move);explanation+=' '+authoredNote(reply.explanation);child=reply;}const solved=!child.children?.length;s.lesson_attempted=solved;correct=solved?true:null;status=solved?'solved':'playing';summary=solved?(s.lesson.objective?.kind==='authored_solution'?'做对了，走法和参考答案一致。':'这条吃子变化完成，目标已提掉。'):'对手已应手，请继续计算下一手。';}
 if(correct&&equivalent&&!captured&&!proof){summary='这条走法也正确。';explanation='把整盘棋旋转或翻转后，目标和走法与参考变化相同。';}
 s.assessment={correct,summary,explanation:explanation.trim(),marks:[],skill:s.lesson.skill,difficulty:s.lesson.difficulty};if(typeof correct==='boolean'&&!s.lesson_result)s.lesson_result=clone(s.assessment);s.lesson_playout=status==='solved'||s.lesson_playout===true;s.last_human_assessment=clone(s.assessment);s.lesson_progress={status,ply:s.moves.length,message:summary};s.message=(summary+' '+s.assessment.explanation).trim();
 if(proof)s.assessment.proof=proof;
 if(correct===true&&ex?.why&&!proof&&!equivalent){const line=ex.steps.filter(f=>f.move),own=s.moves.length===line.length&&s.moves.every((m,i)=>m.x===line[i].move.x&&m.y===line[i].move.y);s.assessment.why=ex.why;s.assessment.why_title=own?'为什么对':'书上正解的思路';}
}
function submitSelection(s,points,ex){if(s.mode!=='lesson'||s.lesson?.objective?.kind!=='select_stones'||s.demo_active)throw new Error('当前不是选择棋子题。');if(s.lesson_attempted)throw new Error('本题已作答，请重练或选择下一题。');if(!Array.isArray(points)||!points.length||points.length>s.size*s.size)throw new Error('请至少选择一颗棋子。');const selected=[];for(const p of points){if(!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isInteger(v)||v<0||v>=s.size))throw new Error('选择坐标无效。');selected.push([...p]);}const ids=selected.map(p=>p.join(','));if(new Set(ids).size!==ids.length)throw new Error('不能重复选择同一颗棋子。');const targets=s.lesson.objective.targets.map(p=>p.join(',')),correct=ids.length===targets.length&&ids.every(id=>targets.includes(id));const summary=correct?'选择正确，所有目标白子都找到了。':'这次有遗漏或选多了，再对照每块白棋的气。',explanation=correct?'':'本次只标出你已选择的位置；重练后可以重新判断。',answerMarks=selected.map(([x,y])=>({x,y,label:correct?'△':'已选'}));s.lesson_attempted=true;s.assessment={correct,summary,explanation,marks:answerMarks,skill:s.lesson.skill,difficulty:s.lesson.difficulty};s.lesson_result=clone(s.assessment);s.last_human_assessment=clone(s.assessment);s.lesson_playout=true;s.marks=[...clone(s.lesson.marks||[]),...clone(answerMarks)];s.lesson_progress={status:correct?'solved':'failed',ply:0,message:summary};s.message=summary+' '+explanation;
 if(correct&&ex?.steps?.[0]?.text){s.assessment.why=ex.steps[0].text;s.assessment.why_title='为什么对';s.marks.push(...clone(ex.steps[0].marks.filter(m=>m.label==='气')));}}
function submitAnswer(s,answer,ex){
 if(s.mode!=='lesson'||s.lesson?.objective?.kind!=='choose_answer'||s.demo_active)throw new Error('当前不是判断题。');
 if(s.lesson_attempted)throw new Error('本题已作答，请重练或选择下一题。');
 if(typeof answer!=='string'||!s.lesson.choices.some(choice=>choice.id===answer))throw new Error('请选择题目提供的一个选项。');
 const correct=answer===s.lesson.objective.answer,summary=correct?'判断正确。':'这次判断还需再想想。';
 const explanation='';
 s.lesson_attempted=true;s.assessment={correct,summary,explanation,marks:[],selected_answer:answer,skill:s.lesson.skill,difficulty:s.lesson.difficulty};
 s.lesson_result=clone(s.assessment);s.last_human_assessment=clone(s.assessment);s.lesson_playout=true;
 s.lesson_progress={status:correct?'solved':'failed',ply:0,message:summary};s.message=(summary+' '+explanation).trim();
 if(correct&&ex?.why){s.assessment.why=ex.why;s.assessment.why_title='为什么对';s.assessment.marks=clone(ex.steps[0]?.marks||[]);s.marks=clone(s.assessment.marks);}
 if(!correct&&s.lesson.concept==='liberties'&&ex?.why){
  s.assessment.explanation=ex.why;s.marks=clone(ex.steps[0].marks);s.message=summary+ex.why;
 }
}
function undoOne(s){if(!s.history.length)throw new Error('没有可以撤回的落子。');const previous=s.history.pop();if(previous.lesson_progress===undefined)delete s.lesson_progress;Object.assign(s,previous);normalizeLessonPlayout(s);s.moves=s.moves.slice(0,s.move_number);delete s.inspection;}
export function createMatch(profiles,profileId,a){const byId=new Map(profiles.map(p=>[p.id,p]));const human=id=>{if(!byId.has(id))throw new Error('找不到对局参与者。');return {type:'human',profile_id:id,name:byId.get(id).name}};const mode=a.match_mode||'two_player';if(!['two_player','human_ai'].includes(mode))throw new Error('请选择人机或双人对弈。');const match={id:crypto.randomUUID().replaceAll('-',''),mode};
 if(mode==='human_ai'){const color=a.human_color??1;if(![1,2].includes(color))throw new Error('执棋颜色无效。');match.human_color=color;match[color===1?'black':'white']=human(profileId);match[color===1?'white':'black']={type:'ai',name:'KataGo'};}
 else{const black=a.black_profile_id||profileId,white=a.white_profile_id||profiles.find(p=>p.id!==black)?.id;if(black===white||![black,white].includes(profileId))throw new Error('请选两位不同学习者，且包含当前学习者。');match.black=human(black);match.white=human(white);}return match;
}
export function navigationLessonId(s,a,ctx){
 if(s.demo_active)throw new Error('请先返回原局面。');
 const runs={...(ctx.runs||{})},helped=new Set(ctx.helped||[]);
 if(s.lesson?.sequence&&s.moves.length&&!s.lesson_attempted)helped.add(s.lesson.id);
 if(a.type==='practice_mode'){if(!['recommended','sequential','review'].includes(a.mode))throw new Error('练习模式无效。');runs._practice_mode=a.mode;}
 const mode=runs._practice_mode||'recommended';
 return a.type==='retry'?s.lesson?.id:a.type==='lesson'?a.id:mode==='recommended'?recommend(ctx.catalog,ctx.evidence,ctx.learning,ctx.recent,s.lesson?.id,ctx.completed)?.id:practice({...ctx,runs,helped:[...helped]},s.lesson?.id,mode,a.type==='next_lesson').next_id;
}
export function applyAction(state,a,ctx){let s=clone(state);normalizeLessonResult(s);normalizeLessonPlayout(s);const type=a.type,lessonId=s.lesson?.id,wasLessonPlayout=s.lesson_playout,helped=new Set(ctx.helped||[]),runs={...(ctx.runs||{})};let event=null,note=null;
 if(lessonId&&helped.has(lessonId))s.assisted=true;
 if(['new','setup','resume_match','lesson','retry','next_lesson','practice_mode'].includes(type)&&s.lesson?.sequence&&s.moves.length&&!s.lesson_attempted)helped.add(lessonId);
 const completedLesson = s.lesson_playout && (s.lesson_result?.correct===true || s.lesson_progress?.status==='solved');
 if(['play','pass'].includes(type)&&computerTurn(s)&&!(s.lesson_playout&&(a.manual===true||completedLesson)))throw new Error('现在轮到电脑，请等待应手。');
 if(type==='play'||type==='ai_move'){
  if(s.demo_active)throw new Error('请先返回原局面。');if(s.mode==='lesson'&&s.lesson_attempted&&!s.lesson_playout)throw new Error('本轮练习已结束，请重试或下一题。');
  if(type==='ai_move'){if(!computerTurn(s))throw new Error('当前没有轮到电脑。');if(ctx.aiMove?.pass)pass(s);else if(ctx.aiMove)move(s,ctx.aiMove.x,ctx.aiMove.y);else throw new Error('电脑没有返回落点。');if(s.lesson_playout){const tactical=ctx.aiMove?.reply_reason==='capture_last_group'||ctx.aiMove?.reply_reason==='atari_last_group';s.lesson_progress={status:s.ended?'ended':'exploring',ply:s.moves.length,message:s.ended?'双方已停一手，本次续弈结束。':tactical?'对手先处理你刚才的危险棋，请继续观察这一块。':ctx.aiMove?.reply_reason==='known_refutation'?'对手抓住了这手的问题。可以接着试，也可以退回换一手。':'KataGo 已应手，请继续下一手。'};s.message=s.lesson_progress.message;}}
  else if(s.lesson_playout){
   const before=clone(s.board),result=move(s,a.x,a.y);
   s.assessment=ruleFeedback(before,s.board,a.x,a.y,3-s.to_play,result.captured);
   s.lesson_progress={status:'exploring',ply:s.moves.length,message:'已保留这手，KataGo 正在根据当前局面应对。'};
   const pending=frame=>frame?.lesson_progress?.status==='unlisted'&&frame.assessment?.correct===null;
   const proof=pending(s.history[1])?reorderedProof(s,result.captured):null;
   if(proof||result.captured&&s.lesson.sequence&&captureGoalComplete(s)&&s.history.some(pending)){
    s.assisted=true;s.lesson_playout=true;
    s.assessment=proof
     ?{...s.assessment,correct:true,summary:'这条走法也达到了目标。',explanation:proof.explanation,proof}
     :{...s.assessment,correct:true,summary:'续弈中提掉了目标棋，完成本题。',explanation:'这次按辅助完成记录。'};
    if(!s.lesson_result)s.lesson_result=clone(s.assessment);
    s.lesson_progress={status:'solved',ply:s.moves.length,message:s.assessment.summary};
   }
   s.last_human_assessment=clone(s.assessment);s.marks=clone(s.assessment.marks||[]);s.message=s.assessment.summary+' '+s.assessment.explanation;
  }
  else if(s.lesson?.objective?.kind==='choose_answer')throw new Error('请用选项按钮提交判断，不要在棋盘上落子。');else if(s.lesson?.objective?.kind==='select_stones')throw new Error('请点选白子并提交答案，不要在棋盘上落子。');else if(s.lesson?.sequence)sequencePlay(s,a.x,a.y,ctx.explanation);else move(s,a.x,a.y);
  if(type==='play'&&s.mode==='free')s.last_human_assessment=clone(s.assessment);
  if(type==='ai_move'&&ctx.aiBackend==='device'){
   s.match.local_engine={backend:'device',style:a.local_style};
   Object.assign(s.moves.at(-1),{engine_backend:'device',local_style:a.local_style});
   s.message+=' 本机 KataGo 已应手；'+s.match.unrated_reason;
  }
 }
 else if(type==='pass')pass(s);
 else if(type==='undo'){
  if(s.demo_active)throw new Error('请先返回原局面。');const sequence=s.lesson?.sequence,paired=sequence||s.lesson_playout,human=s.match?.mode==='human_ai'?s.match.human_color:null;
  if(s.match?.result)throw new Error('已确认结果的对局不能悔棋，请新开一局。');
  if(human&&!s.moves.some(m=>m.color===human))throw new Error('你还没有落子，没有可悔的决定。');
  if(s.match){delete s.match.result_proposal;delete s.match.score_proposal;delete s.match.score_request;}undoOne(s);while(s.history.length&&((paired&&s.to_play!==s.initial_player)||(human&&s.to_play!==human)))undoOne(s);
  if(sequence){s.assisted=true;helped.add(lessonId);}s.message='已退回上次落子前。';
 }
 else if(type==='retry'||type==='lesson'||type==='next_lesson'||type==='practice_mode'){
  if(s.demo_active)throw new Error('请先返回原局面。');if(type==='practice_mode'){if(!['recommended','sequential','review'].includes(a.mode))throw new Error('练习模式无效。');runs._practice_mode=a.mode;}const mode=runs._practice_mode||'recommended';let id=navigationLessonId(s,a,{...ctx,runs,helped:[...helped]});if(!id){const progress=practice({...ctx,runs,helped:[...helped]},s.lesson?.id,mode);s.message=mode==='review'?'当前没有待复习的题目。':progress.main_path_complete&&progress.study_path?.role!=='extra'?'三书主线已完成，可自选配套巩固或拓展题。':progress.book_title?`《${progress.book_title}》已导入的题目全部完成。`:'本轮题目已全部通关。';return {state:s,helped:[...helped],runs,event,note};}const lesson=(ctx.lessonById?ctx.lessonById(id):ctx.catalog.find(l=>l.id===id))||(id==='custom'?s.lesson:null);if(!lesson)throw new Error('找不到这道练习。');s=lessonState(lesson);if(s.lesson.sequence){s._branch_seed=runs[id]||0;runs[id]=(runs[id]||0)+1;}
 }
 else if(type==='new'){s=blank(a.size||9);s.match=createMatch(ctx.profiles,ctx.profileId,a);s.match_id=s.match.id;}
 else if(type==='resume_match'){if(!ctx.resumeState)throw new Error('找不到这位学习者参与的对局。');s=clone(ctx.resumeState);s.feedback=[];}
 else if(type==='hint'){if(s.mode==='lesson'&&!s.lesson_attempted){s.assisted=true;helped.add(lessonId);}s.message=s.lesson?.hint||'先数整块棋的气。';}
 else if(type==='inspect'){if(!Number.isInteger(a.x)||!Number.isInteger(a.y)||a.x<0||a.y<0||a.x>=s.size||a.y>=s.size)throw new Error('坐标无效。');const g=group(s.board,a.x,a.y);s.inspection={stones:g.stones.map(([x,y])=>({x,y})),liberties:g.liberties.map(([x,y])=>({x,y})),color:s.board[a.y][a.x]};s.marks=g.liberties.map(([x,y])=>({x,y,label:'气'}));if(g.stones.length&&s.mode==='lesson'&&!s.lesson_attempted){s.assisted=true;helped.add(lessonId);}s.message=g.stones.length?`这块棋有${g.stones.length}颗棋子、${g.liberties.length}口气。`:'这里是空点，请选一颗棋子。';}
 else if(type==='submit_selection')submitSelection(s,a.points,ctx.explanation);
 else if(type==='submit_answer')submitAnswer(s,a.answer,ctx.explanation);
 else if(type==='feedback'){const text=String(a.text||'').trim();if(!text||text.length>4000)throw new Error('想法需为1至4000字。');note={text,move_number:s.move_number,created_at:new Date().toISOString(),profile_id:ctx.profileId,lesson_id:s.lesson?.id||null};s.message='想法已保存。';}
 else if(type==='annotate'){if(!Array.isArray(a.marks)||a.marks.length>361)throw new Error('标记格式无效。');s.marks=a.marks.map(m=>{if(!Number.isInteger(m.x)||!Number.isInteger(m.y)||m.x<0||m.y<0||m.x>=s.size||m.y>=s.size)throw new Error('标记坐标无效。');return {x:m.x,y:m.y,label:String(m.label||'').slice(0,20)}});s.message=String(a.message||'').slice(0,4000);}
 else if(type==='setup'){s=blank(a.size||9);s.mode='lesson';if(!Array.isArray(a.stones)||a.stones.length>s.size*s.size)throw new Error('摆子格式无效。');for(const p of a.stones){if(!Number.isInteger(p.x)||!Number.isInteger(p.y)||p.x<0||p.y<0||p.x>=s.size||p.y>=s.size||![1,2].includes(p.color)||s.board[p.y][p.x])throw new Error('摆子坐标或颜色无效。');s.board[p.y][p.x]=p.color;}for(const p of a.stones)if(!group(s.board,p.x,p.y).liberties.length)throw new Error('初始棋块必须有气。');s.to_play=s.initial_player=a.to_play||1;if(![1,2].includes(s.to_play))throw new Error('执棋颜色无效。');s.initial_board=clone(s.board);s.lesson={id:'custom',title:String(a.title||'老师的练习题').slice(0,200),prompt:String(a.prompt||'请观察局面，再下一手。').slice(0,2000),hint:'先数整块棋的气。',stones:clone(a.stones),size:s.size};s.message=s.lesson.prompt;}
 else if(type==='demo'){if(s.demo_active||!Array.isArray(a.moves)||!a.moves.length||a.moves.length>100)throw new Error('请提供1至100手演示，且先退出已有演示。');const checked=clone(s);checked.demo_active=true;for(const m of a.moves)move(checked,m.x,m.y,m.color||checked.to_play);s._demo_backup=clone(s);s._demo_moves=clone(a.moves);s.demo_active=true;s.demo_step=0;s.demo_total=a.moves.length;if(lessonId)helped.add(lessonId);demoNext(s);}
 else if(type==='solution'){
  const kind=s.lesson?.objective?.kind,ex=ctx.explanation||null;
  if(s.demo_active||!s.lesson||(!s.lesson.sequence&&kind!=='choose_answer'&&!(kind==='select_stones'&&ex?.steps?.length)))throw new Error('请在支持参考解法的练习原局面查看。');
  const extra=a.demo===undefined?null:Number.isInteger(a.demo)?ex?.demos?.[a.demo]:null;if(a.demo!==undefined&&!extra)throw new Error('这段讲解演示暂时没有。');
  // Looking at the explanation of a problem already solved on one's own is review, not help.
  if(!(s.lesson_attempted&&s.assessment?.correct===true&&!s.assisted)){helped.add(lessonId);s.assisted=true;}
  const backup=clone(s);
  if(extra){s=lessonState(s.lesson);s.assisted=backup.assisted;s.demo_active=true;if(extra.from==='after')for(const f of ex.steps)if(f.move)move(s,f.move.x,f.move.y,f.move.color);startDemo(s,backup,explainedFrames(extra.frames));s.demo_title=extra.title;}
  else if(kind==='choose_answer'||kind==='select_stones'){
   s._demo_backup=backup;s.demo_active=true;s.demo_step=s.demo_total=1;s.demo_explained=!!ex;
   if(kind==='choose_answer'){const choice=s.lesson.choices.find(item=>item.id===s.lesson.objective.answer);s.demo_answer=clone(choice);s.message='参考答案：'+choice.label+'。'+(ex?.steps?.[0]?.text?' '+ex.steps[0].text:'返回原题后可以重新判断。');}
   else s.message='参考答案：'+ex.steps[0].text;
   s.marks=clone(ex?.steps?.[0]?.marks||[]);
  }else{
  function path(node,state,moves=[]){if(!node.children?.length)return moves.length&&node.correct!==false?moves:null;for(const child of node.children){try{const next=clone(state);next.demo_active=true;move(next,...child.move);const result=path(child,next,[...moves,{x:child.move[0],y:child.move[1]}]);if(result)return result;}catch{}}return null;}
  const initial=lessonState(s.lesson),moves=path(s.lesson.tree,initial);if(!moves)throw new Error('这道题暂时没有可演示的合法参考解法。');
  // Narrated frames replace the bare moves only when they replay exactly the same line.
  const line=ex?.steps?.filter(f=>f.move)||[],narrated=line.length===moves.length&&line.length===ex.steps.length&&line.every((f,i)=>f.move.x===moves[i].x&&f.move.y===moves[i].y);
  s=initial;s.assisted=backup.assisted;startDemo(s,backup,narrated?explainedFrames(ex.steps):moves);}
 }
 else if(type==='demo_next')demoNext(s);
 else if(type==='restore_demo'){if(!s._demo_backup)throw new Error('当前没有演示。');s=clone(s._demo_backup);s.message='已返回原局面。';}
 else if(['resign','propose_result','confirm_result','count_score','confirm_score','continue_match','toggle_dead'].includes(type)){finishMatch(s,a,ctx.profileId,ctx.ownership);}
 else throw new Error('未知操作。');
 if(ctx.explanation&&s.lesson&&s.lesson_attempted&&!s.demo_active&&!s.lesson_explain)s.lesson_explain={demos:ctx.explanation.demos.map(d=>d.title)};
 if(s.lesson_progress?.status==='unlisted'&&lessonId)helped.add(lessonId);
 if(s.lesson&&helped.has(s.lesson.id))s.assisted=true;
 if(['play','submit_selection','submit_answer'].includes(type)&&s.lesson&&s.lesson.id!=='custom'&&(!wasLessonPlayout||s.lesson_progress?.status==='solved')&&typeof s.lesson_result?.correct==='boolean')event={lesson_id:s.lesson.id,title:s.lesson.title,skill:s.lesson.skill,difficulty:s.lesson.difficulty,correct:s.lesson_result.correct,assisted:!!s.assisted,move:type==='play'?clone(s.moves.at(-1)):null,summary:s.lesson_result.summary,created_at:new Date().toISOString(),profile_id:ctx.profileId};
 normalizeLessonPlayout(s);if(type!=='inspect')delete s.inspection;
 return {state:s,helped:[...helped],runs,event,note};
}
function pass(s){if((s.mode==='lesson'&&!s.lesson_playout)||s.demo_active||s.ended)throw new Error('当前局面不能停一手。');if(s.match){delete s.match.result_proposal;delete s.match.score_proposal;}s.history.push(snap(s));s.moves.push({color:s.to_play,pass:true});s.to_play=3-s.to_play;s.move_number++;s.last_move=null;s.passes++;s.ended=s.passes>=2;s.message=s.ended?(s.lesson_playout?'双方连续停一手，本次续弈结束。':'双方连续停一手，本局结束，尚未确认胜负。'):'已停一手，轮到对方。';}
// Demo frames are bare moves, or explanation frames that also carry text and board marks
// (a frame without a move only shows its text).
function startDemo(s,backup,frames){s._demo_backup=backup;s._demo_moves=frames;s.demo_active=true;s.demo_step=0;s.demo_total=frames.length;s.demo_explained=typeof frames[0]?.text==='string';demoNext(s);}
const explainedFrames=frames=>frames.map(f=>({...(f.move?{x:f.move.x,y:f.move.y,color:f.move.color}:{}),text:f.text,marks:f.marks||[]}));
function demoNext(s){if(!s.demo_active||s.demo_step>=s.demo_total)throw new Error('没有下一手演示。');const m=s._demo_moves[s.demo_step];if(Number.isInteger(m.x))move(s,m.x,m.y,m.color||s.to_play);s.demo_step++;
 if(typeof m.text==='string'){s.message=m.text;s.marks=clone(m.marks);}else s.message=`演示第${s.demo_step}/${s.demo_total}手，可返回原局面。`;}
function finishMatch(s,a,profileId,ownership) {
 if(s.mode!=='free'||!s.match||s.demo_active)throw new Error('请在对局原局面登记结果。');
 if(s.match.result)throw new Error('这盘棋已有确认结果。');
 const side=s.match.black.profile_id===profileId?'black':s.match.white.profile_id===profileId?'white':null;
 if(!side)throw new Error('当前学习者不是对局参与者。');
 if(a.type==='continue_match') {
  if(!s.ended)throw new Error('这盘棋仍在进行中。');
  const passes=scoringRequested(s)?s.match.score_request.passes:0;
  s.ended=false;s.passes=passes;delete s.match.result_proposal;delete s.match.score_proposal;delete s.match.score_request;
  s.message='已继续对局，可以继续落子，或点下完了重新数子。';return;
 }
 if(a.type==='count_score') {
  const previous=s.match.score_proposal;
  if(previous&&a.retry!==true)return;
  const score=scorePosition(s.board,ownership);
  if(previous&&score.source==='unavailable'){s.message='AI 暂时未能完成死子判断，已保留上次数子和手工调整。';return;}
  if(!s.ended&&!s.board.some(row=>row.some(Boolean)))throw new Error('先落子开始对局，再点下完了。');
  if(!s.ended)s.match.score_request={version:1,move_number:s.moves.length,passes:s.passes,to_play:s.to_play,board:key(s.board),profile_id:profileId};
  s.ended=true;
  s.match.score_proposal=score;
  if(s.match.mode==='two_player')s.match.result_proposal={winner:score.winner,score,confirmed_by:[profileId]};
  s.message='按盘上棋子和只邻一方的空点数子，白贴7.5目。请先复核死子；有疑问可继续下，确认后保存结果。';return;
 }
 if(a.type==='toggle_dead') {
  const previous=s.match.score_proposal;
  if(!s.ended||!previous||!verifyScore(s.board,previous))throw new Error('请先点下完了，再核对死子。');
  if(!Number.isInteger(a.x)||!Number.isInteger(a.y)||!s.board[a.y]?.[a.x])throw new Error('请选择棋盘上的一颗棋子。');
  const points=group(s.board,a.x,a.y).stones,ids=new Set(points.map(point=>point.join(',')));
  const dead=previous.dead||[],remove=dead.some(point=>ids.has(point.join(',')));
  const next=remove?dead.filter(point=>!ids.has(point.join(','))):[...dead,...points];
  const score=scoreWithDead(s.board,next,{uncertain:(previous.uncertain||[]).filter(point=>!ids.has(point.join(','))),source:previous.source||'unavailable',adjusted:true});
  s.match.score_proposal=score;
  if(s.match.mode==='two_player')s.match.result_proposal={winner:score.winner,score,confirmed_by:[profileId]};
  s.message=remove?'这整块棋已恢复为活棋，请核对新的数子结果。':'这整块棋已标作死子，请核对新的数子结果。';return;
 }
 if(a.type==='confirm_score') {
  if(s.match.mode!=='human_ai'||!s.ended||(s.passes<2&&!scoringRequested(s))||!s.match.score_proposal)throw new Error('请先点下完了，复核人机数子结果。');
  const score=s.match.score_proposal;
  if(!verifyScore(s.board,score))throw new Error('棋盘已变化，请重新数子。');
  s.match.result={winner:score.winner,score,reason:'area_confirmed',confirmed_by:[profileId],confirmed_at:new Date().toISOString()};
 } else if(a.type==='resign') {
  s.match.result={winner:side==='black'?'white':'black',reason:'resign',confirmed_by:[profileId],confirmed_at:new Date().toISOString()};s.ended=true;
 } else {
  if(s.match.mode!=='two_player')throw new Error('人机对局请使用数子确认，或本人认输。');
  if(a.type==='propose_result') {
   if(!['black','white','draw'].includes(a.winner))throw new Error('结果需为黑胜、白胜或和棋。');
   delete s.match.score_proposal;s.match.result_proposal={winner:a.winner,confirmed_by:[profileId]};
  } else {
   const proposal=s.match.result_proposal;
   if(!proposal||proposal.confirmed_by.includes(profileId))throw new Error('需要另一位参与者确认相同结果。');
   if(proposal.score) {
    if(!s.ended||(s.passes<2&&!scoringRequested(s))||!verifyScore(s.board,proposal.score))throw new Error('棋盘已变化，请重新数子。');
   }
   s.match.result={...proposal,reason:proposal.score?'area_confirmed':'both_confirmed',confirmed_by:[...proposal.confirmed_by,profileId],confirmed_at:new Date().toISOString()};s.ended=true;
  }
 }
 if(s.match.result){delete s.match.result_proposal;delete s.match.score_proposal;}
 s.message=s.match.result?'对局结果已确认并保存。':'结果已提出，请另一位参与者切换自己的档案后确认。';
}
export function publicState(s){const out=clone(s);if(s.lesson)out.lesson=publicLesson(s.lesson);delete out._demo_backup;delete out._demo_moves;function clean(v){if(Array.isArray(v))v.forEach(clean);else if(v&&typeof v==='object'){for(const name of ['tree','objective','answer','solutions','solution','_branch_seed'])delete v[name];Object.values(v).forEach(clean);}}clean(out);return out;}
export function sgf(s){const xy=(x,y)=>String.fromCharCode(97+x)+String.fromCharCode(97+y);let text=`(;GM[1]FF[4]CA[UTF-8]AP[GoCoach:Cloud]SZ[${s.size}]KM[7.5]RU[Chinese]PL[${s.initial_player===2?'W':'B'}]`;for(const[color,tag]of [[1,'AB'],[2,'AW']]){const points=[];for(let y=0;y<s.size;y++)for(let x=0;x<s.size;x++)if(s.initial_board[y][x]===color)points.push('['+xy(x,y)+']');if(points.length)text+=tag+points.join('');}for(const m of s.moves)text+=';'+(m.color===1?'B':'W')+'['+(m.pass?'':xy(m.x,m.y))+']';return text+')';}
