import curation from '../data/original-extra/curation.json' with {type:'json'};
import {clone,group,play,key,boardFor,coord} from './rules.mjs';
import {bookLabels,studyPath,studyScope,studyJourney} from './study-path.mjs';
export const SKILLS={escape:'救棋与数气',capture:'打吃与提子',connect:'连接棋块',cut:'阻断直接连接',life:'死活与计算',tsumego:'死活与手筋'};
// Only the original eight base families have interchangeable rotation variants.
export function availableLesson(lesson){if(Object.hasOwn(curation.retired,lesson.id))return false;if(lesson.legacy||['escape','capture','connect'].includes(lesson.id))return false;const match=!lesson.sequence&&/^(escape|capture|connect|cut)-([12])-([1-8])$/.exec(lesson.id);return !match||Number(match[3])<=(match[2]==='1'?3:5);}
const availableCatalogs=new WeakMap();
// Frozen arrays are Worker-owned immutable snapshots. Mutable callers continue
// to be evaluated on every call so edits and tests cannot receive stale views.
export function availableLessons(catalog){
 if(!Object.isFrozen(catalog))return catalog.filter(availableLesson);
 let available=availableCatalogs.get(catalog);if(!available){available=Object.freeze(catalog.filter(availableLesson));availableCatalogs.set(catalog,available);}return available;
}
export function publicLesson(lesson){const{objective,answer,solutions,solution,tree,study_path,...visible}=bookLabels(lesson),kind=objective?.kind,path=studyPath(lesson);return {...clone(visible),...(path?{study_path:path}:{}),...(kind==='select_stones'?{interaction:kind,selection_color:3-lesson.to_play}:kind==='choose_answer'?{interaction:kind}:{}),focus_bounds:focusBounds(lesson)};}
export function validateLesson(value,{trustedAuthored=false}={}){
 const size=value?.size||9;if(![9,19].includes(size))throw new Error('题目棋盘需为9路或19路。');
 const fail=t=>{throw new Error('题目校验失败：'+t)};
 const text=(v,label,max=1200,required=true)=>{if(typeof v!=='string'||v.length>max||(required&&!v.trim())||/[\x00-\x08\x0b-\x1f]/.test(v))fail(label+'格式无效。');return v.trim()};
 const point=(v,label)=>{if(!Array.isArray(v)||v.length!==2||v.some(c=>!Number.isInteger(c)||c<0||c>=size))fail(label+'坐标超出棋盘。');return [...v]};
 if(!value||typeof value!=='object'||Array.isArray(value))fail('需要一个题目对象。');
 const id=text(value.id,'id',80);if(!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id))fail('id只支持字母数字和短横线下划线。');
 const objective=value.objective||value.goal,kind=objective?.kind,selection=kind==='select_stones',choice=kind==='choose_answer',nonMove=selection||choice;
 if(!SKILLS[value.skill]||(nonMove?(value.sequence!==false||(selection&&!['escape','tsumego'].includes(value.skill))):value.sequence!==true))fail('需要支持的连续题、选择棋子题或判断题技能。');
 if(!Number.isInteger(value.difficulty)||value.difficulty<1||value.difficulty>5)fail('难度需为1至5。');
 if(![1,2].includes(value.to_play))fail('先行方无效。');
 const out={id,title:text(value.title,'标题',160),prompt:text(value.prompt,'题目'),hint:text(value.hint,'提示'),skill:value.skill,difficulty:value.difficulty,to_play:value.to_play,sequence:!nonMove,size};
 if(value.concept!==undefined)out.concept=text(value.concept,'题型',80);
 if(!Array.isArray(value.stones)||value.stones.length<1||value.stones.length>size*size-1)fail('初始棋子数量无效。');
 const board=Array.from({length:size},()=>Array(size).fill(0));out.stones=[];
 for(const s of value.stones){const[x,y]=point([s?.x,s?.y],'棋子');if(![1,2].includes(s.color)||board[y][x])fail('初始棋子重复或颜色无效。');board[y][x]=s.color;out.stones.push({x,y,color:s.color});}
 for(const s of out.stones)if(!group(board,s.x,s.y).liberties.length)fail('初始棋块没有气。');
 if(!['capture','capture_any','authored_solution','select_stones','choose_answer'].includes(kind))fail('目标类型无效。');
 const privateBook=value.source?.kind==='book'&&value.source?.usage==='household_private'&&value.source?.answer_verified===true;
 if(nonMove&&!privateBook)fail('选择题仅接受已核对的家庭私用书题来源。');
 if(kind==='authored_solution'&&!trustedAuthored&&!(value.source?.kind==='licensed'&&value.source?.license&&value.source?.url)&&!privateBook)fail('作者答案题需要授权来源、许可和来源链接，或已核对的家庭私用书题来源。');
 if((kind==='authored_solution'||nonMove)&&privateBook)for(const name of ['title','page','problem']){const raw=value.source[name];text((name==='page'||name==='problem')&&Number.isInteger(raw)?String(raw):raw,'书题来源 '+name,600);}
 const targets=kind==='authored_solution'||choice?[]:objective.targets;
 if(!Array.isArray(targets)|| (kind!=='authored_solution'&&!choice&&(targets.length<1||targets.length>40)))fail('目标坐标无效。');
 const ps=targets.map(p=>point(p,'目标')),defender=3-out.to_play,targetSet=new Set(ps.map(p=>p.join(',')));
 if(targetSet.size!==ps.length||ps.some(([x,y])=>board[y][x]!==defender))fail('目标必须是初始对方棋子。');
 out.objective={kind,targets:ps};
 if(choice){
  if(!Array.isArray(value.choices)||value.choices.length<2||value.choices.length>8)fail('选项需为2至8项。');
  const ids=new Set(),labels=new Set();out.choices=value.choices.map(item=>{
   const id=text(item?.id,'选项id',32),label=text(item?.label,'选项文字',80);
   if(!/^[A-Za-z0-9_-]+$/.test(id)||ids.has(id)||labels.has(label))fail('选项id或文字重复，或id格式无效。');
   ids.add(id);labels.add(label);return {id,label};
  });
  if(typeof objective.answer!=='string'||!ids.has(objective.answer))fail('正确答案必须是已有选项的字符串id。');
  out.objective={kind,answer:objective.answer};
 }
 const source=value.source||{kind:'manual'};if(!['original','book','manual','licensed'].includes(source.kind))fail('来源类型无效。');
 out.source={kind:source.kind};for(const name of ['title','page','problem','note',...(source.kind==='licensed'?['url','license','attribution','author','commit','original_prompt']:[])])if(source[name]!==undefined)out.source[name]=text(String(source[name]),'来源',1200,false);
 if(privateBook)Object.assign(out.source,{usage:'household_private',answer_verified:true});
 out.marks=[];if(value.marks!==undefined&&!Array.isArray(value.marks))fail('标记需为列表。');
 for(const m of value.marks||[]){if(out.marks.length>=40)fail('标记过多。');const[x,y]=point([m.x,m.y],'标记');out.marks.push({x,y,label:text(m.label,'标记文字',16)});}
 if(choice){if(value.tree!==undefined&&value.tree!==null)fail('判断题不使用落子答案树。');return out;}
 if(selection){if(out.marks.some(mark=>board[mark.y][mark.x]!==out.to_play||mark.label!=='▲'))fail('选择棋子题只能在先手方棋子上预显示题干▲标记。');if(value.tree!==undefined&&value.tree!==null)fail('选择棋子题不使用落子答案树。');return out;}
 let count=0;const active=new Set();
 function visit(node,before,seen,removed,depth){
  if(!node||typeof node!=='object'||active.has(node)||++count>2000||depth>31)fail('答案树过大、过深或存在循环。');active.add(node);
  const clean={},captured=new Set(removed);let after=before;
  if(depth){const p=point(node.move,'答案'),color=depth%2?out.to_play:defender;try{after=play(before,...p,color,seen).board}catch(e){fail(`第${depth}手不合法：${e.message}`)}
   for(const t of targetSet){const[x,y]=t.split(',').map(Number);if(before[y][x]===defender&&after[y][x]!==defender)captured.add(t)}
   seen=[...seen,key(after)];clean.move=p;clean.explanation=text(node.explanation||'按题目收录变化继续计算。','每步讲解');}
  const children=node.children||[];if(!Array.isArray(children)||children.length>16)fail('答案分支无效。');
  const goal=kind==='capture_any'?[...targetSet].some(t=>captured.has(t)):kind==='capture'?[...targetSet].every(t=>captured.has(t)):false;
  if(children.length&&goal)fail('提子目标完成后不能继续多余走法。');
  if(!children.length&&(depth<1||(kind!=='authored_solution'&&(depth%2!==1||!goal))))fail('每个终点必须实际达成目标。');
  if(kind==='authored_solution'&&!children.length&&node.correct!==true&&!(node.result==='success'&&node.author_verdict==='correct'))fail('作者答案终点需要明确correct=true。');
  const positions=children.map(c=>point(c?.move,'子分支').join(','));if(new Set(positions).size!==positions.length)fail('答案分支重复。');
  clean.children=children.map(c=>visit(c,after,seen,captured,depth+1));if(kind==='authored_solution'&&!children.length)clean.correct=true;active.delete(node);return clean;
 }
 out.tree=visit(value.tree,board,[key(board)],new Set(),0);return out;
}
export function grade(lesson,before,after,move,captured){
 const skill=lesson.skill,targets=lesson.objective.targets,[a,b]=targets[0];let correct=false,summary='',explanation='',marks=[];
 if(skill==='escape'){const g=group(after,a,b),old=group(before,a,b);correct=after[b][a]===1&&g.liberties.length>=2;summary=correct?'救棋成功，已解除打吃。':'这块黑棋仍被打吃，再数一数整块棋的气。';explanation=`目标黑棋原有${old.liberties.length}口气，现在有${g.liberties.length}口气。相连黑棋共享气，重复空点只算一次；解除打吃不代表已经做活。`;marks=g.liberties.map(([x,y])=>({x,y,label:'气'}));}
 else if(skill==='capture'){const remaining=targets.filter(([x,y])=>after[y][x]===2).length;correct=remaining===0&&captured>=targets.length;summary=correct?'提子成功，目标白棋已全部提掉。':'还没有提掉目标白棋。';explanation=`目标共有${targets.length}颗白棋，现在还剩${remaining}颗。只有占掉整块棋最后一口气，才会提掉这块棋。`;}
 else if(skill==='connect'){const g=new Set(group(after,a,b).stones.map(p=>p.join(',')));correct=targets.every(([x,y])=>after[y][x]===1&&g.has([x,y].join(',')));summary=correct?'连接成功，目标黑棋属于同一块棋。':'目标黑棋还没有连成一块。';explanation='上下左右相邻的同色棋才相连；斜着相邻不算连接。';}
 else{
  const blocks=targets.map(point=>group(before,...point));
  const shared=blocks[0].liberties.filter(([x,y])=>blocks.every(block=>block.liberties.some(([col,row])=>col===x&&row===y)));
  const chosen=shared.find(([x,y])=>move.x===x&&move.y===y);
  const blockAll=lesson.objective.kind==='cut';
  correct=!!chosen&&(!blockAll||shared.length===1);
  const [x,y]=chosen||lesson.objective.point;
  summary=correct?'占住了白棋的直接连接点。':'再看看哪些空点同时挨着目标白棋。';
  explanation=shared.length>1?`这几块白棋共有 ${shared.length} 个直接连接点。${chosen?`你占了 ${coord(x,y,before.length)}，白棋还可以从别处连接。`:'找出它们共用的气。'}`:`${coord(x,y,before.length)} 是目标白棋共用的气。`;
  marks=[{x,y,label:'连接点'}];
 }
 if(lesson.id?.startsWith('foundation-')){
  const block=group(after,a,b);
  if(skill==='connect'){
   explanation=correct?`连起来了！这${block.stones.length}颗黑子现在一起用${block.liberties.length}口气。`:`从第一颗 ▲ 沿黑棋上下左右走，能走到每一颗 ▲ 吗？${lesson.hint}`;
   marks=correct?block.liberties.map(([x,y])=>({x,y,label:'气'})):lesson.marks;
  }else if(skill==='cut'){
   const [x,y]=lesson.objective.point;
   explanation=correct?'你抢到了白棋共用的空点。现在白棋没法一手把这些伙伴全接上了。':`白棋还能下在${coord(x,y)}，把标记的棋连起来。试试抢先占住这里。`;
   marks=[...lesson.marks,{x,y,label:'断'}];
  }else if(skill==='capture'){
   explanation=correct?`最后一口气被堵住，${captured}颗白子一起被提走了。`:'白棋还有一口气。找到紧挨着它的空点，再试一次。';
   marks=correct?targets.map(([x,y])=>({x,y,label:'×'})):block.liberties.map(([x,y])=>({x,y,label:'气'}));
  }
 }
 return {correct,summary,explanation,marks,skill,difficulty:lesson.difficulty};
}
export function learning(catalog,evidence,attemptsCount=0){
 const byId=new Map(catalog.map(l=>[l.id,l]));const independent=evidence.filter(a=>byId.has(a.lesson_id)&&!a.assisted&&(a.attempt_no||1)===1);
 const skills=Object.entries(SKILLS).filter(([id])=>catalog.some(l=>l.skill===id)).map(([id,name])=>{
  const records=independent.filter(a=>byId.get(a.lesson_id).skill===id),levels=[...new Set(catalog.filter(l=>l.skill===id).map(l=>l.difficulty))].sort((a,b)=>a-b);let difficulty=levels[0];
  for(let i=0;i<levels.length-1;i++){const d=levels[i],rs=records.filter(a=>byId.get(a.lesson_id).difficulty===d),n=Math.min(3,catalog.filter(l=>l.skill===id&&l.difficulty===d&&!l.legacy).length);if(!n||rs.length<n||rs.filter(a=>a.correct).length/rs.length<.75)break;difficulty=levels[i+1];}
  const last=records.slice(-2);if(last.length===2&&last.every(a=>!a.correct)&&byId.get(last[0].lesson_id).difficulty===byId.get(last[1].lesson_id).difficulty)difficulty=Math.min(difficulty,Math.max(1,byId.get(last[0].lesson_id).difficulty-1));
  return {id,name,stage:records.length<3?'待评估':difficulty===1?'继续巩固基础':`可练习难度 ${difficulty}`,independent_attempts:records.length,total:records.length,correct:records.filter(a=>a.correct).length,accuracy:records.length?records.filter(a=>a.correct).length/records.length:null,next_difficulty:difficulty};
 });
 return {stage:independent.length<3?'待评估':'按技能逐项练习（不对应段位）',attempts_count:attemptsCount,independent_attempts:independent.length,independent_correct:independent.filter(a=>a.correct).length,skills};
}
const CONCEPT_NAMES={double_atari:'双打吃',ladder:'征吃',snapback:'倒扑',connection_trap:'接不归',edge_chase:'边线追吃',capture_race:'对杀',atari:'打吃',net:'枷吃',gate:'门吃',hug:'抱吃',wedge:'挖吃'};
const CONCEPT_SEQUENCE={double_atari:10,ladder:20,net:30,gate:40,edge_chase:50,snapback:60,connection_trap:70,hug:80,wedge:90,atari:100};
export function recommend(catalog,evidence,stats,recent=[],currentId=null,completedIds=[]){
 const scope=studyScope(availableLessons(catalog),currentId,completedIds);
 if(scope){
  const pool=scope.lessons.filter(l=>!scope.completed.has(l.id)),index=scope.lessons.findIndex(l=>l.id===currentId);
  const lesson=(index>=0?scope.lessons.slice(index+1).find(l=>!scope.completed.has(l.id)):null)||pool[0];
  if(!lesson)return null;
  if(scope.path.role==='foundation')return {...publicLesson(lesson),reason:`基础闯关 · ${studyPath(lesson).chapter}，继续练原创题。`,adjustment:{kind:'foundation',skill:lesson.skill,concept:lesson.concept,group:'基础闯关',streak:0,window:30}};
  return {...publicLesson(lesson),reason:scope.explicit_extra?'继续当前自选的拓展题集。':`按《${scope.path.title}》原书题号继续练习。`,adjustment:{kind:scope.explicit_extra?'study_extra':'study_path',skill:lesson.skill,concept:lesson.concept||null,group:scope.path.title,streak:0,window:30}};
 }
 const journey=studyJourney(availableLessons(catalog),currentId,completedIds,recent);
 if(journey){
  const {next,path,reinforce}=journey;if(!next)return null;
  const name=next.theme||path.chapter;
  return {...publicLesson(next),reason:reinforce?`${name}最近连着两道没做对，先换一道容易些的再练。`:`学习路线 · ${path.chapter}，接着往下练。`,
   adjustment:{kind:reinforce?'reinforce':'journey',skill:next.skill,concept:next.concept||null,group:name,streak:reinforce?2:0,window:30}};
 }
 const byId=new Map(catalog.map(l=>[l.id,l])),groupKey=l=>l.concept?`concept:${l.skill}:${l.concept}`:`skill:${l.skill}`;
 const valid=recent.filter(a=>byId.has(a.lesson_id)&&typeof a.correct==='boolean').slice(0,30),seen=new Set(evidence.map(a=>a.lesson_id)),groups=[];
 for(const l of catalog.filter(availableLesson)){const id=groupKey(l);if(!groups.some(g=>g.id===id))groups.push({id,skill:l.skill,name:CONCEPT_NAMES[l.concept]||l.concept||SKILLS[l.skill],lessons:[],records:[]});groups.find(g=>g.id===id).lessons.push(l);}
 for(const g of groups){g.records=valid.filter(a=>groupKey(byId.get(a.lesson_id))===g.id);g.wins=0;g.losses=0;const won=new Set(),lost=new Set();for(const a of g.records){if(a.correct!==true||a.assisted)break;if(!won.has(a.lesson_id)){won.add(a.lesson_id);g.wins++;}}for(const a of g.records){if(a.correct!==false)break;if(!lost.has(a.lesson_id)){lost.add(a.lesson_id);g.losses++;}}g.count=evidence.filter(a=>byId.has(a.lesson_id)&&groupKey(byId.get(a.lesson_id))===g.id).length;}
 const latest=valid[0],lastGroup=latest?groupKey(byId.get(latest.lesson_id)):null;let run=0;for(const a of valid){if(groupKey(byId.get(a.lesson_id))!==lastGroup)break;run++;}
 const pool=groups.filter(g=>!(run>=3&&g.id===lastGroup&&groups.length>1));let chosen=pool.filter(g=>g.losses>=2).sort((a,b)=>valid.indexOf(a.records[0])-valid.indexOf(b.records[0]))[0];let kind=chosen?'reinforce':null;
 if(!chosen&&latest?.correct===false&&run===1){chosen=pool.find(g=>g.id===lastGroup);kind='retry_skill';}
 if(!chosen){chosen=[...pool].sort((a,b)=>(a.count+2*a.records.length+(a.wins>=3?12:0)+(Math.min(...a.lessons.map(l=>l.difficulty))>(stats.skills.find(s=>s.id===a.skill)?.next_difficulty||1)?100:0))-(b.count+2*b.records.length+(b.wins>=3?12:0)+(Math.min(...b.lessons.map(l=>l.difficulty))>(stats.skills.find(s=>s.id===b.skill)?.next_difficulty||1)?100:0)))[0];kind=groups.some(g=>g.wins>=3)?'reduce_frequency':run>=3?'rotate':'balanced';}
 const stat=stats.skills.find(s=>s.id===chosen.skill),levels=[...new Set(chosen.lessons.map(l=>l.difficulty))].sort((a,b)=>a-b);let desired=stat?.next_difficulty||levels[0];
 if(kind==='reinforce')desired=Math.min(desired,Math.max(1,byId.get(chosen.records[0].lesson_id).difficulty-1));
 const difficulty=[...levels].reverse().find(d=>d<=desired)||levels[0],candidates=chosen.lessons.filter(l=>l.difficulty===difficulty),excluded=currentId||latest?.lesson_id,recentIds=new Set(valid.slice(0,3).map(a=>a.lesson_id));
 const other=candidates.filter(l=>l.id!==excluded),eligible=other.length?other:candidates,rested=eligible.filter(l=>!recentIds.has(l.id)),fresh=(rested.length?rested:eligible).filter(l=>!seen.has(l.id));
 const lesson=(fresh.length?fresh:rested.length?rested:[...eligible].sort((a,b)=>{const ai=valid.findIndex(v=>v.lesson_id===a.id),bi=valid.findIndex(v=>v.lesson_id===b.id);return (bi<0?1e6:bi)-(ai<0?1e6:ai);}))[0];
 const cooled=groups.find(g=>g.wins>=3&&g.id!==chosen.id);if(kind==='reduce_frequency'&&!cooled)kind='balanced';let reason=kind==='reinforce'?`${chosen.name}最近连续${chosen.losses}道不同题答错，优先换题巩固${difficulty<byId.get(chosen.records[0].lesson_id).difficulty?'，先降低难度':''}。`:kind==='retry_skill'?`刚才的${chosen.name}还没掌握，换一道题再练一次。`:kind==='rotate'?`刚连续练了同一类题，先换成${chosen.name}；需要巩固的内容之后还会安排。`:kind==='reduce_frequency'?`${cooled.name}近期连续做对${cooled.wins}道不同题，暂时少安排一些，换练${chosen.name}。`:`根据近期练习和首次作答记录，换练${chosen.name}。`;
 return {...publicLesson(lesson),reason,adjustment:{kind,skill:chosen.skill,concept:lesson.concept||null,group:chosen.name,streak:kind==='reinforce'?chosen.losses:kind==='reduce_frequency'?cooled.wins:0,window:30}};
}

