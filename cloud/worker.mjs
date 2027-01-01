import {aiPairing,aiRatings,aiSettlement,aiLevels} from './ai-rating.mjs';
import {videoResponse} from './video.mjs';
import {reviewPosition,ruleReview,authorReview,engineReview,deferredReview,insightReview,unavailableReview,setReview} from './lesson-review.mjs';
import {builtinLessons,loadCatalog,snapshotVersion,fullLesson,publicCatalogText,lessonListItem,syncSnapshot,growthCatalog,formatVersion} from './catalog.mjs';
import {bookLabels} from './study-path.mjs';
import {growthFor} from './growth.mjs';
import {freePlayFor,countArea,scoringRequested,scorePosition,scoreWithDead,verifyScore} from './free-play.mjs';
import {clone,play,key,coord} from './rules.mjs';
import {learning,recommend,publicLesson,validateLesson,practice,availableLesson} from './curriculum.mjs';
import {lessonState,applyAction,localMatchMove,navigationLessonId,computerTurn,normalizeLessonPlayout,normalizeLessonResult,lessonPlayoutActive,lessonTacticalReply,publicState,sgf} from './game.mjs';
import {lessonRegion,SANDBOX_MARGIN,inRegion,localFallbackMove,validateSandboxPosition,frameOutsideRegion,sandboxCandidates,sandboxEnginePosition,sandboxComparison} from './local-reply.mjs';
import {studyPath} from './study-path.mjs';
import {EXPLAIN_VERSION} from './explain.mjs';
import {teacherReplay,teacherResponse,TEACHER_REPLAY_PROMPT,repairLessonExplanation} from './teacher-replay.mjs';
import {lessonCoach} from './lesson-coach.mjs';
import {lessonInsight,wrongTry} from './lesson-insights.mjs';
import {foundationExplanation} from './foundation.mjs';
import {digest,equal,cookies,authenticated,makeSession,sessionCookie,profileCookie,encrypt,decrypt} from './auth.mjs';
const enc=new TextEncoder(),MAX_STATE_BYTES=1500000;
const now=()=>new Date().toISOString();
const household=env=>env.HOUSEHOLD_ID||'home';
const parse=(text,fallback=null)=>text?JSON.parse(text):fallback;
function normalizeStatePlayout(state){normalizeLessonResult(state);normalizeLessonPlayout(state);for(const history of state.history||[]){const snapshot={mode:state.mode,lesson:state.lesson,...history};normalizeLessonResult(snapshot);normalizeLessonPlayout(snapshot);history.lesson_playout=snapshot.lesson_playout;if(snapshot.lesson_result!==undefined)history.lesson_result=snapshot.lesson_result;}return state;}
const rows=async stmt=>(await stmt.all()).results||[];
function jsonText(text,status=200,extra={}){return new Response(text,{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extra}});}
function json(value,status=200,extra={}){return jsonText(JSON.stringify(value),status,extra);}
function error(message,status=400){return json({error:message},status);}
function fail(message,status=400){throw Object.assign(new Error(message),{status});}
function originAllowed(request){const origin=request.headers.get('Origin');return !origin||origin===new URL(request.url).origin;}
function sizeCheck(value,max=MAX_STATE_BYTES){const text=JSON.stringify(value);if(enc.encode(text).byteLength>max)fail('本次内容超出保存上限，请拆分题目或导出历史后新开一局。',413);return text;}
async function body(request,max=32768){if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))fail('需要JSON请求。',415);if(Number(request.headers.get('Content-Length')||0)>max)fail('请求过大。',413);const text=await request.text();if(enc.encode(text).byteLength>max)fail('请求过大。',413);let value;try{value=JSON.parse(text)}catch{fail('JSON格式无效。')}if(!value||typeof value!=='object'||Array.isArray(value))fail('请求需为JSON对象。');return value;}
async function initialize(env){const hh=household(env);let family=await env.DB.prepare('SELECT revision FROM households WHERE id=?').bind(hh).first();if(!family){const s=JSON.stringify(lessonState(builtinLessons.find(l=>l.id==='escape-1-1')||builtinLessons[0]));await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO households(id) VALUES(?)').bind(hh),env.DB.prepare('INSERT OR IGNORE INTO profiles(household_id,id,name,state_json) VALUES(?,?,?,?)').bind(hh,'parent','我',s),env.DB.prepare('INSERT OR IGNORE INTO profiles(household_id,id,name,state_json) VALUES(?,?,?,?)').bind(hh,'child','宝宝',s)]);family=await env.DB.prepare('SELECT revision FROM households WHERE id=?').bind(hh).first();}return family;}
async function catalogResponse(env,hh){
 for(let attempt=0;attempt<3;attempt++){try{return jsonText(await publicCatalogText(env,hh,await loadCatalog(env,hh)))}catch(error){if(!error.catalogChanged||attempt===2)throw error}}
}
async function load(env,request,forcedId=null){
 for(let attempt=0;attempt<3;attempt++){try{return await loadOnce(env,request,forcedId)}catch(error){if(!error.catalogChanged||attempt===2)throw error}}
}
async function loadOnce(env,request,forcedId=null){
 const hh=household(env),account=env.ACCOUNT;
 const family=account?await env.DB.prepare('SELECT revision FROM households WHERE id=?').bind(hh).first():await initialize(env);
 const profiles=account?.privateLibrary===false?[{id:account.id,name:account.name}]:account
  ?await rows(env.DB.prepare('SELECT profile_id AS id,username AS name FROM go_accounts WHERE household_id=? ORDER BY profile_id').bind(hh))
  :await rows(env.DB.prepare('SELECT id,name FROM profiles WHERE household_id=? ORDER BY created_at,id').bind(hh));
 const proposed=forcedId||cookies(request).go_profile;
 const id=account?account.id:profiles.some(p=>p.id===proposed)?proposed:profiles.some(p=>p.id==='parent')?'parent':profiles[0]?.id;
 if(!family||!profiles.some(profile=>profile.id===id))fail('学习档案不存在。',403);
 const sync=await syncSnapshot(env,hh,id);sync.revision=family.revision;
 const [row,catalog,evidence,recent,total,notes,markers,completedRows]=await Promise.all([
 env.DB.prepare('SELECT * FROM profiles WHERE household_id=? AND id=?').bind(hh,id).first(),
 loadCatalog(env,hh),
 rows(env.DB.prepare('SELECT record_json FROM evidence WHERE household_id=? AND profile_id=? ORDER BY created_at,lesson_id').bind(hh,id)),
 rows(env.DB.prepare('SELECT record_json FROM attempts WHERE household_id=? AND profile_id=? ORDER BY id DESC LIMIT 30').bind(hh,id)),
 env.DB.prepare('SELECT COUNT(*) AS count FROM attempts WHERE household_id=? AND profile_id=?').bind(hh,id).first(),
 rows(env.DB.prepare('SELECT record_json FROM notes WHERE household_id=? AND profile_id=? ORDER BY id DESC LIMIT 10').bind(hh,id)),
 rows(env.DB.prepare('SELECT lesson_id FROM helped_lessons WHERE household_id=? AND profile_id=?').bind(hh,id)),
 rows(env.DB.prepare("SELECT DISTINCT lesson_id FROM attempts WHERE household_id=? AND profile_id=? AND json_extract(record_json,'$.correct')=1").bind(hh,id))]);
 let state=parse(row.state_json);let matchRow=null;if(state.match_id){matchRow=await env.DB.prepare('SELECT * FROM matches WHERE household_id=? AND id=? AND (black_profile_id=? OR white_profile_id=?)').bind(hh,state.match_id,id,id).first();if(matchRow&&!state.demo_active)state=parse(matchRow.state_json);}normalizeStatePlayout(state);
 if(state.match?.local_first)state.match.unrated_reason=localPracticeReason;
 state.revision=family.revision;state.feedback=notes.map(n=>parse(n.record_json)).reverse();
 if(state.lesson)state.lesson=bookLabels(state.lesson);
 const independent=evidence.map(a=>parse(a.record_json)),latest=recent.map(a=>parse(a.record_json));const stats=learning(catalog,independent,total.count),chosen=recommend(catalog,independent,stats,latest,state.lesson?.id,completedRows.map(r=>r.lesson_id));
 const recommended=chosen?await fullLesson(env,hh,catalog,chosen.id):null;stats.recommendation=recommended?{...publicLesson(recommended),reason:chosen.reason,adjustment:chosen.adjustment}:null;
 const helped=[...new Set([...parse(row.helped_json,[]),...markers.map(m=>m.lesson_id)])];if(state.lesson&&helped.includes(state.lesson.id))state.assisted=true;
 return {hh,sync,revision:family.revision,profileId:id,profile:{id,name:account?.name||row.name},profiles,state,matchRow,catalog,evidence:independent,recent:latest,learning:stats,helped,completed:completedRows.map(r=>r.lesson_id),runs:parse(row.runs_json,{}),row};
}
export async function contextKey(s){return digest(JSON.stringify({size:s.size,board:s.board,moves:s.moves,to_play:s.to_play,mode:s.mode,lesson:s.lesson?.id||null,match:s.match_id||null,demo:!!s.demo_active,...(s.assessment?.review?{review:s.assessment.review}:{})}));}
const localPracticeReason='本机练习局保存棋谱，不计人机对战分、自由积分及胜负统计。';
function unratedMatch(state){return state?.match?.rated===false||state?.match?.local_engine?.backend==='device';}
async function completedMatchStates(env,ctx) {
 // Project only the fields needed to verify scored games, excluding undo history and notes.
 const result=await rows(env.DB.prepare(`SELECT json_object(
   'mode',json_extract(state_json,'$.mode'),
   'size',size,
   'match_id',json_extract(state_json,'$.match_id'),
   'match',json_extract(state_json,'$.match'),
   'ended',json_extract(state_json,'$.ended'),
   'initial_board',json_extract(state_json,'$.initial_board'),
   'board',json_extract(state_json,'$.board'),
   'passes',json_extract(state_json,'$.passes'),
   'to_play',json_extract(state_json,'$.to_play'),
   'moves',json_extract(state_json,'$.moves')
  ) AS scoring_json FROM matches
  WHERE household_id=? AND (black_profile_id=? OR white_profile_id=?)
  AND result_json IS NOT NULL`).bind(ctx.hh,ctx.profileId,ctx.profileId));
 return result.map(row=>parse(row.scoring_json)).filter(state=>!unratedMatch(state));
}
async function ratingFor(env,ctx) {
 const [stats,ratings,completed]=await Promise.all([
  rows(env.DB.prepare('SELECT * FROM match_stats WHERE household_id=? AND profile_id=?').bind(ctx.hh,ctx.profileId)),
  rows(env.DB.prepare('SELECT size,rating,games FROM ratings WHERE household_id=? AND profile_id=?').bind(ctx.hh,ctx.profileId)),
  completedMatchStates(env,ctx)
 ]);
 const freePlay=freePlayFor(completed,{profileId:ctx.profileId,currentState:ctx.state});
 const aiBySize=aiRatings(completed,ctx.profileId,ctx.state.match?.id,ctx.state);
 if(unratedMatch(ctx.state)){
  freePlay.current_match={id:ctx.state.match.id,status:'ineligible',points:0,outcome:null,reason:ctx.state.match.unrated_reason};
  const current=aiBySize[ctx.state.size];
  current.preview={win:0,loss:0,draw:0};
  if(current.qualification)Object.assign(current.qualification,{eligible:false,reason:ctx.state.match.unrated_reason});
 }
 const byId=new Map(ctx.catalog.map(lesson=>[lesson.id,lesson]));
 const xp=ctx.evidence.filter(attempt=>attempt.correct&&!attempt.assisted&&(attempt.attempt_no||1)===1)
  .reduce((sum,attempt)=>sum+10*(byId.get(attempt.lesson_id)?.difficulty||1),0);
 const bySize=stats.map(stat=>({
  size:stat.size,mode:stat.mode,matches_played:stat.played,
  wins:stat.wins,losses:stat.losses,draws:stat.draws,
  win_rate:stat.played?stat.wins/stat.played:null,
  ...(stat.mode==='two_player'?{
   rating:Math.round(ratings.find(rating=>rating.size===stat.size)?.rating||1000),
   rated_games:ratings.find(rating=>rating.size===stat.size)?.games||0
  }:{})
 }));
 const current=ratings.find(rating=>rating.size===ctx.state.size);
 const summaryMode=ctx.state.match?.mode||'two_player';
 const summary=stats.find(stat=>stat.size===ctx.state.size&&stat.mode===summaryMode);
 const played=summary?.played||0,wins=summary?.wins||0;
 return {
  free_play:freePlay,ai_levels:aiLevels(),ai_by_size:aiBySize,summary_size:ctx.state.size,summary_mode:summaryMode,
  total_completed_matches:stats.reduce((total,stat)=>total+stat.played,0),
  practice_level:1+Math.floor(xp/100),practice_xp:xp,
  matches_played:played,wins,losses:summary?.losses||0,draws:summary?.draws||0,
  win_rate:played?wins/played:null,rating:current?Math.round(current.rating):null,
  provisional:!current||current.games<5,by_size:bySize,
  rating_note:'人机对战分按棋盘大小匹配下一局对手。双人等级分单独计算。'
 };
}

function matchSummary(row){const state=parse(row.state_json,{});return {id:row.id,mode:row.mode,size:row.size,players:{black:parse(row.black_json),white:parse(row.white_json)},black:parse(row.black_json),white:parse(row.white_json),move_number:row.move_number,ended:!!row.ended,awaiting_score:!!row.ended&&!row.result_json,result:parse(row.result_json),result_proposal:state.match?.result_proposal||null,...(unratedMatch(state)?{local_first:state.match.local_first,rated:false,unrated_reason:state.match.local_first?localPracticeReason:state.match.unrated_reason,local_engine:state.match.local_engine}:{}),updated_at:row.updated_at};}
// Old answers are keyed to this exact board. Rebuild the visual examples on read
// so reopening one doesn't ask the model again or write to the learner's record.
async function savedTeacherAnswer(env,ctx,row){
 const saved=parse(row?.record_json);
 if(!saved||saved.replay?.version>=2)return saved;
 try{
  const explanation=await lessonExplanation(env,ctx.hh,ctx.state);
  const replay=teacherReplay(ctx.state,explanation);
  if(replay)return {...saved,replay,text:saved.question?saved.text:(replay.summary||saved.text)};
 }catch{
  // A legacy position that cannot be replayed should still open with its saved answer.
 }
 return saved;
}
function teacherEvidence(replay){
 if(!replay)return undefined;
 const describe=steps=>steps.map(({move,text,marks,legend},index)=>({
  index:index+1,move,coordinate:move&&!move.pass?coord(move.x,move.y,replay.size):undefined,text,marks,legend
 }));
 return {
  source:replay.source,summary:replay.summary,initial_board:replay.initial_board,
  steps:describe(replay.steps),
  examples:(replay.examples||[]).map(example=>({
   title:example.title,description:example.description,outcome:example.outcome,
   initial_board:key(example.initial_board)===key(replay.initial_board)?undefined:example.initial_board,steps:describe(example.steps)
  }))
 };
}
async function publicContext(env,ctx,answered){const key=await contextKey(ctx.state);const [matches,explanation,rating,growthLessons,notes]=await Promise.all([
 rows(env.DB.prepare('SELECT * FROM matches WHERE household_id=? AND (black_profile_id=? OR white_profile_id=?) ORDER BY updated_at DESC LIMIT 5').bind(ctx.hh,ctx.profileId,ctx.profileId)),
 env.DB.prepare('SELECT record_json FROM llm_explanations WHERE household_id=? AND profile_id=? AND context_key=? ORDER BY id DESC LIMIT 1').bind(ctx.hh,ctx.profileId,key).first(),ratingFor(env,ctx),growthCatalog(env,ctx.hh,ctx.catalog,ctx.evidence),
 ctx.state.lesson_attempted&&!ctx.state.demo_active?(answered?.state.lesson?.id===ctx.state.lesson?.id&&answered?.explanation!==undefined?answered.explanation:lessonExplanation(env,ctx.hh,ctx.state)):null]);
 let coach=null;
 try{coach=lessonCoach(ctx.state,notes);}catch{console.warn('Skipped unavailable lesson replay');}
 const players=env.ACCOUNT?{profiles:[ctx.profile],match_players:ctx.profiles}:{profiles:ctx.profiles};
 return {...publicState(ctx.state),lesson_coach:coach,sync:ctx.sync,practice_mode:ctx.runs._practice_mode||'recommended',practice_progress:practice(ctx,ctx.state.lesson?.id,ctx.runs._practice_mode||'recommended',true),revision:ctx.revision,profile:ctx.profile,...players,learning:ctx.learning,completed_lesson_ids:ctx.completed||[],growth:growthFor(growthLessons,ctx.evidence,{profileId:ctx.profileId}),recent_attempts:ctx.recent.slice(0,10),recent_matches:matches.map(matchSummary),computer_turn:computerTurn(ctx.state),context_key:key,llm_explanation:await savedTeacherAnswer(env,ctx,explanation),rating,engine:engineConfiguration(env,ctx.state)};
}
function guard(){return 'EXISTS(SELECT 1 FROM households WHERE id=? AND op_token=?)';}
async function commit(env,ctx,build){const token=crypto.randomUUID(),expectedCatalog=snapshotVersion(ctx.catalog),statements=build(token);
 const catalogGuard=expectedCatalog?` AND COALESCE((SELECT '${formatVersion}:'||epoch||':'||revision FROM catalog_versions WHERE household_id=?),'${formatVersion}:empty:0')=?`:'';
 const out=await env.DB.batch([env.DB.prepare('UPDATE households SET revision=revision+1,op_token=? WHERE id=? AND revision=?'+catalogGuard).bind(token,ctx.hh,ctx.revision,...(expectedCatalog?[ctx.hh,expectedCatalog]:[])),...statements]);return (out[0].meta?.changes||0)===1;}

async function conflict(env,request){return json({error:'棋盘已在另一设备更新，请查看最新局面后重试。',state:await publicContext(env,await load(env,request))},409);}
function timeoutBudget(value,fallback,maximum){const numeric=Number(value);return Number.isFinite(numeric)&&numeric>0?Math.min(maximum,Math.max(1,Math.floor(numeric))):fallback;}
function engineBackends(env){
 if(env.ACCOUNT&&!env.ACCOUNT.privateLibrary)return {cloudflare:null,vps:null};
 const cloudflare=env.ENGINE?{label:'Cloudflare',backend:'cloudflare',stub:()=>env.ENGINE.get(env.ENGINE.idFromName('katago'))}:null;
 const vps=env.ENGINE_URL&&env.ENGINE_TOKEN?{url:env.ENGINE_URL,token:env.ENGINE_TOKEN,label:'VPS',backend:'vps'}:null;
 return {cloudflare,vps};
}
function isMatchedGame(state){
 return state.mode==='free'&&state.match?.mode==='human_ai'&&[1,2].includes(state.match.ai_pairing?.version);
}
function engineConfiguration(env,state){
 const {cloudflare,vps}=state.match?.local_first?{}:engineBackends(env),last=['cloudflare','vps','device'].includes(state.engine_backend)?state.engine_backend:null;
 const device=last==='device';
 return {available:!!(cloudflare||vps),adaptive_available:false,cloudflare_configured:!!cloudflare,vps_configured:!!vps,backend:last,last_backend:last,
  name:device?'KataGo · 本机计算':'KataGo · 计算服务',
  status:last?`最近一次AI应手来自${device?'本机设备':last==='cloudflare'?'Cloudflare计算服务':'VPS后备通道'}`:cloudflare||vps?'已配置计算服务，尚无成功应手记录':'未连接计算服务',
  note:unratedMatch(state)?state.match.unrated_reason:'匹配对局整局使用同一档KataGo陪练。计算通道切换保持档位不变；服务唤醒时可能需要稍等。上次成功来源不代表此刻在线。',
  ...(device?{local_style:state.match?.local_engine?.style}:{}),error:''};
}
function backendError(label,message,retryable){return Object.assign(new Error(label+'计算服务'+message),{retryable,status:502});}
function backendURL(config,path){let target;try{target=new URL(path,config.url.replace(/\/$/,'')+'/')}catch{fail(config.label+'计算服务地址无效。',503)}if(target.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(target.hostname))fail('引擎连接必须使用HTTPS。',503);if(target.username||target.password)fail('计算服务地址不能包含明文凭据。',503);return target;}
function withDeadline(promise,ms){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new DOMException('Timed out','TimeoutError')),ms)})]).finally(()=>clearTimeout(timer));}
async function backendRequest(config,path,payload,timeout,warmOnly=false){
 let response;
 try{
  if(config.stub)response=await withDeadline(config.stub().fetch(new Request('https://engine/'+path,{method:'POST',headers:{'Content-Type':'application/json','x-engine-budget-ms':String(timeout),...(warmOnly?{'x-engine-warm-only':'1'}:{})},body:JSON.stringify({state:payload})})),timeout+500);
  else{const target=backendURL(config,path);response=await fetch(target,{method:'POST',headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json'},body:JSON.stringify({state:payload}),signal:AbortSignal.timeout(timeout),redirect:'manual'});}
 }catch(e){if(e?.status)throw e;throw backendError(config.label,'暂时无法连接或已超时。',true)}
 if(response.status>=300&&response.status<400)throw backendError(config.label,'要求跳转，已停止且未转发凭据。',false);
 if(!response.ok){if(response.status>=400&&response.status<500)throw backendError(config.label,`拒绝请求（HTTP ${response.status}），请检查服务配置；未自动改用另一服务。`,false);throw Object.assign(backendError(config.label,`暂时不可用（HTTP ${response.status}）。`,true),{warming:response.status===503});}
 let result;try{result=await response.json()}catch{throw backendError(config.label,'返回了无效数据。',true)}
 if(!result||typeof result!=='object'||Array.isArray(result))throw backendError(config.label,'返回了无效数据。',true);
 if(path==='move'){if(payload.opponent_level!==undefined&&result.opponent_level!==payload.opponent_level)throw backendError(config.label,'未返回本局匹配的陪练档位。',true);if(result.pass!==true&&(!Number.isInteger(result.x)||!Number.isInteger(result.y)||result.x<0||result.y<0||result.x>=payload.size||result.y>=payload.size))throw backendError(config.label,'未返回有效落点。',true);}
 else if(payload.scoring){
  const valid=result.revision===payload.revision&&result.perspective==='black'&&
   Array.isArray(result.ownership)&&result.ownership.length===2&&result.ownership.every(map=>
    Array.isArray(map)&&map.length===payload.size**2&&map.every(value=>Number.isFinite(value)&&Math.abs(value)<=1));
  if(!valid)throw backendError(config.label,'未返回完整的黑白归属预测。',true);
 }
 else if(path==='review'){if(result.revision!==payload.revision||result.perspective!=='black'||!result.candidate||!result.reference||![result.candidate,result.reference].every(r=>r.rootInfo&&Array.isArray(r.moves)&&Array.isArray(r.ownership)))throw backendError(config.label,'返回的复核版本或格式不正确。',true);}
 else if(!Array.isArray(result.moves)||result.revision!==payload.revision)throw backendError(config.label,'返回的分析版本或格式不正确。',true);
 return result;
}
// Both backends receive the same persisted opponent level. A cold container
// may wake while the second backend responds, then gets one bounded warm retry.
export async function bridge(env,path,state,options={}){
 if(state.match?.local_first===true)fail('本机练习局不能调用云端引擎。',403);
 const {cloudflare,vps}=engineBackends(env);
 if(!cloudflare&&!vps)fail('计算服务尚未连接，仍可练题和双人对弈。',503);
 const scoring=path==='analyze'&&options.scoring;
 const fields=scoring?['size','board','to_play','revision']:['size','board','initial_board','moves','to_play','initial_player','revision'];
 const payload={};for(const name of fields)payload[name]=state[name];
 const matchedMove=path==='move'&&isMatchedGame(state);
 if(matchedMove){
  const level=state.match.ai_pairing.level;
  if(!Number.isInteger(level)||level<1||level>6||typeof state.match.id!=='string'||!state.match.id)fail('本局陪练档位记录不完整，请新开一局。',503);
  payload.opponent_level=level;
  payload.opponent_seed=state.match.id;
 }
 if(path==='review')payload.review=state.review;
 if(scoring)payload.scoring=true;
 const region=matchedMove?null:options.region!==undefined?options.region:(path==='move'&&lessonPlayoutActive(state)?lessonRegion(state):null);if(region)payload.region=region;
 const playing=(path==='move'||path==='review')&&!options.waitWarm,reviewing=path==='review';
 const attempts=[
  cloudflare&&{config:cloudflare,warmOnly:playing,budget:playing?timeoutBudget(env.ENGINE_CONTAINER_TIMEOUT_MS,reviewing||matchedMove?10000:8000,10000):timeoutBudget(env.ENGINE_CONTAINER_TIMEOUT_MS,15000,15000)},
  vps&&{config:vps,warmOnly:false,budget:playing?timeoutBudget(env.ENGINE_FALLBACK_TIMEOUT_MS,matchedMove?12000:reviewing?8000:6000,matchedMove?12000:8000):timeoutBudget(env.ENGINE_FALLBACK_TIMEOUT_MS,15000,15000)},
 ].filter(Boolean);
 let needsWarmRetry=false;
 for(let index=0;index<attempts.length;index++){
  const attempt=attempts[index];
  try{
   const reqPayload=region&&attempt.config.backend==='vps'?frameOutsideRegion(payload,region):payload;
   const result=await backendRequest(attempt.config,path,reqPayload,attempt.budget,attempt.warmOnly);
   if(matchedMove&&result.pass!==true){
    try{play(state.board,result.x,result.y,state.to_play,[key(state.board),...(state.history||[]).map(h=>key(h.board))]);}
    catch{throw backendError(attempt.config.label,'返回的落点不符合当前棋局规则。',true);}
   }
   // An engine that predates the region field may still answer far away; keep the reply local.
   if(region&&!inRegion(region,result))return {...localFallbackMove(state,region),engine_backend:attempt.config.backend,local_fallback:true};
   return {...result,engine_backend:attempt.config.backend};
  }catch(e){
   if(e.retryable!==true)throw e;
   if(matchedMove&&attempt.config.backend==='cloudflare'&&attempt.warmOnly&&e.warming)needsWarmRetry=true;
  }
  if(index===attempts.length-1&&needsWarmRetry){
   needsWarmRetry=false;
   attempts.push({config:cloudflare,warmOnly:false,budget:timeoutBudget(env.ENGINE_CONTAINER_TIMEOUT_MS,15000,15000)});
  }
 }
 const work=reviewing?'复核':path==='move'?'应手':'分析';
 fail(cloudflare&&vps?`两个KataGo通道均未完成${work}，请稍后重试；练题和双人对弈仍可用。`:`${attempts[0].config.label}计算服务暂时未完成${work}，请稍后重试；练题和双人对弈仍可用。`,503);
}

export async function sandboxMove(env,state){
 const {cloudflare,vps}=engineBackends(env),backends=[cloudflare,vps].filter(Boolean);
 if(!backends.length)fail('计算服务尚未连接，仍可手动摆棋。',503);
 const region=lessonRegion(state,SANDBOX_MARGIN),payload=sandboxEnginePosition(state);
 if(region)payload.region=region;
 const framed=frameOutsideRegion(payload,region),deadline=Date.now()+45000;
 for(const config of backends){
  const backendDeadline=Math.min(deadline,Date.now()+(config.backend==='cloudflare'?25000:20000));
  const request=async(path,position,limit)=>{
   const remaining=backendDeadline-Date.now();
   if(remaining<500)throw backendError(config.label,'摆棋计算已超时。',true);
   return backendRequest(config,path,position,Math.min(limit,remaining));
  };
  try{
   const proposal=await request('move',payload,15000);
   if(proposal.opponent_level!==undefined||proposal.local_fallback===true)throw backendError(config.label,'返回了非摆棋搜索结果。',true);
   const analysis=await request('analyze',framed,8000);
   if(analysis.engine!=='KataGo'||analysis.opponent_level!==undefined||!Number.isSafeInteger(analysis.rootInfo?.visits)||analysis.rootInfo.visits<24)throw backendError(config.label,'未完成摆棋候选搜索。',true);
   const search={profile:'sandbox-advanced',candidate_visits:analysis.rootInfo.visits,comparison_moves:[],comparison_visits:[],local_ownership:[]};
   const reply=move=>({...move,pass:move.pass===true,engine:'KataGo',engine_backend:config.backend,local_fallback:false,search});
   const preferred=analysis.moves.find(move=>move?.order===0);
   const localProposal=sandboxCandidates(state,region,proposal,{moves:[]}).length>0;
   if(!localProposal&&typeof preferred?.move==='string'&&preferred.move.toLowerCase()==='pass'){search.candidates=['pass'];return reply({pass:true})}
   const candidates=sandboxCandidates(state,region,proposal,analysis);
   if(!candidates.length)throw backendError(config.label,'未找到合法局部候选点。',true);
   search.candidates=candidates.map(point=>coord(point.x,point.y,state.size));
   if(candidates.length===1)return reply(candidates[0]);
   let best=null;
   for(let index=0;index<candidates.length;index+=2){
    const pair=candidates.slice(index,index+2),single=pair.length===1;
    if(single)pair.unshift(best.move);
    const result=await request('review',{...framed,review:{candidate:pair[0],reference:pair[1]}},12000);
    let comparison;try{comparison=sandboxComparison(state,pair,result)}catch{throw backendError(config.label,'未完成可靠的摆棋局部比较。',true)}
    search.comparison_moves.push(pair.map(point=>coord(point.x,point.y,state.size)));
    search.comparison_visits.push(comparison.visits);search.local_ownership.push(comparison.ownership);
    if(!best||single||comparison.quality>best.quality+0.02)best=comparison;
   }
   return reply(best.move);
  }catch(error){
   if(error.retryable!==true)throw error;
  }
 }
 fail('KataGo 尚未完成加强局部计算，请稍后重试；当前摆棋已保留，可以继续手动摆棋。',503);
}

function persistState(s){const saved=clone(s);saved.feedback=[];delete saved.revision;return sizeCheck(saved);}
function matchStatements(env,ctx,s,token){if(s.mode!=='free'||!s.match)return [];const source=s.demo_active?s._demo_backup:s;const match=source.match;return [env.DB.prepare(`INSERT INTO matches(household_id,id,mode,size,black_profile_id,white_profile_id,black_json,white_json,move_number,ended,result_json,state_json,version,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${guard()} ON CONFLICT(household_id,id) DO UPDATE SET move_number=excluded.move_number,ended=excluded.ended,result_json=excluded.result_json,state_json=excluded.state_json,version=excluded.version,updated_at=excluded.updated_at`).bind(ctx.hh,match.id,match.mode,source.size,match.black.profile_id||null,match.white.profile_id||null,JSON.stringify(match.black),JSON.stringify(match.white),source.move_number,source.ended?1:0,match.result?JSON.stringify(match.result):null,persistState(source),ctx.revision+1,now(),ctx.hh,token)];}
async function resultChanges(env,ctx,state){if(unratedMatch(state)||!state.match?.result||ctx.state.match?.id===state.match.id&&ctx.state.match?.result)return [];const match=state.match,result=match.result,profiles=[match.black,match.white].filter(p=>p.profile_id);const changes=profiles.map(p=>{const side=match.black.profile_id===p.profile_id?'black':'white';return {id:p.profile_id,wins:result.winner===side?1:0,losses:result.winner!=='draw'&&result.winner!==side?1:0,draws:result.winner==='draw'?1:0}});
 if(match.mode==='two_player'){for(const c of changes)c.previous=await env.DB.prepare('SELECT rating,games FROM ratings WHERE household_id=? AND profile_id=? AND size=?').bind(ctx.hh,c.id,state.size).first()||{rating:1000,games:0};for(const c of changes){const other=changes.find(x=>x.id!==c.id),expected=1/(1+10**((other.previous.rating-c.previous.rating)/400));c.rating=c.previous.rating+24*((c.wins?1:c.draws?0.5:0)-expected);c.games=c.previous.games+1;}}
 return changes;
}
// Explanations contain answers, so one is read only for the lesson being answered or explained.
async function lessonExplanation(env,hh,s){
 const id=s.mode==='lesson'&&s.lesson?.id;
 if(!id||id==='custom')return null;
 const insight=builtinLessons.some(l=>l.id===id)?lessonInsight(s.lesson):null;
 if(id.startsWith('foundation-')&&s.lesson.source?.title==='基础闯关'){
  const basic=foundationExplanation(s.lesson);
  return basic&&insight?{...basic,demos:insight.demos}:basic;
 }
 if(insight)return insight;
 let saved=null;
 try{
  const row=await env.DB.prepare('SELECT explanation_json FROM lesson_explanations WHERE household_id=? AND lesson_id=? AND version=?')
   .bind(hh,id,EXPLAIN_VERSION).first();
  saved=parse(row?.explanation_json);
  return saved?repairLessonExplanation(s.lesson,saved):null;
 }catch{return saved;}
}
async function actionRoute(env,request,a,ctx){if(a.type==='switch_profile'){if(!ctx.profiles.some(p=>p.id===a.profile_id))fail('找不到这位学习者。');return json(await publicContext(env,await load(env,request,a.profile_id)),200,{'Set-Cookie':profileCookie(a.profile_id)});}
 if(a.type==='add_profile'){const name=String(a.name||'').trim();if(!name||name.length>30||ctx.profiles.length>=20||ctx.profiles.some(p=>p.name===name))fail('称呼需要1至30字且不能重复，最多20人。');const id='learner-'+crypto.randomUUID().slice(0,12);const ok=await commit(env,ctx,token=>[env.DB.prepare(`INSERT INTO profiles(household_id,id,name,state_json) SELECT ?,?,?,? WHERE ${guard()}`).bind(ctx.hh,id,name,JSON.stringify(lessonState(builtinLessons.find(l=>l.id==='escape-1-1')||builtinLessons[0])),ctx.hh,token)]);if(!ok)return conflict(env,request);return json(await publicContext(env,await load(env,request,id)),200,{'Set-Cookie':profileCookie(id)});}
 if(a.type==='count_score'&&ctx.state.mode==='free'&&ctx.state.match&&!ctx.state.match.local_first&&!ctx.state.match.result&&!ctx.state.demo_active&&
    (!ctx.state.match.score_proposal||a.retry===true)&&ctx.state.board.some(row=>row.some(Boolean))){
  // The engine supplies evidence only. A failed analysis still permits manual review.
  try{ctx.ownership=(await bridge(env,'analyze',ctx.state,{scoring:true})).ownership;}
  catch{ctx.ownership=null;}
 }
 if(a.type==='ai_move'){
  if(Object.hasOwn(a,'local_move')){
   if(env.ACCOUNT?.privateLibrary!==true)fail('此账号未开通本机正式对弈服务。',403);
   try{ctx.aiMove=localMatchMove(ctx.state,a,ctx.profileId);}catch(error){fail(error.message);}
   ctx.aiBackend='device';
  }else{
   if(!computerTurn(ctx.state))fail('当前没有轮到电脑。');
   ctx.aiMove=lessonTacticalReply(ctx.state)||await bridge(env,'move',ctx.state);ctx.aiBackend=ctx.aiMove.engine_backend;
  }
 }
 if(a.type==='resume_match'){const row=await env.DB.prepare('SELECT state_json FROM matches WHERE household_id=? AND id=? AND (black_profile_id=? OR white_profile_id=?)').bind(ctx.hh,a.match_id,ctx.profileId,ctx.profileId).first();ctx.resumeState=parse(row?.state_json);}
 if(['lesson','retry','next_lesson','practice_mode'].includes(a.type)){
  let id;try{id=navigationLessonId(ctx.state,a,ctx)}catch(error){fail(error.message)}
  const selected=id?await fullLesson(env,ctx.hh,ctx.catalog,id):null;ctx.lessonById=requested=>requested===id?selected:null;
 }
 // Only return the answer to this explicit request. Before grading, record help
 // through the normal hint transaction before releasing any moves.
 let guide;
 if(a.type==='hint'&&a.guide===true){
  if(ctx.state.mode!=='lesson'||!ctx.state.lesson||ctx.state.demo_active)fail('请先回到练习题。');
  const notes=await lessonExplanation(env,ctx.hh,ctx.state);
  guide=teacherReplay(ctx.state,notes);
  if(!guide?.steps?.length||guide.source==='history')fail('这道题暂时没有可演示的参考答案。');
  if(ctx.state.lesson_attempted||ctx.state.assisted)return json({...await publicContext(env,ctx),guide});
 }
 if(['play','submit_answer','submit_selection','solution'].includes(a.type))ctx.explanation=await lessonExplanation(env,ctx.hh,ctx.state);
 let changed;try{changed=a.type==='review_move'?{state:clone(ctx.state),helped:[...ctx.helped],runs:clone(ctx.runs),event:null,note:null}:applyAction(ctx.state,a,ctx)}catch(e){fail(e.message)}let state=changed.state,aiError=null;if(a.type==='ai_move'&&ctx.aiBackend)state.engine_backend=ctx.aiBackend;
 if(a.type==='new'&&state.match?.mode==='human_ai'){
  const completed=await completedMatchStates(env,ctx);
  const pairing=aiPairing(aiRatings(completed,ctx.profileId)[state.size]);
  state.match.ai_pairing=pairing;
  if(a.local_first===true&&env.ACCOUNT?.privateLibrary===true){
   state.match.local_first=true;
   state.match.rated=false;
   state.match.unrated_reason=localPracticeReason;
  }
  const side=state.match.human_color===1?'white':'black';
  state.match[side].name=pairing.label;
 }
 if(a.type==='review_move'||(a.type==='play'&&state.lesson_progress?.status==='unlisted')){
  let before;try{before=reviewPosition(state);before.revision=ctx.revision;}catch(e){fail(e.message)}
  let review=ruleReview(state,a.type==='review_move'?before:null)||authorReview(state,builtinLessons.find(l=>l.id===state.lesson.id));
  if(!review&&a.type==='review_move'){try{review=engineReview(before,await bridge(env,'review',before));}catch{review=unavailableReview(before);}}
  const punished=a.type==='play'&&!review?wrongTry(state.lesson,state.moves):null;
  if(punished)review=insightReview(before,punished);
  if(!review)review=deferredReview(before);
  setReview(state,review);state.assisted=true;if(!changed.helped.includes(state.lesson.id))changed.helped.push(state.lesson.id);
  if(['rules','author'].includes(review.source))changed.event={lesson_id:state.lesson.id,title:state.lesson.title,skill:state.lesson.skill,difficulty:state.lesson.difficulty,correct:review.source==='rules',assisted:true,move:clone(state.moves.at(-1)),summary:review.summary,created_at:now(),profile_id:ctx.profileId};
 }
 // The reply is already on file: no engine, quota or device support needed.
 const known=a.type==='play'&&state.assessment?.review?.source==='insight'&&computerTurn(state)?state.assessment.review.pv[0]:null;
 if(known){
  const reply=applyAction(state,{type:'ai_move'},{...ctx,aiMove:{x:known.x,y:known.y,reply_reason:'known_refutation'},helped:changed.helped,runs:changed.runs});
  changed={...reply,event:changed.event,note:changed.note};state=changed.state;
 }
 if(a.type==='play'&&a.reply===true&&state.lesson_progress?.status!=='solved'&&!state.match?.local_first&&computerTurn(state)&&(isMatchedGame(state)||engineConfiguration(env,state).available)){
  try{const aiMove=lessonTacticalReply(state)||await bridge(env,'move',state),reply=applyAction(normalizeStatePlayout(clone(state)),{type:'ai_move'},{...ctx,aiMove,helped:changed.helped,runs:changed.runs});changed={...reply,event:changed.event,note:changed.note};state=changed.state;if(aiMove.engine_backend)state.engine_backend=aiMove.engine_backend;}
  catch(e){aiError='落子已保存。'+(e?.status&&e.message?e.message:'计算服务暂时未完成应手，请稍后重试。');}
 }
 let event=changed.event;if(event){const count=await env.DB.prepare('SELECT COUNT(*) AS count FROM attempts WHERE household_id=? AND profile_id=? AND lesson_id=?').bind(ctx.hh,ctx.profileId,event.lesson_id).first();event.attempt_no=count.count+1;}
 const finishing=['resign','confirm_result','confirm_score'].includes(a.type);
 const ratings=finishing?await resultChanges(env,ctx,state):[];
 if(finishing&&isMatchedGame(state)&&!unratedMatch(state)){
  if(!ctx.state.match?.result)state.match.ai_scoring_version=2;
  const current=aiRatings(await completedMatchStates(env,ctx),ctx.profileId)[state.size];
  const receipt=aiSettlement(state,ctx.profileId,current);
  if(receipt)state.match.ai_settlement=receipt;
 }
 const stateText=persistState(state);
 const ok=await commit(env,ctx,token=>{const queries=[env.DB.prepare(`UPDATE profiles SET state_json=?,helped_json=?,runs_json=? WHERE household_id=? AND id=? AND ${guard()}`).bind(stateText,JSON.stringify(changed.helped),JSON.stringify(changed.runs),ctx.hh,ctx.profileId,ctx.hh,token),...matchStatements(env,ctx,state,token)];
 for(const id of changed.helped)if(!ctx.helped.includes(id))queries.push(env.DB.prepare(`INSERT OR IGNORE INTO helped_lessons(household_id,profile_id,lesson_id) SELECT ?,?,? WHERE ${guard()}`).bind(ctx.hh,ctx.profileId,id,ctx.hh,token));
 if(event){const value=JSON.stringify(event),assisted=`CASE WHEN EXISTS(SELECT 1 FROM helped_lessons WHERE household_id=? AND profile_id=? AND lesson_id=?) THEN 1 ELSE ? END`;
 queries.push(env.DB.prepare(`INSERT INTO attempts(household_id,profile_id,lesson_id,correct,assisted,attempt_no,record_json,created_at) SELECT ?,?,?,?,${assisted},?,json_set(?,'$.assisted',json(CASE WHEN ${assisted}=1 THEN 'true' ELSE 'false' END)),? WHERE ${guard()}`).bind(ctx.hh,ctx.profileId,event.lesson_id,event.correct?1:0,ctx.hh,ctx.profileId,event.lesson_id,event.assisted?1:0,event.attempt_no,value,ctx.hh,ctx.profileId,event.lesson_id,event.assisted?1:0,event.created_at,ctx.hh,token));
 queries.push(env.DB.prepare(`INSERT OR IGNORE INTO evidence(household_id,profile_id,lesson_id,record_json,created_at) SELECT household_id,profile_id,lesson_id,record_json,created_at FROM attempts WHERE household_id=? AND profile_id=? AND lesson_id=? AND attempt_no=? AND ${guard()}`).bind(ctx.hh,ctx.profileId,event.lesson_id,event.attempt_no,ctx.hh,token));}
 if(changed.note)queries.push(env.DB.prepare(`INSERT INTO notes(household_id,profile_id,record_json,created_at) SELECT ?,?,?,? WHERE ${guard()}`).bind(ctx.hh,ctx.profileId,JSON.stringify(changed.note),changed.note.created_at,ctx.hh,token));
 for(const r of ratings){queries.push(env.DB.prepare(`INSERT INTO match_stats(household_id,profile_id,size,mode,played,wins,losses,draws) SELECT ?,?,?,?,1,?,?,? WHERE ${guard()} ON CONFLICT(household_id,profile_id,size,mode) DO UPDATE SET played=played+1,wins=wins+excluded.wins,losses=losses+excluded.losses,draws=draws+excluded.draws`).bind(ctx.hh,r.id,state.size,state.match.mode,r.wins,r.losses,r.draws,ctx.hh,token));if(r.rating!==undefined)queries.push(env.DB.prepare(`INSERT INTO ratings(household_id,profile_id,size,rating,games) SELECT ?,?,?,?,? WHERE ${guard()} ON CONFLICT(household_id,profile_id,size) DO UPDATE SET rating=excluded.rating,games=excluded.games`).bind(ctx.hh,r.id,state.size,r.rating,r.games,ctx.hh,token));}return queries;});
 if(!ok)return conflict(env,request);
 const current=await load(env,request);
 if(guide&&(current.revision!==ctx.revision+1||current.profileId!==ctx.profileId))return conflict(env,request);
 return json({...await publicContext(env,current,ctx),guide,...(aiError?{ai_error:aiError}:{})});
}
async function llmSettings(env){const row=await env.DB.prepare('SELECT * FROM llm_settings WHERE household_id=?').bind(household(env)).first();const settings=parse(row?.settings_json,{base_url:'',model:'',enabled:false});return {...settings,encrypted_key:row?.encrypted_key||null,has_api_key:!!row?.encrypted_key};}
function safeSettings(s){return {base_url:s.base_url||'',model:s.model||'',enabled:!!s.enabled,has_api_key:!!s.encrypted_key};}
function modelUrl(value){let url;try{url=new URL(value)}catch{fail('请填写有效的模型服务地址。')}if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.hostname==='localhost'||/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)||url.hostname.includes(':'))fail('模型服务需使用公开HTTPS地址，不能携带凭据。');url.pathname=url.pathname.replace(/\/$/,'')||'/v1';return url.toString().replace(/\/$/,'');}
// MiniMax M3.1 always thinks, defaults to its deepest effort and counts thinking toward the token cap,
// so it gets low effort and room to think; other MiniMax models put thinking inside <think> unless split.
function modelRequest(settings,messages,maxTokens){const minimax=/^MiniMax-/i.test(settings.model);return {model:settings.model,messages,temperature:.3,...(minimax?{reasoning_split:true,max_completion_tokens:maxTokens+2048,...(/^MiniMax-M3\.1/i.test(settings.model)?{reasoning_effort:'low'}:{})}:{max_tokens:maxTokens})};}
async function callModel(env,settings,messages,maxTokens=500){if(!settings.base_url||!settings.model||!settings.encrypted_key)fail('请先保存模型地址、模型名与密钥。',503);let key;try{key=await decrypt(settings.encrypted_key,env.SESSION_SECRET)}catch{fail('保存的模型密钥无法解密，请重新填写。',503)}let response;try{response=await fetch(modelUrl(settings.base_url)+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(modelRequest(settings,messages,maxTokens)),redirect:'manual',signal:AbortSignal.timeout(60000)});}catch{fail('模型连接暂时不可用，本地规则反馈仍可使用。',503)}if(!response.ok)fail('模型服务未完成讲解，请检查配置或稍后重试。',503);const payload=await response.json(),content=payload.choices?.[0]?.message?.content?.replace?.(/<think>[\s\S]*?<\/think>/g,'').trim();if(typeof content!=='string'||!content)fail('模型未返回有效讲解。',503);return content.slice(0,8000);}
async function llmRoute(env,request,path,a,ctx){let settings=await llmSettings(env);
 if(path.endsWith('/settings')){let base=settings.base_url;if(a.base_url!==undefined)base=a.base_url?modelUrl(String(a.base_url)):'';const model=a.model!==undefined?String(a.model).trim():settings.model;if(model.length>256)fail('模型名称过长。');let encrypted=settings.encrypted_key;if(base!==settings.base_url||a.clear_api_key)encrypted=null;if(a.api_key){if(typeof a.api_key!=='string'||a.api_key.length>4096)fail('密钥格式无效。');encrypted=await encrypt(a.api_key,env.SESSION_SECRET);}const updated={base_url:base,model,enabled:a.enabled!==undefined?!!a.enabled:settings.enabled};if(updated.enabled&&(!base||!model||!encrypted))fail('启用讲解前请填写地址、模型名与密钥。');const ok=await commit(env,ctx,token=>[env.DB.prepare(`INSERT INTO llm_settings(household_id,settings_json,encrypted_key) SELECT ?,?,? WHERE ${guard()} ON CONFLICT(household_id) DO UPDATE SET settings_json=excluded.settings_json,encrypted_key=excluded.encrypted_key`).bind(ctx.hh,JSON.stringify(updated),encrypted,ctx.hh,token)]);if(!ok)return conflict(env,request);return json(safeSettings({...updated,encrypted_key:encrypted}));}
 if(path.endsWith('/test')){await callModel(env,settings,[{role:'user',content:'请只回复：连接成功。'}],20);return json({ok:true,message:'连接成功，未发送棋盘。'});}
 if(!settings.enabled)fail('尚未启用语言模型，请继续使用本地反馈。',503);const question=a.question||'';if(typeof question!=='string'||question.length>2000)fail('问题最多2000字。');
 if(ctx.state.mode==='lesson'&&!ctx.state.lesson_attempted&&ctx.state.lesson?.id){await env.DB.prepare('INSERT OR IGNORE INTO helped_lessons(household_id,profile_id,lesson_id) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM households WHERE id=? AND revision=?)').bind(ctx.hh,ctx.profileId,ctx.state.lesson.id,ctx.hh,ctx.revision).run();}
 const lesson=ctx.state.mode==='lesson'&&ctx.state.lesson?{title:ctx.state.lesson.title,prompt:ctx.state.lesson.prompt,concept:ctx.state.lesson.concept}:undefined,savedExplanation=lesson?await lessonExplanation(env,ctx.hh,ctx.state):null,ex=ctx.state.lesson_attempted?savedExplanation:null;
 const replay=teacherReplay(ctx.state,savedExplanation);
 const key=await contextKey(ctx.state);const payload={lesson,teaching_replay:teacherEvidence(replay),checked_explanation:ex?{why:ex.why,steps:ex.steps.map(f=>f.text)}:undefined,size:ctx.state.size,board:ctx.state.board,to_play:ctx.state.to_play,recent_moves:ctx.state.moves.slice(-8),rule_facts:ctx.state.assessment,last_human_assessment:ctx.state.last_human_assessment,learning:{skills:ctx.learning.skills,independent_attempts:ctx.learning.independent_attempts},question};
 const content=await callModel(env,settings,[{role:'system',content:TEACHER_REPLAY_PROMPT}, {role:'user',content:JSON.stringify(payload)}],replay?3500:600);
 const answer=teacherResponse(content,replay,question);
 const record={...answer,source:'llm',model:settings.model,revision:ctx.revision,profile_id:ctx.profileId,context_key:key,question,created_at:now()};await env.DB.prepare('INSERT INTO llm_explanations(household_id,profile_id,context_key,record_json,created_at) VALUES(?,?,?,?,?)').bind(ctx.hh,ctx.profileId,key,JSON.stringify(record),record.created_at).run();const fresh=await load(env,request);return json({...record,stale:fresh.profileId!==ctx.profileId||fresh.revision!==ctx.revision||await contextKey(fresh.state)!==key});
}
async function importRoute(env,request,a,ctx){
 const batch=Object.hasOwn(a,'lessons');
 if(batch&&(Object.hasOwn(a,'lesson')||!Array.isArray(a.lessons)||a.lessons.length<1||a.lessons.length>64))fail('每批需为1至64道题，不能同时提交单题。');
 let incoming;try{incoming=(batch?a.lessons:[a.lesson]).map(value=>validateLesson(value))}catch(e){fail(e.message)}
 const ids=new Set(ctx.catalog.map(l=>l.id));
 for(const lesson of incoming){if(ids.has(lesson.id))fail('题目编号已存在或批内重复，不能覆盖已有题目。');ids.add(lesson.id);}
 if(ctx.catalog.length-builtinLessons.length+incoming.length>2048)fail('家庭自定义题库已达2048题上限。');
 const records=incoming.map(lesson=>({id:lesson.id,text:sizeCheck(lesson,262144)}));
 const ok=await commit(env,ctx,token=>records.map(lesson=>env.DB.prepare(`INSERT INTO lessons(household_id,id,lesson_json) SELECT ?,?,? WHERE ${guard()}`).bind(ctx.hh,lesson.id,lesson.text,ctx.hh,token)));
 if(!ok)return conflict(env,request);
 return json(batch?{imported:incoming.length,lessons:incoming.map(lessonListItem)}:{lesson:lessonListItem(incoming[0])});
}
async function login(env,request,a){if(!env.FAMILY_PASSWORD_HASH||!env.SESSION_SECRET)fail('家庭登录尚未配置。',503);const ip=request.headers.get('CF-Connecting-IP')||'local',client=await digest(ip+':'+household(env)),stamp=Math.floor(Date.now()/1000),window=Math.floor(stamp/900)*900;const throttle=await env.DB.prepare('INSERT INTO login_attempts(household_id,client_hash,window_start,attempts) VALUES(?,?,?,1) ON CONFLICT(household_id,client_hash) DO UPDATE SET attempts=CASE WHEN window_start=excluded.window_start THEN attempts+1 ELSE 1 END,window_start=excluded.window_start RETURNING attempts,window_start').bind(household(env),client,window).first();if(throttle.attempts>12)fail('登录尝试过多，请15分钟后重试。',429);if(typeof a.password!=='string'||a.password.length>1024||!equal(await digest(a.password),env.FAMILY_PASSWORD_HASH.toLowerCase()))fail('家庭密码不正确。',401);const token=await makeSession(env);return json({authenticated:true,cloud:true},200,{'Set-Cookie':sessionCookie(token)});}
async function historyRoute(env,ctx,url){const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);if(!Number.isSafeInteger(before)||before<1)fail('历史游标无效。');const history=await rows(env.DB.prepare('SELECT id,record_json FROM attempts WHERE household_id=? AND profile_id=? AND id<? ORDER BY id DESC LIMIT 50').bind(ctx.hh,ctx.profileId,before));const notes=await rows(env.DB.prepare('SELECT record_json FROM notes WHERE household_id=? AND profile_id=? ORDER BY id DESC LIMIT 50').bind(ctx.hh,ctx.profileId));const explanations=await rows(env.DB.prepare('SELECT record_json FROM llm_explanations WHERE household_id=? AND profile_id=? ORDER BY id DESC LIMIT 50').bind(ctx.hh,ctx.profileId));return json({profile:ctx.profile,attempts:history.map(a=>parse(a.record_json)),notes:notes.map(a=>parse(a.record_json)),llm_explanations:explanations.map(a=>parse(a.record_json)),next_before:history.length===50?history.at(-1).id:null});}
export default {async fetch(request,env){const url=new URL(request.url),path=url.pathname;try{
 if(!path.startsWith('/api/'))return await env.ASSETS.fetch(request);
 if(!originAllowed(request))return error('只允许本站请求。',403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 if(path==='/api/health'&&request.method==='GET')return json({ok:true,cloud:true});
 if(path==='/api/session'&&request.method==='GET')return json({authenticated:await authenticated(request,env),cloud:true});
 if(path==='/api/login'&&request.method==='POST')return await login(env,request,await body(request));
 if(!env.ACCOUNT&&!await authenticated(request,env))return error('请先登录。',401);
 if(path.startsWith('/api/videos/'))return await videoResponse(request,env);
 if(path==='/api/logout'&&request.method==='POST')return json({authenticated:false,cloud:true},200,{'Set-Cookie':'go_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});
 if(request.method==='GET'&&path==='/api/sync')return json(await syncSnapshot(env,household(env),env.ACCOUNT?.id||cookies(request).go_profile));
 if(request.method==='GET'&&path==='/api/llm/settings'&&env.ACCOUNT){
  const settings=env.ACCOUNT.privateLibrary?await llmSettings(env):{};
  return json({enabled:!!settings.enabled,has_api_key:!!settings.encrypted_key});
 }
 if(request.method==='GET'&&path==='/api/llm/settings')return json(safeSettings(await llmSettings(env)));
 if(request.method==='GET'&&path==='/api/lessons')return await catalogResponse(env,household(env));
 if(request.method==='POST'&&path==='/api/sandbox-move'){
  const sandboxState=validateSandboxPosition(await body(request));
  return json(await sandboxMove(env,sandboxState));
 }
 let manualBody=null;if(path==='/api/llm/explain'&&request.method==='POST'){manualBody=await body(request);if(manualBody.trigger!=='manual')return json({error:'请刷新页面后手动请求讲解。',code:'manual_required'},400);}
 const ctx=await load(env,request);
 if(request.method==='GET'){
  if(path==='/api/state')return json(await publicContext(env,ctx));
  if(path==='/api/match-patterns'){
   const id=url.searchParams.get('match_id')||ctx.state.match_id;
   const row=id?await env.DB.prepare('SELECT state_json FROM matches WHERE household_id=? AND id=? AND (black_profile_id=? OR white_profile_id=?)').bind(ctx.hh,id,ctx.profileId,ctx.profileId).first():null;
   if(!row)fail('找不到这位学习者参与的对局。',404);
   const saved=parse(row.state_json),state={};
   for(const name of ['size','mode','match','match_id','initial_board','initial_player','moves'])state[name]=saved[name];
   return json({state,profile_id:ctx.profileId});
  }
  if(path==='/api/profiles')return json(env.ACCOUNT?[ctx.profile]:ctx.profiles);
  if(path==='/api/history')return await historyRoute(env,ctx,url);
  if(path==='/api/sgf'){let state=ctx.state;const id=url.searchParams.get('match_id');if(id){const row=await env.DB.prepare('SELECT state_json FROM matches WHERE household_id=? AND id=? AND (black_profile_id=? OR white_profile_id=?)').bind(ctx.hh,id,ctx.profileId,ctx.profileId).first();if(!row)fail('找不到这位学习者参与的对局。',404);state=parse(row.state_json);}return new Response(sgf(state),{headers:{'Content-Type':'application/x-go-sgf; charset=utf-8','Content-Disposition':'attachment; filename="practice.sgf"','Cache-Control':'no-store'}});}
  return error('接口不存在。',404);
 }
 if(request.method!=='POST')return error('请求方法不支持。',405);
 const a=manualBody||await body(request,path==='/api/migrate'?5*1024*1024:path==='/api/lessons/import'?262144:32768);
 if(env.ACCOUNT&&path==='/api/action'){
  if(['add_profile','switch_profile'].includes(a.type))return error('请退出后登录其他账号。',403);
  if(!env.ACCOUNT.privateLibrary&&['new','ai_move','review_move','lesson_playout'].includes(a.type))return error('此账号未开通对弈服务。',403);
  if(a.expected_profile_id!==ctx.profileId)return error('账号已变更，请刷新。',403);
 }
 if(path==='/api/llm/test')return await llmRoute(env,request,path,a,ctx);
 if(!Number.isInteger(a.revision)||a.revision!==ctx.revision)return conflict(env,request);
 if(path!=='/api/llm/settings'&&a.expected_profile_id!==ctx.profileId)return conflict(env,request);
 if(path==='/api/action')return await actionRoute(env,request,a,ctx);
 if(path==='/api/analyze'&&a.scoring===true){
  if(ctx.state.mode!=='free'||!ctx.state.match||ctx.state.demo_active)fail('请在实战棋盘上数子。');
  const analysis=await bridge(env,'analyze',ctx.state,{scoring:true});
  return json({revision:ctx.revision,engine_backend:analysis.engine_backend,score:scorePosition(ctx.state.board,analysis.ownership)});
 }
 if(path==='/api/analyze')return json(await bridge(env,'analyze',ctx.state));
 if(path==='/api/lessons/import')return await importRoute(env,request,a,ctx);
 if(path==='/api/llm/explain'||path==='/api/llm/settings')return await llmRoute(env,request,path,a,ctx);
 if(path==='/api/migrate')return await migrateRoute(env,request,a,ctx);
 return error('接口不存在。',404);
 }catch(e){return error(e.status?e.message:'请求未完成，请检查输入或稍后重试。',e.status||400);}
}};
function validateBoard(board,size){if(!Array.isArray(board)||board.length!==size||board.some(row=>!Array.isArray(row)||row.length!==size||row.some(c=>![0,1,2].includes(c))))fail('迁移棋盘尺寸或棋子格式无效。');return clone(board);}
function migratedScore(board,score) {
 if(!verifyScore(board,score))fail('迁移数子结果与棋盘不一致。');
 return score.dead ? scoreWithDead(board,score.dead,score) : countArea(board);
}
function validateMigratedArea(state,result) {
 const match=state.match;
 const humanIds=['black','white'].filter(side=>match[side].type==='human').map(side=>match[side].profile_id);
 const confirmed=match.result.confirmed_by;
 if(match.mode==='two_player') {
  if(humanIds.length!==2||new Set(humanIds).size!==2||confirmed.length!==2)fail('迁移数子结果缺少两位参与者确认。');
 } else {
  const humanSide=match.human_color===1?'black':'white';
  if(humanIds.length!==1||match[humanSide].type!=='human'||match[humanSide==='black'?'white':'black'].type!=='ai'||confirmed.length!==1||confirmed[0]!==match[humanSide].profile_id)fail('迁移人机数子结果缺少本人确认。');
 }
 const requested=scoringRequested(state);
 if(state.mode!=='free'||!state.ended||(!requested&&state.passes<2)||state.initial_player!==1||state.initial_board.some(row=>row.some(Boolean))||!Number.isFinite(Date.parse(result.confirmed_at)))fail('迁移数子记录缺少完整自由对局证据。');
 let board=clone(state.initial_board),toPlay=1,passes=0;
 const seen=[key(board)];
 for(const move of state.moves) {
  // A saved game can contain an earlier two-pass review followed by a resume.
  if(passes>=2)passes=0;
  if(move.color!==toPlay)fail('迁移数子棋谱执棋顺序不一致。');
  if(move.pass)passes++;
  else {
   board=play(board,move.x,move.y,toPlay,seen).board;
   seen.push(key(board));passes=0;
  }
  toPlay=3-toPlay;
 }
 const validEnd=requested
  ?state.moves.length>0&&state.to_play===toPlay&&(state.passes===passes||passes===2&&state.passes===0)
  :passes>=2;
 if(!validEnd||JSON.stringify(board)!==JSON.stringify(state.board))fail('迁移数子棋盘与最终棋谱不一致。');
 if(result.score?.winner!==result.winner)fail('迁移数子结果与棋盘不一致。');
 return migratedScore(board,result.score);
}
function migrationState(raw,catalog,profileIds){if(!raw||typeof raw!=='object')fail('迁移棋局格式无效。');if(raw.demo_active&&raw._demo_backup)raw=raw._demo_backup;const size=raw.size||9;if(![9,19].includes(size))fail('迁移仅支持9路与19路棋盘。');const s={};for(const k of ['size','to_play','initial_player','move_number','captures','last_move','mode','marks','message','ended','passes','lesson_attempted','lesson_playout','assisted','assessment','lesson_result','last_human_assessment','lesson_progress','_branch_seed'])if(raw[k]!==undefined)s[k]=clone(raw[k]);s.size=size;s.board=validateBoard(raw.board,size);s.initial_board=validateBoard(raw.initial_board||raw.board,size);s.to_play=raw.to_play||1;s.initial_player=raw.initial_player||1;if(![1,2].includes(s.to_play)||![1,2].includes(s.initial_player))fail('迁移执棋方无效。');if(!Array.isArray(raw.moves)||raw.moves.length>1000)fail('迁移落子记录无效或超过1000手。');s.moves=raw.moves.map(m=>{if(![1,2].includes(m.color))fail('迁移落子颜色无效。');if(m.pass)return {color:m.color,pass:true};if(!Number.isInteger(m.x)||!Number.isInteger(m.y)||m.x<0||m.y<0||m.x>=size||m.y>=size)fail('迁移落点越界。');return {color:m.color,x:m.x,y:m.y,pass:false}});s.move_number=s.moves.length;s.captures||={black:0,white:0};s.marks||=[];s.passes||=0;s.message=String(s.message||'').slice(0,8000);s.ended=!!s.ended;s.assisted=!!s.assisted;s.lesson_attempted=!!s.lesson_attempted;if(s.lesson_playout!==undefined)s.lesson_playout=!!s.lesson_playout;s.feedback=[];s.demo_active=false;s.demo_step=0;s.demo_total=0;s.assessment||=null;s.lesson_result||=null;s.last_human_assessment||=null;
 s.history=(raw.history||[]).slice(-1000).map(h=>{const snap={};for(const k of ['to_play','move_number','captures','last_move','passes','ended','marks','message','lesson_attempted','lesson_playout','lesson_progress','assisted','assessment','lesson_result','last_human_assessment'])if(h[k]!==undefined)snap[k]=clone(h[k]);snap.lesson_playout=!!snap.lesson_playout;snap.board=validateBoard(h.board,size);return snap;});
 s.lesson=null;if(raw.lesson){const canonical=catalog.find(l=>l.id===raw.lesson.id);if(canonical)s.lesson=clone(canonical);else if(raw.lesson.id==='custom')s.lesson={id:'custom',size,title:String(raw.lesson.title||'老师的练习题').slice(0,200),prompt:String(raw.lesson.prompt||'请观察局面。').slice(0,2000),hint:'先数整块棋的气。',stones:s.initial_board.flatMap((row,y)=>row.flatMap((color,x)=>color?[{x,y,color}]:[]))};else fail('迁移棋局引用未导入的题目：'+String(raw.lesson.id).slice(0,80));}normalizeStatePlayout(s);
 if(raw.match){const m=raw.match;if(!['human_ai','two_player'].includes(m.mode)||typeof m.id!=='string'||m.id.length>100)fail('迁移对局格式无效。');s.match={id:m.id,mode:m.mode};for(const side of ['black','white']){const p=m[side];if(p?.type==='ai')s.match[side]={type:'ai',name:'KataGo'};else{if(!profileIds.has(p?.profile_id))fail('迁移对局引用未知学习者。');s.match[side]={type:'human',profile_id:p.profile_id,name:String(p.name||p.profile_id).slice(0,30)};}}
 if(m.mode==='human_ai'){s.match.human_color=m.human_color;if(![1,2].includes(m.human_color))fail('迁移人机颜色无效。');}
 if(m.result){if(!['black','white','draw'].includes(m.result.winner)||!['resign','both_confirmed','area_confirmed'].includes(m.result.reason))fail('迁移结果必须是明确认输或双方确认。');const ids=[...new Set(m.result.confirmed_by||[])];const participants=[s.match.black.profile_id,s.match.white.profile_id].filter(Boolean);if(ids.some(id=>!participants.includes(id))||!ids.length||(m.result.reason==='both_confirmed'&&(m.mode!=='two_player'||ids.length!==2)))fail('迁移结果缺少有效参与者确认。');s.match.result={winner:m.result.winner,reason:m.result.reason,confirmed_by:ids,confirmed_at:String(m.result.confirmed_at||now())};}
 if(m.score_request){
  const {version,move_number,passes,to_play,board,profile_id}=m.score_request;
  s.match.score_request={version,move_number,passes,to_play,board,profile_id};
  if(!scoringRequested(s))fail('迁移数子请求与棋局不一致。');
 }
 if(!m.result&&s.ended&&(m.score_proposal||s.match.score_request)){
  const score=migratedScore(s.board,m.score_proposal||countArea(s.board));
  s.match.score_proposal=score;
  if(m.mode==='two_player'){
   const proposer=m.result_proposal?.confirmed_by?.[0]||s.match.score_request?.profile_id;
   if(![s.match.black.profile_id,s.match.white.profile_id].includes(proposer))fail('迁移数子请求缺少提出者。');
   s.match.result_proposal={score,winner:score.winner,confirmed_by:[proposer]};
  }
 }
 if(s.match.result?.reason==='area_confirmed')s.match.result.score=validateMigratedArea(s,m.result);
 s.match_id=m.id;
 }else{s.match_id=null;}
 sizeCheck(s);return s;
}
function jsonChunks(values,max=1400000){const chunks=[];let chunk=[],bytes=2;for(const item of values){const len=enc.encode(JSON.stringify(item)).length+1;if(len>1800000)fail('单条迁移记录过大，请单独整理。',413);if(chunk.length&&bytes+len>max){chunks.push(JSON.stringify(chunk));chunk=[];bytes=2;}chunk.push(item);bytes+=len;}if(chunk.length)chunks.push(JSON.stringify(chunk));return chunks;}
async function migrateRoute(env,request,a,ctx){const local=a.store;if(!local||local.schema!==2||!local.profiles||typeof local.profiles!=='object')fail('迁移需要本机schema2学习档案。');const currentCounts=await env.DB.prepare('SELECT (SELECT COUNT(*) FROM attempts WHERE household_id=?) + (SELECT COUNT(*) FROM matches WHERE household_id=?) + (SELECT COUNT(*) FROM notes WHERE household_id=?) + (SELECT COUNT(*) FROM llm_explanations WHERE household_id=?) AS count').bind(ctx.hh,ctx.hh,ctx.hh,ctx.hh).first();const nonempty=await env.DB.prepare("SELECT COUNT(*) AS count FROM profiles WHERE household_id=? AND (id NOT IN ('parent','child') OR json_array_length(state_json,'$.moves')>0 OR json_extract(state_json,'$.assisted')=1 OR json_extract(state_json,'$.lesson.id') NOT IN ('escape','escape-1-1'))").bind(ctx.hh).first();if(currentCounts.count||nonempty.count)fail('云端已有练习或对局进度，不能用迁移覆盖。',409);
 const entries=Object.entries(local.profiles);if(!entries.length||entries.length>20)fail('迁移学习者数量需要1至20人。');const ids=new Set(),names=new Set();for(const[id,p]of entries){if(!/^[A-Za-z0-9_-]{1,100}$/.test(id)||!p||typeof p.name!=='string'||!p.name.trim()||p.name.length>30||names.has(p.name.trim()))fail('迁移学习者ID或称呼无效/重复。');ids.add(id);names.add(p.name.trim());}
 const imported=[];let catalog=[...ctx.catalog];if(a.lessons!==undefined&&!Array.isArray(a.lessons))fail('迁移题目必须是列表。');for(const raw of a.lessons||[]){let l;try{l=validateLesson(raw)}catch(e){fail(e.message)}if(catalog.some(x=>x.id===l.id))fail('迁移题目ID与云端现有题库重复：'+l.id);imported.push(l);catalog.push(l);}if(catalog.length-builtinLessons.length>2048)fail('家庭导入题超过2048题上限。');
 const referenced=new Set([...entries.map(([,p])=>p.state),...Object.values(local.matches||{}).map(record=>record.state)].map(state=>(state?.demo_active&&state._demo_backup?state._demo_backup:state)?.lesson?.id).filter(Boolean));
 for(const id of referenced){if(imported.some(l=>l.id===id))continue;const full=await fullLesson(env,ctx.hh,ctx.catalog,id);if(full)catalog=catalog.map(l=>l.id===id?full:l);}
 const profiles=[],attempts=[],notes=[],evidence=[],markers=[],explanations=[],matches=[],statsMap=new Map(),eloMap=new Map();
 for(const[id,p]of entries){const state=migrationState(p.state,catalog,ids),helped=Array.isArray(p.helped_lesson_ids)?p.helped_lesson_ids.filter(x=>typeof x==='string'&&catalog.some(l=>l.id===x)):[],runs={};for(const[k,v]of Object.entries(p.lesson_runs||{}))if(Number.isInteger(v)&&v>=0&&v<=1e9)runs[k]=v;if(['recommended','sequential','review'].includes(p.practice_mode))runs._practice_mode=p.practice_mode;profiles.push({id,name:p.name.trim(),state_json:persistState(state),helped_json:JSON.stringify(helped),runs_json:JSON.stringify(runs)});markers.push(...helped.map(lesson_id=>({profile_id:id,lesson_id})));
 const seen=new Set();if(!Array.isArray(p.attempts)||p.attempts.length>20000)fail('迁移练习记录格式无效或过多。');for(const raw of p.attempts){if(!catalog.some(l=>l.id===raw.lesson_id)||typeof raw.correct!=='boolean')fail('迁移练习记录引用未知题目或无效结果。');const l=catalog.find(x=>x.id===raw.lesson_id);const record={profile_id:id,lesson_id:l.id,title:l.title,skill:l.skill,difficulty:l.difficulty,correct:raw.correct,assisted:!!raw.assisted,attempt_no:Number.isInteger(raw.attempt_no)&&raw.attempt_no>0?raw.attempt_no:1,created_at:String(raw.created_at||now()),summary:String(raw.summary||'').slice(0,2000),move:raw.move?{color:raw.move.color,x:raw.move.x,y:raw.move.y,pass:!!raw.move.pass}:null};const row={...record,record_json:JSON.stringify(record)};attempts.push(row);if(!seen.has(l.id)){evidence.push(row);seen.add(l.id);}}
 for(const n of p.notes||[]){if(typeof n.text!=='string')continue;const record={text:n.text.slice(0,4000),profile_id:id,lesson_id:typeof n.lesson_id==='string'?n.lesson_id:null,move_number:Number(n.move_number)||0,created_at:String(n.created_at||now())};notes.push({profile_id:id,record_json:JSON.stringify(record),created_at:record.created_at});}
 for(const e of p.llm_explanations||[]){if(typeof e.text!=='string')continue;const record={text:e.text.slice(0,8000),profile_id:id,source:'llm',model:String(e.model||'').slice(0,256),question:String(e.question||'').slice(0,2000),context_key:String(e.context_key||'migration-history').slice(0,100),created_at:String(e.created_at||now()),revision:Number(e.revision)||0};explanations.push({profile_id:id,context_key:record.context_key,record_json:JSON.stringify(record),created_at:record.created_at});}}
 for(const[id,record]of Object.entries(local.matches||{})){const state=migrationState(record.state,catalog,ids);if(!state.match||state.match.id!==id)fail('迁移对局编号不一致。');const m=state.match;matches.push({id,mode:m.mode,size:state.size,black_profile_id:m.black.profile_id||null,white_profile_id:m.white.profile_id||null,black_json:JSON.stringify(m.black),white_json:JSON.stringify(m.white),move_number:state.move_number,ended:state.ended?1:0,result_json:m.result?JSON.stringify(m.result):null,state_json:persistState(state),updated_at:String(record.updated_at||now())});}
 matches.sort((a,b)=>a.updated_at.localeCompare(b.updated_at));for(const m of matches){const result=parse(m.result_json);if(!result)continue;const humans=[['black',m.black_profile_id],['white',m.white_profile_id]].filter(([,id])=>id);for(const[side,id]of humans){const k=`${id}:${m.size}:${m.mode}`,v=statsMap.get(k)||{profile_id:id,size:m.size,mode:m.mode,played:0,wins:0,losses:0,draws:0};v.played++;if(result.winner==='draw')v.draws++;else if(result.winner===side)v.wins++;else v.losses++;statsMap.set(k,v);}if(m.mode==='two_player'&&humans.length===2){const br=eloMap.get(`${m.black_profile_id}:${m.size}`)||{profile_id:m.black_profile_id,size:m.size,rating:1000,games:0},wr=eloMap.get(`${m.white_profile_id}:${m.size}`)||{profile_id:m.white_profile_id,size:m.size,rating:1000,games:0};const score=result.winner==='draw'?.5:result.winner==='black'?1:0,delta=24*(score-1/(1+10**((wr.rating-br.rating)/400)));br.rating+=delta;wr.rating-=delta;br.games++;wr.games++;eloMap.set(`${br.profile_id}:${m.size}`,br);eloMap.set(`${wr.profile_id}:${m.size}`,wr);}}
 const queriesFor=(token)=>{const qs=[env.DB.prepare(`DELETE FROM profiles WHERE household_id=? AND ${guard()}`).bind(ctx.hh,ctx.hh,token),env.DB.prepare(`DELETE FROM helped_lessons WHERE household_id=? AND ${guard()}`).bind(ctx.hh,ctx.hh,token)];
 const bulk=(items,sql,extra=[])=>{for(const chunk of jsonChunks(items))qs.push(env.DB.prepare(sql).bind(ctx.hh,...extra,chunk,ctx.hh,token));};
 bulk(profiles,`INSERT INTO profiles(household_id,id,name,state_json,helped_json,runs_json) SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.name'),json_extract(value,'$.state_json'),json_extract(value,'$.helped_json'),json_extract(value,'$.runs_json') FROM json_each(?) WHERE ${guard()}`);
 bulk(imported.map(l=>({id:l.id,lesson_json:JSON.stringify(l)})),`INSERT INTO lessons(household_id,id,lesson_json) SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.lesson_json') FROM json_each(?) WHERE ${guard()}`);
 bulk(attempts,`INSERT INTO attempts(household_id,profile_id,lesson_id,correct,assisted,attempt_no,record_json,created_at) SELECT ?,json_extract(value,'$.profile_id'),json_extract(value,'$.lesson_id'),json_extract(value,'$.correct'),json_extract(value,'$.assisted'),json_extract(value,'$.attempt_no'),json_extract(value,'$.record_json'),json_extract(value,'$.created_at') FROM json_each(?) WHERE ${guard()}`);
 bulk(evidence,`INSERT INTO evidence(household_id,profile_id,lesson_id,record_json,created_at) SELECT ?,json_extract(value,'$.profile_id'),json_extract(value,'$.lesson_id'),json_extract(value,'$.record_json'),json_extract(value,'$.created_at') FROM json_each(?) WHERE ${guard()}`);
 bulk(notes,`INSERT INTO notes(household_id,profile_id,record_json,created_at) SELECT ?,json_extract(value,'$.profile_id'),json_extract(value,'$.record_json'),json_extract(value,'$.created_at') FROM json_each(?) WHERE ${guard()}`);
 bulk(explanations,`INSERT INTO llm_explanations(household_id,profile_id,context_key,record_json,created_at) SELECT ?,json_extract(value,'$.profile_id'),json_extract(value,'$.context_key'),json_extract(value,'$.record_json'),json_extract(value,'$.created_at') FROM json_each(?) WHERE ${guard()}`);
 bulk(markers,`INSERT OR IGNORE INTO helped_lessons(household_id,profile_id,lesson_id) SELECT ?,json_extract(value,'$.profile_id'),json_extract(value,'$.lesson_id') FROM json_each(?) WHERE ${guard()}`);
 bulk(matches,`INSERT INTO matches(household_id,id,mode,size,black_profile_id,white_profile_id,black_json,white_json,move_number,ended,result_json,state_json,version,updated_at) SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.mode'),json_extract(value,'$.size'),json_extract(value,'$.black_profile_id'),json_extract(value,'$.white_profile_id'),json_extract(value,'$.black_json'),json_extract(value,'$.white_json'),json_extract(value,'$.move_number'),json_extract(value,'$.ended'),json_extract(value,'$.result_json'),json_extract(value,'$.state_json'),?,json_extract(value,'$.updated_at') FROM json_each(?) WHERE ${guard()}`,[ctx.revision+1]);
 bulk([...statsMap.values()],`INSERT INTO match_stats(household_id,profile_id,size,mode,played,wins,losses,draws) SELECT ?,json_extract(value,'$.profile_id'),json_extract(value,'$.size'),json_extract(value,'$.mode'),json_extract(value,'$.played'),json_extract(value,'$.wins'),json_extract(value,'$.losses'),json_extract(value,'$.draws') FROM json_each(?) WHERE ${guard()}`);
 bulk([...eloMap.values()],`INSERT INTO ratings(household_id,profile_id,size,rating,games) SELECT ?,json_extract(value,'$.profile_id'),json_extract(value,'$.size'),json_extract(value,'$.rating'),json_extract(value,'$.games') FROM json_each(?) WHERE ${guard()}`);if(qs.length>90)fail('迁移记录过多，请先导出较小批次。',413);return qs;};
 const ok=await commit(env,ctx,queriesFor);if(!ok)return conflict(env,request);const selected=ids.has(local.active_profile_id)?local.active_profile_id:profiles[0].id;return json({ok:true,profiles_count:profiles.length,matches_count:matches.length,attempts_count:attempts.length,revision:ctx.revision+1},200,{'Set-Cookie':profileCookie(selected)});
}