export function focusBounds(lesson){const size=lesson.size||9,points=(lesson.stones||[]).map(p=>Array.isArray(p)?p:[p.x,p.y]);function walk(n){if(n?.move)points.push(n.move);for(const c of n?.children||[])walk(c);}walk(lesson.tree);const valid=points.filter(p=>p.length>=2&&p.every(Number.isInteger)&&p[0]>=0&&p[1]>=0&&p[0]<size&&p[1]<size);return valid.length?{min_x:Math.min(...valid.map(p=>p[0])),min_y:Math.min(...valid.map(p=>p[1])),max_x:Math.max(...valid.map(p=>p[0])),max_y:Math.max(...valid.map(p=>p[1]))}:null;}
const LICENSED_CHAPTERS={3:'基础',4:'进阶',5:'挑战'};
export function sequentialCollection(lesson){const path=studyPath(lesson);if(path?.role==='main')return ['book',path.title];const source=lesson?.source||{};return ['book','licensed'].includes(source.kind)&&source.title?[source.kind,source.title]:null;}
export function sequentialChapter(lesson){if(!lesson)return null;if(lesson.concept)return lesson.concept;if(lesson.source?.kind==='licensed')return LICENSED_CHAPTERS[lesson.difficulty]||'练习';return null;}
export function sequentialProblemNumber(lesson){const values=String(lesson?.source?.problem||'').match(/\d+/g)||String(lesson?.id||'').match(/\d+/g);return values?Number(values.at(-1)):Infinity;}
function sameCollection(a,b){return !!a&&!!b&&a[0]===b[0]&&a[1]===b[1];}
const lessonIdCollator=new Intl.Collator(undefined,{numeric:true});
export function practice(ctx,currentId=null,mode=ctx.runs?._practice_mode||'recommended',advance=false){
 if(mode!=='review'){
  const scope=studyScope(availableLessons(ctx.catalog),currentId,ctx.completed||[]);
  if(scope){
   const current=ctx.catalog.find(l=>l.id===currentId),currentPath=studyPath(current),path=scope.path?.id===currentPath?.id&&scope.path?.role===currentPath?.role?currentPath:scope.path||(currentPath?.role==='main'?currentPath:null);
   const catalog=scope.path?scope.lessons:scope.main.filter(l=>studyPath(l).id===path?.id),completed=scope.completed,pool=catalog.filter(l=>!completed.has(l.id)),index=catalog.findIndex(l=>l.id===currentId);
   const next=(advance&&index>=0?catalog.slice(index+1).find(l=>!completed.has(l.id)):null)||pool[0],nextPath=studyPath(next);
   const review=new Set([...(ctx.helped||[]),...(ctx.evidence||[]).filter(a=>a.correct===false).map(a=>a.lesson_id)]);
   const foundation=path?.role==='foundation';
   return {mode,study_path:path,path_title:foundation?'基础闯关':scope.explicit_extra?'自选拓展':'三书主线',book_title:foundation?'基础闯关':path?.title||null,chapter:path?.chapter||null,book_complete:pool.length===0,main_path_complete:scope.main.every(l=>completed.has(l.id)),next_book_title:nextPath&&nextPath.id!==currentPath?.id?nextPath.title:null,total:catalog.length,completed:catalog.filter(l=>completed.has(l.id)).length,remaining:pool.length,current_index:index<0?null:index+1,next_index:next?catalog.indexOf(next)+1:null,review_count:pool.filter(l=>review.has(l.id)).length,next_id:next?.id||null};
  }
 }
 const journey=mode==='recommended'?studyJourney(availableLessons(ctx.catalog),currentId,ctx.completed||[],ctx.recent||[]):null;
 if(journey){
  const {lessons,completed,index,next,path}=journey,chapter=(journey.current||path)?.chapter||null,solved=lessons.filter(l=>completed.has(l.id)).length;
  const review=new Set([...(ctx.helped||[]),...(ctx.evidence||[]).filter(a=>a.correct===false).map(a=>a.lesson_id)]);
  return {mode,study_path:journey.current||path,path_title:'学习路线',book_title:null,chapter,total:lessons.length,completed:solved,remaining:lessons.length-solved,
   current_index:index<0?null:index+1,next_index:next?lessons.indexOf(next)+1:null,review_count:lessons.filter(l=>review.has(l.id)&&!completed.has(l.id)).length,next_id:next?.id||null,next_chapter:path?.chapter||null};
 }
 const current=ctx.catalog.find(l=>l.id===currentId),collection=mode==='sequential'?sequentialCollection(current):null;
 const catalogIndex=new Map(ctx.catalog.map((l,i)=>[l,i]));
 let ordered=ctx.catalog.filter(l=>!l.legacy).sort((a,b)=>a.id.replace(/\d+$/,'')===b.id.replace(/\d+$/,'')?lessonIdCollator.compare(a.id,b.id):catalogIndex.get(a)-catalogIndex.get(b));
 if(mode==='sequential'){
  if(collection){ordered=ordered.filter(l=>sameCollection(sequentialCollection(l),collection));ordered.sort((a,b)=>(collection[0]==='licensed'?(a.difficulty-b.difficulty)||0:0)||sequentialProblemNumber(a)-sequentialProblemNumber(b)||a.id.localeCompare(b.id));}
  else {ordered=ordered.filter(l=>!sequentialCollection(l));const index=new Map(ordered.map((l,i)=>[l.id,i]));ordered.sort((a,b)=>{const ac=a.concept?1:0,bc=b.concept?1:0;if(ac!==bc)return ac-bc;if(!ac)return (index.get(a.id)-index.get(b.id));return (CONCEPT_SEQUENCE[a.concept]??99)-(CONCEPT_SEQUENCE[b.concept]??99)||(a.difficulty-b.difficulty)||(index.get(a.id)-index.get(b.id));});}
 }
 const catalog=ordered.filter(availableLesson),completed=new Set(ctx.completed||[]),review=new Set([...(ctx.helped||[]),...(ctx.evidence||[]).filter(a=>a.correct===false).map(a=>a.lesson_id)]);
 const pool=catalog.filter(l=>!completed.has(l.id)&&(mode!=='review'||review.has(l.id))),index=catalog.findIndex(l=>l.id===currentId),anchor=ordered.findIndex(l=>l.id===currentId);
 let next=pool[0];if(advance&&anchor>=0)next=pool.find(l=>ordered.indexOf(l)>anchor)||pool[0];
 const reviewCount=catalog.filter(l=>review.has(l.id)&&!completed.has(l.id)).length;
 return {...(collection?{book_title:collection[1],chapter:sequentialChapter(current),book_complete:pool.length===0}:{}),mode,total:catalog.length,completed:catalog.filter(l=>completed.has(l.id)).length,remaining:catalog.filter(l=>!completed.has(l.id)).length,current_index:index<0?null:index+1,next_index:next?catalog.indexOf(next)+1:null,review_count:reviewCount,next_id:next?.id||null};
}
