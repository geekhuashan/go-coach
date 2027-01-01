const $ = id => document.getElementById(id);
if(/\/(?:_mobile|app)\/?$/.test(globalThis.location?.pathname)||new URLSearchParams(globalThis.location?.search).get('native')==='1')document.body.dataset.nativeToolbar='true';
let activeView='board';
let teachingPlayback=null,teachingPlaybackEpoch=0,teachingPlaybackRequest=null;
function showView(view,{focus=false}={}){
 if(!['board','library','records','settings'].includes(view))view='board';
 if(view!=='board')stopTeacherVoice();
 closeDrawers();
 activeView=view;
 document.querySelectorAll('.app-view').forEach(el=>el.hidden=el.id!=='view-'+view);
 document.querySelectorAll('.page-nav button').forEach(el=>{if(el.dataset.openView===view)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current')});
 if(focus){if(view==='board')document.querySelector('.board-controls').scrollTop=0;const target=view==='board'?$('board-title'):$('view-'+view).querySelector('h2');target.setAttribute('tabindex','-1');target.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});}
 if(typeof syncLayerHistory==='function')syncLayerHistory();
}
document.querySelectorAll('[data-open-view]').forEach(button=>button.addEventListener('click',()=>showView(button.dataset.openView,{focus:true})));
function closeDrawers(){stopTeachingPlayback();[...document.querySelectorAll('.app-drawer[open]')].reverse().forEach(dialog=>dialog.close());}
function openDrawer(id){closeDrawers();$(id).showModal();document.body.classList.add('drawer-open');}
$('open-menu').onclick=()=>openDrawer('menu-drawer');
if(document.body.hasAttribute('data-native-toolbar')&&/Android/i.test(globalThis.navigator?.userAgent||'')){
 const update=$('check-android-update'),help=$('android-update-help'),copy=$('copy-android-link');
 update.hidden=false;
 update.onclick=async()=>{
  if(/GoCoachAndroid\//.test(navigator.userAgent)&&globalThis.ReactNativeWebView?.postMessage){
   globalThis.ReactNativeWebView.postMessage('check-android-update');
   return;
  }
  const status=$('android-update-status');
  update.disabled=true;
  help.hidden=false;
  copy.textContent='复制下载地址';
  status.textContent='正在检查更新…';
  help.scrollIntoView({block:'nearest'});
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
   const response=await fetch('/api/android-release',{credentials:'omit',signal:controller.signal});
   if(!response.ok)throw new Error();
   const {version}=await response.json();
   if(!/^\d+\.\d+\.\d+$/.test(version))throw new Error();
   status.textContent=`安卓最新版本 ${version}`;
  }catch{
   status.textContent='暂时无法查询版本，可在浏览器下载最新版。';
  }finally{clearTimeout(timer);update.disabled=false;}
 };
 copy.onclick=async()=>{
  const link=$('android-update-link');
  try{
   await navigator.clipboard.writeText(link.value);
   copy.textContent='已复制，请在浏览器中打开';
  }catch{
   link.focus();link.select();copy.textContent='请长按上方地址复制';
  }
 };
}
$('open-coach').onclick=()=>{
 if($('open-coach').dataset.aiReady==='true')return openVisualTeacher('ask');
 if(state?.mode==='lesson'&&state.lesson_attempted)$('lesson-videos').open=true;
 openDrawer('coach-drawer');
};
$('coach-question').onclick=()=>openVisualTeacher('ask');
document.querySelectorAll('[data-close-dialog]').forEach(button=>button.onclick=()=>{if(button.dataset.closeDialog==='video-player-dialog')stopTeachingPlayback();$(button.dataset.closeDialog).close();});
document.querySelectorAll('.app-drawer').forEach(dialog=>{
 dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();});
 dialog.addEventListener('close',()=>{if(dialog.contains($('toast'))){$('toast').hidden=true;document.body.append($('toast'));}document.body.classList.toggle('drawer-open',!!document.querySelector('.app-drawer[open]'));syncLayerHistory();});
 dialog.addEventListener('toggle',()=>{document.body.classList.toggle('drawer-open',!!document.querySelector('.app-drawer[open]'));syncLayerHistory();});
});
// One history entry stands for whatever is open over the board, so the browser's or the
// phone's back button closes a drawer or a page instead of leaving the practice room.
let layerEntry=false,layerClosing=false,layerQueued=false;
function syncLayerHistory(){
 if(layerQueued||typeof history==='undefined')return;
 layerQueued=true;
 setTimeout(()=>{
  layerQueued=false;
  if(layerClosing)return;
  const open=activeView!=='board'||!!document.querySelector('.app-drawer[open]');
  if(open&&!layerEntry){layerEntry=true;history.pushState({goLayer:true},'');}
  else if(!open&&layerEntry){layerEntry=false;layerClosing=true;history.back();}
 },0);
}
globalThis.addEventListener?.('popstate',()=>{
 if(layerClosing){layerClosing=false;syncLayerHistory();return;}
 if(!layerEntry)return;
 layerEntry=false;
 const top=[...document.querySelectorAll('.app-drawer[open]')].at(-1);
 if(top)top.close();else showView('board',{focus:true});
 syncLayerHistory();
});
const cols = 'ABCDEFGHJKLMNOPQRST';
let boardZoom=false, pendingMove=null, selectedPoints=[], selectedAnswer=null;
let boardRenderKey=null;
let cloudMode=false,authenticated=false,authEpoch=0,pollTimer=null,installPrompt=null,connectionFailures=0;
let sessionRequest=null,sessionRetryTimer=null,sessionRetryAttempt=0;
let accountSession=null,accountFormMode='login',accountBusy=false,accountValidationRequired=false,accountValidationRequest=null;
const CONFIRM_STORAGE='go-coach-confirm';
function confirmMoves(){try{return localStorage.getItem(CONFIRM_STORAGE)==='on'}catch{return false}}
const parkedBoards=new Map();
// Headings and help written in the page itself hold nothing private, so they survive a sign-out.
const PRIVATE_TEXT='#private-app p[id],#private-app h2[id]:not(#menu-title):not(#coach-title),#private-app h3[id],#private-app strong[id],#private-app .llm-answer,#private-app .inline-assessment,#private-app .inspection';
const fixedText=new Map([...document.querySelectorAll(PRIVATE_TEXT+',#private-app span[id]')].filter(el=>!el.children.length).map(el=>[el,el.textContent]));
let state = null, lessons = [], inspection = null, busy = false, toastTimer;
let chapterDirectoryCache=null,chapterNavigationOpen=false,chapterNavigationKey=null,chapterBrowseKey=null,chapterPanelSignature=null,chapterGridItems=null;
let libraryBookId=null,librarySignature=null,completedCache={ids:null,set:new Set()};
let busyAction=null,actionRequest=null,refreshRequest=null;
let syncRequest=null,syncSupported=null,syncFailures=0,syncRetryAt=0,catalogRevision=null,catalogRequest=null;
let writeRecovery=null,writeRecoveryRequest=null;
let patternReturn=null,patternWorker=null,patternReviewEpoch=0;
let pendingInspectionHelp=readPendingInspectionHelp();
let matchGrowthReceipt=null;
let selectedMode='lesson', selectionPending=false, aiAttemptKey=null, aiFailedKey=null;
let llmSettings={enabled:false},llmBusy=false,llmAutoSeen=new Set(),llmResult=null,llmError=null,llmSettingsBusy=false;
let llmRequest=null,llmAutoTimer=null;
let teacherPlayback=null,teacherTimer=null;
const svgNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs={}, text='') { const el=document.createElementNS(svgNS,tag); Object.entries(attrs).forEach(([k,v])=>el.setAttribute(k,v)); if(text)el.textContent=text;return el; }
function toast(text){([...document.querySelectorAll('.app-drawer[open]')].at(-1)||document.body).append($('toast'));$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4200)}
function connected(online,{force=false}={}){if(online)connectionFailures=0;else connectionFailures++;const interrupted=!online&&(force||!navigator.onLine||connectionFailures>=2);$('connection').className='connection '+(online?'online':interrupted?'offline':'reconnecting');$('connection').replaceChildren(Object.assign(document.createElement('i'),{}),document.createTextNode(online?(cloudMode?'云端棋盘已连接':'本地棋盘已连接'):interrupted?'当前离线或连接中断':'网络波动，正在重连'));}
function transientError(message,kind){const error=new Error(message);error.transient=true;error.kind=kind;return error}
async function timedFetch(url,options={},timeoutMs=12000,consume=null){
 const controller=new AbortController(),caller=options.signal,abort=()=>controller.abort(),timer=setTimeout(abort,timeoutMs);
 if(caller?.aborted)abort();else caller?.addEventListener('abort',abort,{once:true});
 try{const response=await fetch(url,{...options,signal:controller.signal});return consume?await consume(response):response;}
 catch(error){if(caller?.aborted){const cancelled=new Error('已停止等待上一局面的请求。');cancelled.cancelled=true;throw cancelled;}if(error.transient||error.status)throw error;throw transientError(controller.signal.aborted?'连接等待超时，正在同步最新棋盘。':'网络暂时波动，正在重新连接。',controller.signal.aborted?'timeout':'network')}
 finally{clearTimeout(timer);caller?.removeEventListener('abort',abort)}
}
async function request(url, options={}){
 let {timeoutMs,handleConflict=true,retryRead=true,...requestOptions}=options;
 const account=typeof accountSession!=='undefined'?accountSession:null;
 if(account){
  const before=authEpoch;
  if(accountValidationRequired&&!await validateAccountSession())throw transientError('正在核对账号，请联网后再操作。','network');
  if(before!==authEpoch||!authenticated)throw Object.assign(new Error('账号已改变，请确认当前棋盘后再操作。'),{cancelled:true});
  if(!account.private_library&&(/^\/api\/(?:llm|videos|analyze|sandbox-move)(?:\/|$)/.test(url)))throw Object.assign(new Error('当前账号可使用内置题、原创题与手动摆棋。'),{status:403});
  requestOptions.headers={...requestOptions.headers,'X-Go-Profile':account.profile_id};
 }
 if(requestOptions.method==='POST'&&requestOptions.body&&state?.profile?.id){const payload=JSON.parse(requestOptions.body);if(!payload.expected_profile_id)payload.expected_profile_id=state.profile.id;requestOptions={...requestOptions,body:JSON.stringify(payload)};}
 const epoch=authEpoch,check=()=>{if(requestOptions.signal?.aborted){const e=new Error('已停止等待上一局面的请求。');e.cancelled=true;throw e;}if(epoch!==authEpoch)throw Object.assign(new Error('登录状态已改变，请重试。'),{status:401});};
 const tries=retryRead&&(!requestOptions.method||requestOptions.method==='GET')?2:1;
 for(let attempt=0;attempt<tries;attempt++){
  try{
   const {response,result}=await timedFetch(url,{cache:'no-store',credentials:'same-origin',...requestOptions,headers:{'Content-Type':'application/json',...requestOptions.headers}},timeoutMs||(requestOptions.method==='POST'?20000:12000),async response=>{
    check();if(response.status===401){lockSession();throw Object.assign(new Error('请重新登录，接着下一手。'),{status:401});}
    let result;try{result=await response.json()}catch{check();throw transientError(response.status>=500?'服务暂时繁忙，正在同步最新棋盘。':'服务响应暂时不完整，正在重新连接。','response');}
    check();return {response,result};
   });
   check();
   if(!response.ok){
    if(response.status===409){const e=Object.assign(new Error('棋盘已经更新，请看一下当前局面再试。'),{status:409,state:result?.state});if(account){await validateAccountSession();check();}if(handleConflict)await refresh();check();throw e;}
    const error=Object.assign(new Error(result?.error||result?.message||'暂时没有完成，请再试一次。'),{status:response.status,transient:response.status>=500});throw error;
   }
   if((url==='/api/state'||url==='/api/action')&&(!result||!Number.isInteger(result.revision)||!Array.isArray(result.board)||!result.profile?.id))throw transientError('棋盘响应不完整，正在同步最新棋盘。','response');
   if(account&&result?.profile?.id&&result.profile.id!==account.profile_id){lockSession();throw Object.assign(new Error('账号已改变，请重新登录。'),{status:401});}
   connected(true);return result;
  }catch(error){check();if(!error.transient||attempt===tries-1)throw error;}
 }
}
async function refresh(){
 if(!authenticated||!navigator.onLine)return false;
 if(refreshRequest?.epoch===authEpoch)return refreshRequest;
 const initialState=state,epoch=authEpoch,recovery=writeRecovery;
 const pending=(async()=>{
  let next;try{next=await request('/api/state',{timeoutMs:10000})}catch(error){if(!error.cancelled&&epoch===authEpoch&&error.transient)connected(false);return false}
  if(epoch!==authEpoch||state!==initialState)return true;
  try{if(refresh.renderPending||!state||next.revision!==state.revision||next.profile?.id!==state.profile?.id||JSON.stringify(next.engine)!==JSON.stringify(state.engine)||JSON.stringify(next.llm_explanation)!==JSON.stringify(state.llm_explanation)||JSON.stringify(next.sync)!==JSON.stringify(state.sync)||next.assisted!==state.assisted)setState(next);refresh.renderPending=false;if(recovery&&writeRecovery===recovery)writeRecovery=null;return true}
  catch(error){reportRenderError();return false}
 })();
 pending.epoch=epoch;refreshRequest=pending;try{return await pending;}finally{if(refreshRequest===pending)refreshRequest=null;}
}
async function reloadLessonCatalog(version=null){
 if(catalogRequest?.epoch===authEpoch)return catalogRequest;
 const epoch=authEpoch,pending=(async()=>{
  const data=await request('/api/lessons',{timeoutMs:25000,retryRead:true});
  if(epoch!==authEpoch||!authenticated)return false;
  const items=Array.isArray(data)?data:data?.lessons;
  if(!Array.isArray(items))throw transientError('练习目录暂时未载入，稍后会自动重试。','response');
  lessons=items;catalogRevision=version;if(state)render();else renderLibrary();return true;
 })();
 pending.epoch=epoch;catalogRequest=pending;try{return await pending;}finally{if(catalogRequest===pending)catalogRequest=null;}
}
async function reconcilePendingWrite(){
 if(!writeRecovery)return true;
 if(writeRecoveryRequest?.epoch===authEpoch)return writeRecoveryRequest;
 const epoch=authEpoch,marker=writeRecovery,earlierRead=refreshRequest;
 const pending=(async()=>{
  await refresh();
  // A read begun before the failed write cannot establish whether it committed.
  if(epoch===authEpoch&&earlierRead&&writeRecovery===marker)await refresh();
  return epoch===authEpoch&&authenticated&&!writeRecovery;
 })();
 pending.epoch=epoch;writeRecoveryRequest=pending;try{return await pending;}finally{if(writeRecoveryRequest===pending)writeRecoveryRequest=null;}
}
async function lightSync(){
 if(!authenticated||!navigator.onLine||document.hidden||busy)return false;
 if(syncRequest?.epoch===authEpoch)return syncRequest;
 if(Date.now()<syncRetryAt)return false;
 const epoch=authEpoch,initialState=state;
 const pending=(async()=>{
  try{
   let ok;
   if(writeRecovery)ok=await reconcilePendingWrite();
   else if(!state||!cloudMode||syncSupported===false){ok=await refresh();if(ok&&!lessons.length)await reloadLessonCatalog(state?.sync?.catalog_revision??null);}
   else{
    let probe;
    try{probe=await request('/api/sync',{timeoutMs:10000,retryRead:false});}
    catch(error){if(error.status!==404)throw error;syncSupported=false;ok=await refresh();if(ok&&!lessons.length)await reloadLessonCatalog(null);}
    if(probe){
     if(!Number.isInteger(probe.revision)||typeof probe.profile_id!=='string'||typeof probe.requires_refresh!=='boolean'||!(probe.catalog_revision===null||typeof probe.catalog_revision==='string')||!(probe.explanation_revision===null||typeof probe.explanation_revision==='string'))throw transientError('同步响应暂时不完整，稍后重试。','response');
     if(epoch!==authEpoch||!authenticated||busy||state!==initialState)return false;
     syncSupported=true;
     const baseline=state.sync,catalogChanged=probe.catalog_revision!==catalogRevision;
     const changed=probe.requires_refresh||!baseline||probe.revision!==state.revision||probe.profile_id!==state.profile?.id||probe.explanation_revision!==baseline.explanation_revision||probe.catalog_revision!==baseline.catalog_revision||refresh.renderPending;
     if(catalogChanged||!lessons.length)await reloadLessonCatalog(probe.catalog_revision);
     if(epoch!==authEpoch||!authenticated)return false;
     ok=changed||catalogChanged?await refresh():true;
    }
   }
   if(epoch!==authEpoch)return false;
   if(ok){syncFailures=0;syncRetryAt=0;return true;}
   throw transientError('暂时无法同步，稍后重试。','network');
  }catch(error){
   if(epoch!==authEpoch||error.cancelled)return false;
   syncFailures++;syncRetryAt=Date.now()+Math.min(60000,12000*2**Math.min(syncFailures-1,3));
   if(error.transient)connected(false);return false;
  }
 })();
 pending.epoch=epoch;syncRequest=pending;try{return await pending;}finally{if(syncRequest===pending)syncRequest=null;}
}
function clearPrivateUI(){parkedBoards.clear();clearTeacherReplay();TeacherVoice.reset();teacherVoiceOn=false;$('board-teacher').hidden=true;$('picker-next').onclick=null;$('picker-video').onclick=null;$('picker-intro-list').replaceChildren();$('picker-intro').open=false;$('ai-opponent').replaceChildren();$('ai-ladder').replaceChildren();$('rating-ai').textContent='';$('ai-matchmaking').textContent='';matchGrowthReceipt=null;$('match-growth-summary').replaceChildren();$('resume-match-description').textContent='';document.body.removeAttribute('data-match-state');document.body.removeAttribute('data-play-mode');document.body.removeAttribute('data-board-mode');globalThis.GoGrowth?.clear();refreshRequest=null;syncRequest=null;syncSupported=null;syncFailures=0;syncRetryAt=0;catalogRevision=null;catalogRequest=null;writeRecovery=null;writeRecoveryRequest=null;document.body.removeAttribute('aria-busy');patternReviewEpoch++;patternWorker?.terminate();patternWorker=null;patternReturn=null;window.GoMatchPatterns?.close();if(typeof cancelSandboxAi==='function')cancelSandboxAi();if(typeof sandbox!=='undefined')sandbox=null;if(actionRequest){actionRequest.controller.abort();actionRequest=null;}busy=false;busyAction=null;cancelExplanation();$('lesson-videos').querySelector('summary').textContent='中文视频讲解';closeDrawers();document.body.classList.remove('session-ready','drawer-open');showView('board');document.querySelectorAll('.compact-disclosure').forEach(el=>el.open=false);state=null;lessons=[];chapterDirectoryCache=null;chapterNavigationOpen=false;chapterNavigationKey=null;chapterBrowseKey=null;chapterPanelSignature=null;chapterGridItems=null;libraryBookId=null;librarySignature=null;completedCache={ids:null,set:new Set()};$('chapter-navigation').hidden=true;$('chapter-question-panel').hidden=true;$('chapter-question-toggle').setAttribute('aria-expanded','false');inspection=null;pendingMove=null;selectedPoints=[];selectedAnswer=null;llmResult=null;llmError=null;llmSettings={enabled:false};llmAutoSeen.clear();$('private-app').hidden=true;for(const id of ['board','profiles','attempts','matches','skills','black-player','white-player','rating-sizes','library-books','library-chapters','library-supplement-chapters','chapter-book-tabs','chapter-list','chapter-question-grid'])$(id).replaceChildren();document.querySelectorAll('#private-app input,#private-app textarea').forEach(el=>{if(el.type==='checkbox')el.checked=false;else el.value=''});document.querySelectorAll(PRIVATE_TEXT).forEach(el=>el.textContent=fixedText.get(el)||'');document.querySelectorAll('#private-app span[id]').forEach(el=>{if(el.id==='turn-pill'){el.querySelector('span').textContent='';}else el.textContent=fixedText.get(el)||'';});$('sound-enabled').checked=soundEnabled();$('confirm-enabled').checked=confirmMoves();$('pending-move').hidden=true;$('pending-selection').hidden=true;$('pending-answer').hidden=true;$('answer-choices').replaceChildren();$('resign-confirmation').hidden=true;$('toast').hidden=true;}
function lockSession(){authEpoch++;authenticated=false;resetSessionRecovery();refresh.renderPending=false;clearTimeout(pollTimer);clearPrivateUI();$('login-panel').hidden=false;$('logout').hidden=true;navigator.serviceWorker?.controller?.postMessage({type:'CLEAR_PRIVATE_CACHE'});if(typeof resetAccountSession==='function')resetAccountSession();globalThis.ReactNativeWebView?.postMessage('logout');}
function schedulePoll(){
 clearTimeout(pollTimer);
 if(!authenticated||document.hidden)return;
 const epoch=authEpoch;
 const shared=typeof accountSession!=='undefined'&&accountSession?.private_library===false;
 const interval=shared&&!syncRetryAt&&!writeRecovery?60000+Math.random()*10000:12000;
 pollTimer=setTimeout(async()=>{
  if(epoch!==authEpoch||document.hidden)return;
  if(!busy)await lightSync();
  if(epoch===authEpoch)schedulePoll();
 },Math.max(interval,syncRetryAt-Date.now()));
}
function setState(next,{inspectionAck=false,growthAction=null}={}){
 const previousGrowthState=state;
 // Keep the comparison running when the reply to the same move arrives.
 const orderReply=state?.lesson_coach?.order&&next.lesson_coach?.order&&state.computer_turn&&
  state.profile?.id===next.profile?.id&&state.lesson.id===next.lesson.id&&
  next.moves.length===state.moves.length+1&&JSON.stringify(next.history.at(-1)?.board)===JSON.stringify(state.board);
 if(!orderReply&&typeof stopTeacherVoice==='function'&&(state?.revision!==next.revision||state?.profile?.id!==next.profile?.id))stopTeacherVoice();
 observeMatchGrowth(state,next,growthAction);
 if(typeof playResultSound==='function')playResultSound(state,next,growthAction);
 if(typeof sandbox!=='undefined'&&sandbox&&(next.profile?.id!==sandbox.profileId||next.lesson?.id!==sandbox.lessonId||next.mode!==sandbox.mode)){if(typeof cancelSandboxAi==='function')cancelSandboxAi();if(typeof parkSandbox==='function'&&next.profile?.id===sandbox.profileId)parkSandbox();sandbox=null;}
 const sameInspectionView=!!state&&inspectionViewKey(state)===inspectionViewKey(next);
 if(!sameInspectionView)inspection=null;
 if(inspectionAck&&sameInspectionView)next={...next,marks:state.marks,message:state.message};
 if(next.inspection)next={...next,marks:(next.marks||[]).filter(mark=>mark.label!=='气')};
 if(next.assisted&&pendingInspectionHelp.delete(inspectionHelpKey(next)))storePendingInspectionHelp();
 if(pendingMove&&(!state||state.revision!==next.revision||state.profile?.id!==next.profile?.id||JSON.stringify(state.board)!==JSON.stringify(next.board)))pendingMove=null;
 if(state?.profile?.id!==next.profile?.id||state?.match?.id!==next.match?.id||state?.revision!==next.revision)$('resign-confirmation').hidden=true;
 const switched=state?.profile?.id!==next.profile?.id;
 if(switched){if(typeof stopTeacherVoice==='function')stopTeacherVoice();patternReviewEpoch++;patternWorker?.terminate();patternWorker=null;patternReturn=null;window.GoMatchPatterns?.close();}
 const reset=switched||state?.match?.id!==next.match?.id||state?.lesson?.id!==next.lesson?.id||(state?.lesson_attempted&&!next.lesson_attempted)||(state?.move_number>0&&next.move_number===0);
 if(!state||reset||next.lesson_attempted){inspection=null;selectedPoints=[];selectedAnswer=null;}
 if(!state||switched||state?.match?.id!==next.match?.id||state?.mode!==next.mode){selectedMode=next.match?.mode||'lesson';selectionPending=false;}if(switched||reset){$('llm-question').value='';llmError=null;}
 state=next;
 if(orderReply&&teacherPlayback?.replay.sections){
  teacherPlayback.revision=next.revision;
  teacherPlayback.key=explanationContext();
 }
 if(llmRequest&&(llmRequest.key!==explanationContext()||llmRequest.revision!==state.revision))cancelExplanation();
 render();globalThis.GoGrowth?.observe(next,{previous:previousGrowthState,actionType:growthAction});scheduleComputer();
}
function canNavigatePractice(){return !busy||['ai_move','review_move'].includes(busyAction)||busyAction==='play'&&actionRequest?.reply;}
function navigationAction(type){return ['lesson','next_lesson','practice_mode','retry','new','resume_match','switch_profile'].includes(type);}
async function act(type,extra={}){
 if(!state)return;
 if(typeof accountSession!=='undefined'&&accountSession){
  if(['switch_profile','add_profile'].includes(type))return;
  if(!accountSession.private_library&&(['ai_move','review_move','analyze'].includes(type)||type==='new'&&extra.match_mode==='human_ai'))return;
  if(type==='new'&&extra.match_mode==='two_player'&&!accountHasMatchPlayers())return;
 }
 if(writeRecovery){const recovered=await reconcilePendingWrite();if(authenticated)toast(recovered?'棋盘已同步，请确认当前局面后再操作。':'正在确认上次操作是否已保存，请稍后再试。');if(state)render();return;}
 if(busy){
  const leaveReply=state.lesson_playout&&busyAction==='ai_move'&&(type==='undo'||extra.guide);
  if(!leaveReply&&(!navigationAction(type)||!canNavigatePractice()))return;
  if(busyAction==='ai_move')aiAttemptKey=null;
  actionRequest?.controller.abort();actionRequest=null;busy=false;busyAction=null;
  document.body.removeAttribute('aria-busy');
 }
 if(!navigator.onLine){toast('当前离线，联网后继续。');return}
 if(['play','submit_answer','submit_selection'].includes(type)&&needsInspectionHelp(state)&&pendingInspectionHelp.has(inspectionHelpKey(state))){
  const view=inspectionViewKey(state),point=firstOccupiedPoint(state.board);
  if(point)await act('inspect',point);
  if(state&&inspectionViewKey(state)===view)toast(state.assisted?'辅助记录已保存，请重新确认落子。':'辅助记录尚未保存，暂不能作答；请联网后再试。');
  return;
 }
 cancelExplanation();
 const localFirst=state.match?.local_first===true&&state.match.mode==='human_ai'&&accountSession?.private_library;
 const previousLength=state.moves?.length||0;
 const operation={controller:new AbortController(),profileId:state.profile?.id,lessonId:state.lesson?.id,reply:type==='play'&&!localFirst&&(typeof lessonReplyAllowed!=='function'||lessonReplyAllowed()),move:type==='play'?{x:extra.x,y:extra.y,color:state.to_play,revision:state.revision,profileId:state.profile?.id}:null};actionRequest=operation;
 pendingMove=null;busy=true;busyAction=type;if(type==='ai_move'){aiAttemptKey=`${computerKey()}:${state.revision}`;aiFailedKey=null;}document.body.setAttribute('aria-busy','true');render();
 try{let next;
 if(type==='ai_move'&&localFirst){
  const key=computerKey(),epoch=authEpoch,match=state.match;
  const current=()=>actionRequest===operation&&epoch===authEpoch&&computerKey()===key&&!operation.controller.signal.aborted;
  const report=note=>{if(current()){operation.note=note;renderActionStatus();}};
  const board={board:state.board,baseBoard:state.initial_board,basePlayer:state.initial_player,toPlay:state.to_play,moves:state.moves};
  operation.computing=true;
  try{
   const result=await LocalKataGo.humanMove(board,match.ai_pairing.level,operation.controller.signal,report);
   if(!current())return;
   extra={...extra,local_move:result,local_style:'human',local_match_id:match.id};
   report('本机已算好，正在同步棋局…');
  }catch{
   if(!current())return;
   throw Error('本机真人陪练未完成，棋局已保留。请重试或悔棋。');
  }finally{operation.computing=false;}
 }
 for(let attempt=0;attempt<2;attempt++){
  try{next=await request('/api/action',{method:'POST',body:JSON.stringify({type,revision:state.revision,...extra,...(operation.reply?{reply:true}:{})}),signal:operation.controller.signal,handleConflict:false,timeoutMs:type==='count_score'?45000:type==='ai_move'||operation.reply?48000:type==='review_move'?30000:15000});break;}
  catch(error){if(actionRequest!==operation||error.cancelled)return;if(error.status===409&&error.state?.profile?.id===operation.profileId){setState(error.state);const sameLesson=operation.lessonId&&operation.lessonId===state.lesson?.id;
    if(attempt===0&&(navigationAction(type)||(extra.guide&&sameLesson)))continue;}throw error;}
 }
 if(actionRequest!==operation)return;
 const guide=next.guide;
 delete next.guide;
 setState(next,{inspectionAck:type==='inspect',growthAction:type});
 if(type==='hint'&&extra.guide){
  if(guide)openTeacherReplay({replay:VisualTeacher.guide(guide,state,extra.follow)});
  else toast('暂时无法取得演示，请重新进入棋盘。');
 }
 if(['lesson','next_lesson','resume_match','new','solution','retry'].includes(type))showView('board',{focus:true});
 if(typeof speakBoardTeacher==='function'&&['play','ai_move','submit_selection','submit_answer','lesson','retry','next_lesson'].includes(type)){
  const waiting=next.computer_turn&&computerAvailable()&&!next.ai_error;
  const explainingOrder=next.lesson_coach?.order&&$('order-lesson')?.hidden===false;
  if(explainingOrder?type==='play':!waiting)speakBoardTeacher(type==='play'?previousLength:0);
 }
 if(next.mode==='free'&&next.ended&&['count_score','pass','ai_move','resume_match','confirm_score','confirm_result','resign'].includes(type)){
  const target=next.match?.result?$('inline-assessment'):$('score-heading');
  if(!next.match?.result&&!$('match-score-panel').hidden)target.focus({preventScroll:true});
  target.scrollIntoView({block:'nearest'});
 }
 if(['new','resume_match'].includes(type)){$('match-settings').open=false;document.querySelector('.play-launcher').dataset.settingsOpen='false';}
 if(['play','pass','undo','switch_profile','new','resume_match'].includes(type))aiFailedKey=null;
 if(next.ai_error){aiFailedKey=computerKey();toast(next.ai_error);}
 if(type==='add_profile'){$('profile-name').value='';document.querySelector('.add-profile').open=false}
 }catch(error){if(actionRequest!==operation||error.cancelled)return;operation.move=null;render();if(type==='ai_move')aiFailedKey=computerKey();toast(error.message);if(error.transient){connected(false);writeRecovery={epoch:authEpoch,revision:state?.revision,profileId:operation.profileId};await reconcilePendingWrite();schedulePoll()}}finally{if(actionRequest===operation){actionRequest=null;busy=false;busyAction=null;document.body.removeAttribute('aria-busy');render();scheduleComputer()}}
}
function textEl(tag,text,className=''){const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;return node}
const LESSON_DIFFICULTY_LABELS={1:'入门',2:'基础',3:'进阶',4:'挑战',5:'高级'};
function lessonDifficultyLabel(lesson){return LESSON_DIFFICULTY_LABELS[lesson?.difficulty]||'练习'}
function renderLearning(){
 globalThis.GoGrowth?.renderCollection(state);
 const profile=state.profile||{name:'我'}, learning=state.learning||{}, recommendation=learning.recommendation||state.recommendation;
 $('profiles').replaceChildren(...(state.profiles||[]).map(p=>{const b=textEl('button',p.name,p.id===profile.id?'profile-option selected':'profile-option');b.setAttribute('aria-pressed',String(p.id===profile.id));b.onclick=()=>{if(p.id!==profile.id)act('switch_profile',{profile_id:p.id})};return b}));
 $('active-profile').textContent=`正在为「${profile.name}」保存进度`;
 $('learning-title').textContent=`${profile.name}的学习进度`;$('learning-stage').textContent=(learning.stage||'等待第一次练习').replace('（不对应段位）','');
 $('learning-count').textContent=learning.attempts_count?`已记录 ${learning.attempts_count} 次作答 · 独立答对 ${learning.independent_correct||0} 次`:'先做几道小题，慢慢了解适合你的练习。';
 $('skills').replaceChildren(...(learning.skills||[]).map(s=>{const row=textEl('div','','skill-row');const top=textEl('div','','skill-row-heading');top.append(textEl('strong',s.name),textEl('span',s.stage||'待评估'));row.append(top,textEl('small',s.independent_attempts?`独立作答 ${s.independent_attempts} 次 · 答对 ${s.correct||0} 次`:'独立作答样本不足，继续练习看看'));return row}));
 if($('recommendation-title'))$('recommendation-title').textContent=recommendation?.title||'从基础题开始';
 const skillName=(learning.skills||[]).find(s=>s.id===recommendation?.skill)?.name||recommendation?.skill||'';
 if($('recommendation-reason'))$('recommendation-reason').textContent=recommendation?`${skillName} · 难度 ${recommendation.difficulty}\n${recommendation.reason}`:'做一道题后，推荐会随你的练习记录调整。';
 $('history-title').textContent=`${profile.name}的最近练习`;
 const attempts=(state.recent_attempts||[]).slice(0,10).map(attempt=>{
  if(!attempt.title?.includes('问吃'))return attempt;
  const current=lessons.find(lesson=>lesson.id===attempt.lesson_id);
  return current?.title?.includes('闷吃')?{...attempt,title:current.title}:attempt;
 });
 $('attempts').replaceChildren(...(attempts.length?attempts.map(a=>{const li=textEl('li');const date=new Date(a.created_at);const when=Number.isNaN(date.getTime())?'':date.toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});li.append(textEl('strong',a.title),textEl('span',`${a.correct?'答对了':'再练一练'} · ${a.assisted?'提示后作答':a.attempt_no>1?'再次尝试':'独立作答'}`,a.correct?'history-success':'history-retry'),textEl('small',`${when} · 难度 ${a.difficulty}`));return li}):[textEl('li','第一道题完成后，记录会出现在这里。','empty-history')]));
 const lessonResult=state.mode==='lesson'?state.lesson_result:null;
 const currentFeedback=state.last_human_assessment||state.assessment;
 const a=lessonResult||(state.match?.mode==='human_ai'||state.lesson_playout?currentFeedback:state.assessment), isResult=!!a&&!state.demo_active;
 const lesson=state.mode==='lesson';
 $('assessment').hidden=!isResult||lesson&&!a?.review;$('inline-assessment').hidden=!isResult;
 $('assessment-summary').textContent=a?.summary||'';const explanation=a?.review?.explanation||a?.explanation,explanationText=Array.isArray(explanation)?explanation.join(' '):explanation||'';$('assessment-explanation').textContent=explanationText;
 $('inline-assessment').replaceChildren();
 if(a){
  $('inline-assessment').append(textEl('span',`${a.correct===true?'✓ ':a.correct===false?'再试试 · ':''}${a.summary}`,'inline-assessment-summary'));
  const detail=explanationText;
  if(detail)$('inline-assessment').append(textEl('span',detail,'inline-assessment-detail'));
 }
 $('assessment').className='assessment '+(a?.correct===true?'success':a?.correct===false?'retry':'neutral');
 $('inline-assessment').className='inline-assessment '+(a?.correct===true?'success':a?.correct===false?'retry':'neutral');
 $('hint').hidden=!state.lesson||state.lesson_attempted||state.demo_active;
 $('coach-eyebrow').textContent=state.lesson?.interaction==='choose_answer'?'判断练习 · 提交后核对':state.lesson?.interaction==='select_stones'?'选择练习 · 提交后核对':state.lesson?.sequence?'多手练习 · 对手自动应手':lessonResult?'题目结果 · 继续观察':isResult?'这一手 · 本地自动反馈':'这一题 · 落子后核对答案';
 const progress=state.lesson_progress,selection=['select_stones','choose_answer'].includes(state.lesson?.interaction),completed=state.lesson_result?.correct===true;
 $('lesson-progress').hidden=!progress||state.mode!=='lesson'||state.demo_active;
 $('lesson-progress').textContent=progress?(
  state.lesson_playout
   ? `${completed?'✓ 题目完成':'继续练习'} · ${state.computer_turn?(computerAvailable()?'等待电脑应手':'可手动继续'):(progress.status==='ended'?'续弈已结束':'可以继续下棋')}${progress.ply?' · 已走 '+progress.ply+' 手':''}`
   : selection
    ? `${progress.status==='solved'?'✓ 选择正确':progress.status==='failed'?'本次选择需再想想':'正在选择'}${progress.message?' · '+progress.message:''}`
    : `${progress.status==='solved'?'✓ 变化完成':progress.status==='failed'?'本次变化结束':progress.status==='unlisted'?(a?.review?.source==='katago'?'已复核 · 尚未通关':'变化待复核'):'继续计算'} · 已走 ${progress.ply||0} 手${progress.total_min?' / 至少 '+progress.total_min+' 手':''}${progress.message?' · '+progress.message:''}`
 ) : '';
 renderMoveReview(a);
 renderExplanation(a);
 renderPractice();
 renderLessonSource(state.lesson);
 renderTeachingVideos();
 if(state.lesson_attempted&&!state.lesson_playout&&!state.demo_active){$('turn-pill').querySelector('span').textContent='本题已作答';$('turn-pill').className='turn-pill answered';}
 if(a&&state.message?.includes(a.summary))$('message').hidden=true;
 // In lessons the drawer holds what the board panel does not: the hint before answering and review details.
 if(lesson)$('message').hidden=state.lesson_attempted||state.demo_active||state.message!==(state.lesson?.hint||'先数整块棋的气。');
 $('coach-intro').hidden=lesson;
 $('coach-card').hidden=lesson&&$('hint').hidden&&$('message').hidden&&$('assessment').hidden;
}
// The board panel's explanation card: the reason after a correct answer and the ways to replay
// it once answered; while a demo plays, the current frame with its own next and back buttons.
function renderExplanation(a){
 const demo=!!state.demo_active,narrated=demo&&!!state.demo_explained,step=state.demo_step||0,total=state.demo_total||0,last=step>=total;
 const why=!demo&&a?.correct===true?a.why:'';
 const replay=!demo&&state.mode==='lesson'&&state.lesson_attempted&&!!(state.lesson_explain||state.lesson?.sequence||state.lesson?.interaction==='choose_answer');
 // Judging and selecting problems replay a single frame: the answer, which a correct reason already states.
 const single=!state.lesson?.sequence,main=replay&&!(single&&a?.correct===true),demos=replay&&state.lesson_explain?state.lesson_explain.demos:[];
 $('lesson-why').hidden=!demo&&!why&&!main&&!demos.length;$('lesson-why').classList.toggle('playing',demo);
 $('lesson-why-title').textContent=demo?(total<=1?'参考答案':`${state.demo_title||(narrated?'讲解':'参考解法')} · 第 ${step}/${total} ${narrated?'步':'手'}`):why?a.why_title||'为什么对':state.lesson_explain?'想知道为什么？':'还没想明白？';
 $('lesson-why-text').textContent=demo?(narrated||total<=1?(state.message||'').replace(/^演示(（[^）]*）)?：/,''):''):why||'';$('lesson-why-text').hidden=!$('lesson-why-text').textContent;
 // Replaying is the main step after a miss; after a correct answer it stays secondary to the next problem.
 const lead=replay&&a?.correct!==true;
 $('lesson-why-play').hidden=!main;$('lesson-why-play').textContent=single?'▶ 看参考答案':state.lesson_explain?'▶ 一步一步看讲解':'▶ 看参考解法';$('lesson-why-play').className='lesson-why-play '+(lead?'primary':'secondary');
 $('lesson-why-demos').replaceChildren(...demos.map((title,i)=>{const b=textEl('button','▶ '+title,'secondary');b.type='button';b.onclick=()=>act('solution',{demo:i});return b;}));
 $('lesson-why-controls').hidden=!demo;$('demo-next').hidden=last;$('restore-demo').className=last?'primary':'secondary';$('restore-demo').textContent=last&&total>1?'看完了，返回原题':'返回原局面';
}
function renderMoveReview(assessment){
 const eligible=state.mode==='lesson'&&state.lesson?.sequence&&state.lesson_progress?.status==='unlisted'&&state.lesson_attempted&&!state.demo_active;
 $('review-move').hidden=!eligible;$('review-move').disabled=busy;
 const review=assessment?.review;$('move-review-detail').hidden=!review||state.demo_active;
 $('move-review-source').textContent=review?({rules:'实际提子核对',author:'作者答案复核',deferred:'已保留这手，可以继续下',katago:'KataGo 局部复核',unavailable:'复核暂不可用'}[review.source]||'走法复核'):'';
 const coord=move=>Number.isInteger(move?.x)&&Number.isInteger(move?.y)&&move.x>=0&&move.y>=0&&move.x<(state.size||9)&&move.y<(state.size||9)?`${cols[move.x]}${(state.size||9)-move.y}`:null;
 const pv=(Array.isArray(review?.pv)?review.pv:[]).slice(0,12).map((move,i)=>{const point=coord(move);if(!point)return null;const color=move.color===1||move.color==='B'?'黑':move.color===2||move.color==='W'?'白':'';return `${i+1}. ${color}${point}`;}).filter(Boolean);
 $('move-review-line').textContent=[coord(review?.reference_move)?`参考点：${coord(review.reference_move)}`:'',pv.length?`${review.source==='author'?'作者反驳':'引擎试算'}${review.pv.length>12?'（前12手）':''}：${pv.join(' → ')}`:''].filter(Boolean).join('\n');
 $('move-review-note').textContent=review?.source==='katago'?'引擎复核供参考，不等于本题已过关。':review?.source==='unavailable'?'可重新复核，也可查看参考解法或重练。':'';
 if(eligible)$('assessment').hidden=false;
}
function renderActionStatus(){
 if(inspection||pendingInspectionHelp.has(inspectionHelpKey(state)))renderInspectionText();
 const reviewing=busy&&state?.mode==='lesson'&&busyAction==='review_move',submitting=busy&&['submit_selection','submit_answer'].includes(busyAction),thinking=busy&&(busyAction==='ai_move'||busyAction==='play'&&actionRequest?.reply&&computerAvailable()&&(state.match?.mode==='human_ai'||state.mode==='lesson'));
 const scoring=busy&&busyAction==='count_score';
 const thinkingText=state.mode==='lesson'?'陪练思考中…':actionRequest?.note||'电脑思考中…';
 $('board-action-status').hidden=!reviewing&&!submitting&&!thinking&&!scoring&&!writeRecovery;
 $('board-action-status').textContent=writeRecovery?'正在确认上次操作是否已保存…':scoring?'AI 正在核对死子和地盘…':thinking?thinkingText:reviewing?'正在重新复核…':submitting?'正在核对选择…':'';
 if(thinking&&state.mode!=='lesson'){$('ai-move').hidden=false;$('ai-move').disabled=true;$('ai-move').textContent=thinkingText;}
 $('review-move').disabled=busy;$('review-move').textContent=reviewing&&busyAction==='review_move'?'正在复核…':'重新复核';
 if(reviewing){$('inline-assessment').hidden=true;$('turn-pill').querySelector('span').textContent='正在复核…';}
 if(typeof renderNextAction==='function')renderNextAction();
}
// The turn label, the teacher card and the reply button already say what to do next.
// This card is only for a computer game whose opponent cannot answer.
function renderNextAction(){
 const card=$('next-action-card');
 if(!card||!state)return;
 const stuck=!sandbox&&!state.demo_active&&!state.ended&&state.match?.mode==='human_ai'&&state.computer_turn&&!busy&&!computerAvailable();
 card.hidden=!stuck;
 if(stuck){$('next-action-title').textContent='电脑陪练暂时不可用';$('next-action-help').textContent='棋局已经保留。可以稍后再试，或先悔棋、停在这里。';}
}
function lessonPath(lesson){
 if(lesson?.study_path)return lesson.study_path;
 const source=lesson?.source||{},book=['book','licensed'].includes(source.kind)&&source.title;
 return {id:book?source.title:'basics',title:book||'基础配套练习',rank:source.kind==='licensed'?99:book?10:20,role:source.kind==='licensed'?'extra':book?'main':'supplement',chapter:lesson?.concept||({3:'基础',4:'进阶',5:'挑战'})[lesson?.difficulty]||'基础',chapter_rank:lesson?.difficulty||0,number:Number(String(source.problem||lesson?.id||'').match(/(\d+)\D*$/)?.[1]||0)};
}
function sequentialCollection(lesson){if(!lesson)return null;const p=lessonPath(lesson);return [p.role==='extra'?'licensed':'book',p.title];}
const CONCEPT_NAMES={double_atari:'双打吃',ladder:'征吃',snapback:'倒扑',connection_trap:'接不归',edge_chase:'边线追吃',atari:'打吃',net:'枷吃',gate:'门吃',hug:'抱吃',wedge:'挖吃'};
function sequentialChapter(lesson){if(!lesson)return null;const p=lessonPath(lesson);return (p.role==='supplement'?'配套巩固 · ':'')+(CONCEPT_NAMES[p.chapter]||p.chapter||'练习');}
function compareStudyLessons(a,b){const x=lessonPath(a),y=lessonPath(b);return x.rank-y.rank||(x.role==='extra'&&y.role==='extra'?x.chapter_rank-y.chapter_rank:0)||(x.role==='supplement')-(y.role==='supplement')||x.number-y.number||a.id.localeCompare(b.id,undefined,{numeric:true});}
function courseGroups(){
 const groups=new Map();for(const l of lessons){const p=lessonPath(l);if(!groups.has(p.id))groups.set(p.id,{id:p.id,title:p.title,rank:p.rank,items:[]});groups.get(p.id).items.push(l);}
 return [...groups.values()].sort((a,b)=>a.rank-b.rank||a.title.localeCompare(b.title,'zh'));
}
function supplementaryRepresentatives(items){
 const seen=new Set();return [...items].sort((a,b)=>(a.variant||0)-(b.variant||0)||a.id.localeCompare(b.id,undefined,{numeric:true})).filter(l=>{if(lessonPath(l).role!=='supplement')return true;const family=lessonFamily(l);if(seen.has(family))return false;seen.add(family);return true;});
}
function chapterDirectory(){
 if(chapterDirectoryCache?.lessons===lessons)return chapterDirectoryCache;
 const byId=new Map(lessons.map(l=>[l.id,l])),byChapter=new Map();
 const books=courseGroups().map(book=>{const chapters=new Map();for(const l of supplementaryRepresentatives(book.items)){const name=sequentialChapter(l),p=lessonPath(l);if(!chapters.has(name))chapters.set(name,{name,items:[],rank:p.chapter_rank||0,supplement:p.role==='supplement',foundation:p.role==='foundation'});chapters.get(name).items.push(l);}
 const ordered=[...chapters.values()].map(c=>({...c,book:book.id,key:JSON.stringify([book.id,c.name]),items:c.items.sort(compareStudyLessons)})).sort((a,b)=>a.supplement-b.supplement||a.rank-b.rank||a.name.localeCompare(b.name,'zh'));
 for(const chapter of ordered)byChapter.set(chapter.key,chapter);
 return {id:book.id,title:book.title,rank:book.rank,chapters:ordered};});
 chapterDirectoryCache={lessons,books,byId,byChapter,navigation:new Map()};return chapterDirectoryCache;
}
function bookChapters(){return chapterDirectory().books;}
function currentChapterNavigation(){
 if(!state?.lesson||state.mode!=='lesson')return null;
 const directory=chapterDirectory(),id=state.lesson.id;
 if(directory.navigation.has(id))return directory.navigation.get(id);
 const current=directory.byId.get(id)||state.lesson,p=lessonPath(current),key=JSON.stringify([p.id,sequentialChapter(current)]),chapter=directory.byChapter.get(key);
 if(!chapter)return null;
 // A previously selected rotation remains reachable without reintroducing every duplicate.
 const items=chapter.items.some(l=>l.id===id)?chapter.items:[...chapter.items,current].sort(compareStudyLessons);
 const index=items.findIndex(l=>l.id===id),navigation={key,name:chapter.name,items,index};
 directory.navigation.set(id,navigation);return navigation;
}
// 题号：书题用原书题号；配套巩固没有统一题号，按章内顺序数。
function questionNumber(lesson,index){const p=lessonPath(lesson);return p.role!=='supplement'&&p.number>0?p.number:index+1;}
function chapterQuestionLabel(lesson,index){return `第 ${questionNumber(lesson,index)} 题`;}
function completedLessons(){const ids=state?.completed_lesson_ids;if(completedCache.ids!==ids)completedCache={ids,set:new Set(Array.isArray(ids)?ids:[])};return completedCache.set;}
function bookShortTitle(title){const m=String(title||'').match(/^(.+?)专项训练[（(]从?(.+?)[)）]$/);return m?`${m[1]} · ${m[2]}`:String(title||'');}
function chapterDisplayName(chapter){return chapter.name.replace(/^配套巩固 · /,'');}
function chapterProgress(chapter,done){let count=0;for(const l of chapter.items)if(done.has(l.id))count++;return {count,total:chapter.items.length};}
function chapterRange(chapter){
 if(chapter.supplement)return `${chapter.items.length} 题`;
 const numbers=chapter.items.map(l=>lessonPath(l).number).filter(n=>n>0);
 if(!numbers.length)return `${chapter.items.length} 题`;
 const first=Math.min(...numbers),last=Math.max(...numbers);return first===last?`第 ${first} 题`:`第 ${first}–${last} 题`;
}
function currentDirectoryLesson(){return state?.mode==='lesson'&&state.lesson?chapterDirectory().byId.get(state.lesson.id)||state.lesson:null;}
// 默认打开：正在练的那一章；不在这本书里时，打开第一个还有题没做对的主线章节。
function defaultChapterKey(book,done){
 const current=currentDirectoryLesson(),p=current?lessonPath(current):null;
 if(p&&p.id===book.id){const key=JSON.stringify([book.id,sequentialChapter(current)]);if(book.chapters.some(c=>c.key===key))return key;}
 const main=book.chapters.filter(c=>!c.supplement&&!c.foundation),pool=main.length?main:book.chapters;
 return (pool.find(c=>c.items.some(l=>!done.has(l.id)))||pool[0])?.key||null;
}
function questionButtons(items,{currentId,done,disabled,pick}){
 return items.map((lesson,i)=>{
  const solved=done.has(lesson.id),button=textEl('button',String(questionNumber(lesson,i)));
  button.type='button';button.dataset.lessonId=lesson.id;button.disabled=disabled;
  if(solved)button.classList.add('is-done');
  button.setAttribute('aria-label',`${chapterQuestionLabel(lesson,i)}${solved?'，已做对':''}`);
  if(lesson.id===currentId)button.setAttribute('aria-current','true');
  button.onclick=()=>pick(lesson.id);return button;
 });
}
function selectChapterQuestion(id){
 if(!state||!canNavigatePractice()||state.demo_active||!chapterDirectory().byId.has(id))return;
 chapterNavigationOpen=false;chapterBrowseKey=null;
 const panel=$('chapter-question-panel');
 if(panel.open)panel.close();
 chooseLesson(id);
}
// 上一题、下一题只在本章里走；跨章节从选题面板里挑。
function moveChapterQuestion(offset){
 const navigation=currentChapterNavigation(),lesson=navigation?.items[navigation.index+offset];
 if(lesson)selectChapterQuestion(lesson.id);
}
function toggleChapterQuestions(){
 if(!currentChapterNavigation()||!canNavigatePractice()||state.demo_active)return;
 chapterNavigationOpen=!chapterNavigationOpen;chapterBrowseKey=null;
 $('chapter-question-panel').dataset.page='questions';renderChapterNavigation();
}
function pickerPage(page){
 const panel=$('chapter-question-panel');
 if(page==='books')panel.dataset.from=panel.dataset.page;
 panel.dataset.page=page;
 $('picker-back').hidden=page==='questions';
 $('picker-title').textContent={books:'学习路线',chapters:'选章节',questions:'选题号'}[page];
 $('picker-book').hidden=page==='books'||chapterDirectory().books.length<2;
 $('picker-chapter').hidden=page!=='questions';
 $('chapter-book-tabs').hidden=page!=='books';
 if($('learning-road')){$('learning-road').hidden=page!=='books';$('picker-books-label').hidden=page!=='books';}
 $('chapter-list').hidden=page!=='chapters';
 $('picker-intro').hidden=page!=='chapters'||!$('picker-intro').dataset.gap;
 $('picker-questions').hidden=page!=='questions';
 panel.scrollTop=0;
 $('picker-title').focus?.({preventScroll:true});
 const current=page==='questions'?'[aria-current]':'[aria-pressed="true"]';
 const list=page==='questions'?'chapter-question-grid':page==='books'?'chapter-book-tabs':'chapter-list';
 $(list).querySelector?.(current)?.scrollIntoView({block:'nearest'});
}
function browseChapter(key,reveal=true){
 if(!chapterDirectory().byChapter.has(key)||!canNavigatePractice()||state.demo_active)return;
 chapterNavigationOpen=true;chapterBrowseKey=key;
 $('chapter-question-panel').dataset.page=reveal?'questions':'chapters';
 chapterPanelSignature=null;renderChapterNavigation();
}
function browseBook(id){const book=chapterDirectory().books.find(b=>b.id===id);if(book)browseChapter(defaultChapterKey(book,completedLessons()),false);}
// 学习路线：从数气一直走到高难度死活。每一站由题库现有章节组成，不另存进度。
const ROAD_LEVELS={基础:['死活入门','学做活、杀棋和对杀，一次算三到五手'],进阶:['死活进阶','变化更长，开始遇到打劫和双活'],挑战:['深度计算','先找对手最强的应手，再往下算']};
const THEME_NOTES={
 吃子:'吃子先数气，再看出路。能跑的方向只剩一个时，就堵那一边。',
 做活:'两只分开的眼才能活。先把地方变大，再占住能分成两只眼的点。',
 杀棋:'先从外面缩小眼位，再点进要点。对方最想下的地方，常常就是你该下的地方。',
 对杀:'两块棋互相包围时，比谁的气多。先紧外面的气，共用的气最后再紧。有眼的一方常常占便宜。',
 双活:'两边都没有两只眼，可谁先动手谁吃亏，这样双方都算活。',
 打劫:'两边轮流提同一颗子，提完不能马上提回去，要先在别处走一手。净活净杀都不行时，再考虑打劫。',
 综合攻防:'先找两边都想下的点，再比较下完以后谁更舒服。',
};
const chapterTheme=name=>THEME_NOTES[String(name||'').split(' · ')[1]]||'';
function learningStages(){
 const books=chapterDirectory().books,stages=[];
 const add=(name,goal,chapters)=>{if(chapters.length)stages.push({name,goal,chapters});};
 const all=books.flatMap(book=>book.chapters);
 add('入门','认识气，学会提子、连接、双打吃和征吃',all.filter(c=>c.foundation));
 for(const book of books)if(book.id!=='gogameguru')add(bookShortTitle(book.title),'按教材原题顺序练',book.chapters.filter(c=>!c.foundation&&!c.supplement));
 add('基本手筋','一手吃住对方：枷吃、倒扑、接不归',all.filter(c=>c.supplement));
 const levels=books.find(book=>book.id==='gogameguru')?.chapters||[];
 for(const [level,[name,goal]] of Object.entries(ROAD_LEVELS))add(name,goal,levels.filter(c=>c.name.split(' · ')[0]===level));
 return stages;
}
function renderLearningRoad(currentKey,done,disabled){
 $('learning-road').replaceChildren(...learningStages().map((stage,index)=>{
  let count=0,total=0;for(const chapter of stage.chapters){const p=chapterProgress(chapter,done);count+=p.count;total+=p.total;}
  const here=stage.chapters.some(c=>c.key===currentKey),item=document.createElement('li'),button=document.createElement('button'),body=document.createElement('span');
  const target=here?currentKey:(stage.chapters.find(c=>c.items.some(l=>!done.has(l.id)))||stage.chapters[0]).key;
  button.type='button';button.disabled=disabled;
  if(here)button.setAttribute('aria-current','step');
  button.style?.setProperty('--solved',`${total?100*count/total:0}%`);
  body.className='road-body';body.append(textEl('b',stage.name),textEl('small',stage.goal));
  button.append(textEl('i',count===total?'✓':String(index+1)),body,textEl('span',`${count}/${total}`,'road-count'));
  button.onclick=()=>browseChapter(target);item.append(button);return item;
 }));
}
function foundationPanel(book,{currentKey,done,disabled}){
 const stages=book.chapters.filter(chapter=>chapter.foundation);
 if(!stages.length)return [];
 const panel=document.createElement('section'),grid=document.createElement('div');
 panel.className='foundation-panel';grid.className='foundation-grid';
 const items=stages.flatMap(stage=>stage.items);
 panel.append(textEl('strong','基础闯关'),textEl('span',`做对 ${items.filter(item=>done.has(item.id)).length}/${items.length} 题`),grid);
 for(const stage of stages){
  const {count,total}=chapterProgress(stage,done),button=document.createElement('button');
  button.type='button';button.disabled=disabled;button.dataset.stage=String(stage.rank);
  button.setAttribute('aria-pressed',String(stage.key===currentKey));
  button.append(textEl('small',stage.rank||'热身'),textEl('b',stage.name),textEl('span',count===total?'✓':`${count}/${total}`));
  button.onclick=()=>browseChapter(stage.key);grid.append(button);
 }
 return [panel,textEl('span','教材原题','chapter-list-label')];
}
function nextFoundationStage(lesson,done){
 const path=lesson?.study_path;
 if(path?.role!=='foundation')return null;
 const book=chapterDirectory().books.find(book=>book.id===path.id);
 const stage=book?.chapters.find(chapter=>chapter.foundation&&chapter.rank>path.chapter_rank)||book?.chapters.find(chapter=>!chapter.supplement&&!chapter.foundation);
 return stage&&(stage.items.find(item=>!done.has(item.id))||stage.items[0]);
}
function renderPracticeNext(navigation,disabled){
 const progress=state.practice_progress||{},review=state.practice_mode==='review';
 const answered=state.mode==='lesson'&&state.lesson_attempted&&!state.demo_active&&!sandbox;
 const solved=answered&&state.assessment?.correct===true;
 const adjacent=navigation?.items[navigation.index+1];
 const target=state.practice_mode==='recommended'&&state.learning?.recommendation!==undefined?state.learning.recommendation?.id:progress.next_id;
 const resume=answered&&target&&target!==state.lesson?.id;
 const jump=answered&&!review&&nextFoundationStage(state.lesson,completedLessons());
 const atEnd=navigation&&!adjacent&&resume;
 const next=$('chapter-next'),alternative=$('next-result'),stage=$('next-stage');
 let label='下一题';
 if(atEnd){
  const destination=chapterDirectory().byId.get(target);
  if(review)label='继续复习';
  else if(jump?.id===target)label=jump.study_path.role==='main'?'回教材':'下一关';
  else if(navigation.items.some(item=>item.id===target))label='补练';
  else if(destination?.study_path?.role==='main'&&state.lesson.study_path?.role==='foundation')label='回教材';
  else if(state.practice_mode==='sequential'&&destination?.study_path?.role==='main')label=progress.next_book_title?'下一册':'下一章';
  else label='接着练';
 }
 next.textContent=label+' →';
 next.setAttribute('aria-label',atEnd?label:'本章下一题');
 next.disabled=disabled||!adjacent&&!atEnd;
 next.className=solved?'primary':'secondary';
 next.onclick=atEnd?()=>act('next_lesson'):()=>moveChapterQuestion(1);
 stage.hidden=!solved||!jump||jump.id===target&&!!atEnd;
 stage.disabled=disabled;
 stage.textContent=jump?(jump.study_path.role==='main'?'回教材':`跳到${jump.study_path.chapter}`):'';
 stage.onclick=jump?()=>chooseLesson(jump.id):null;
 alternative.hidden=!resume||!!atEnd||target===adjacent?.id||!stage.hidden&&jump.id===target;
 alternative.disabled=disabled;
 alternative.className=navigation?'secondary':'primary';
 alternative.textContent=review?'继续复习':state.practice_mode==='sequential'?'去补练':'练推荐题';
}
function renderChapterNavigation(){
 const navigation=currentChapterNavigation(),panel=$('chapter-question-panel'),grid=$('chapter-question-grid'),directory=chapterDirectory();
 $('chapter-navigation').hidden=!navigation;
 const {key,name,items,index}=navigation||{key:null,name:'',items:[],index:-1},disabled=!state||!canNavigatePractice()||state.demo_active;
 $('pick-question').disabled=disabled;
 $('pick-question').setAttribute('aria-haspopup',navigation?'dialog':'false');
 if(chapterNavigationKey!==key){chapterNavigationOpen=false;chapterNavigationKey=key;chapterBrowseKey=null;}
 if(disabled||!navigation&&!directory.byChapter.has(chapterBrowseKey))chapterNavigationOpen=false;
 $('chapter-navigation-name').textContent=name;
 $('chapter-current-question').textContent=navigation?chapterQuestionLabel(items[index],index):'';
 $('chapter-question-position').textContent=`${index+1} / ${items.length} · 选题`;
 $('chapter-previous').disabled=disabled||index===0;
 renderPracticeNext(navigation,disabled);
 $('chapter-question-toggle').disabled=disabled;$('chapter-question-toggle').setAttribute('aria-expanded',String(chapterNavigationOpen));
 panel.hidden=!chapterNavigationOpen;
 if(!chapterNavigationOpen){
  $('picker-video').onclick=null;
  $('picker-intro').open=false;
  if(panel.open)panel.close();
  if(chapterGridItems){for(const id of ['chapter-book-tabs','chapter-list','chapter-question-grid'])$(id).replaceChildren();}
  chapterPanelSignature=null;chapterGridItems=null;return;
 }
 const done=completedLessons(),browseKey=directory.byChapter.has(chapterBrowseKey)?chapterBrowseKey:key,currentId=state.lesson?.id;
 const signature=JSON.stringify([browseKey,currentId,state.profile?.id,[...done],items.length]);
 if(chapterPanelSignature===signature&&chapterGridItems&&directory===chapterGridItems.directory)return;
 const browsing=browseKey===key?{...directory.byChapter.get(key),items}:directory.byChapter.get(browseKey),book=directory.books.find(b=>b.id===browsing.book);
 // 选书：只有一本书时不显示。
 const tabs=$('chapter-book-tabs');
 tabs.replaceChildren(...directory.books.map(b=>{const button=textEl('button',bookShortTitle(b.title));button.type='button';button.setAttribute('aria-pressed',String(b.id===book.id));button.onclick=()=>browseBook(b.id);return button;}));
 if($('learning-road'))renderLearningRoad(key,done,disabled);
 // 选章节：每章一个按钮，带“做对几题 / 共几题”；正在练的章节有标记。
 const chips=$('chapter-list'),chip=chapter=>{const {count,total}=chapterProgress(chapter,done),button=document.createElement('button');button.type='button';button.className='chapter-chip';
  if(chapter.key===key)button.classList.add('is-current');if(total&&count===total)button.classList.add('is-done');
  button.setAttribute('aria-pressed',String(chapter.key===browseKey));button.setAttribute('aria-label',`${chapterDisplayName(chapter)}，做对 ${count} / ${total} 题${chapter.key===key?'，正在练':''}`);
  button.append(textEl('span',chapterDisplayName(chapter),'chapter-chip-name'),textEl('span',`${count}/${total}`,'chapter-chip-count'));button.onclick=()=>browseChapter(chapter.key);return button;};
 const main=book.chapters.filter(c=>!c.supplement&&!c.foundation),extra=book.chapters.filter(c=>c.supplement);
 const foundation=foundationPanel(book,{currentKey:browseKey,done,disabled});
 $('picker-foundation').hidden=!foundation.length||browsing.foundation;
 $('picker-foundation').onclick=()=>{pickerPage('chapters');panel.scrollTop=0;};
 renderPickerVideos(book,browsing);
 chips.replaceChildren(...foundation,...main.map(chip),...(extra.length?[textEl('span','配套巩固','chapter-list-label'),...extra.map(chip)]:[]));
 const {count,total}=chapterProgress(browsing,done);
 $('picker-book-name').textContent=bookShortTitle(book.title);
 $('picker-chapter-name').textContent=(browsing.foundation?'基础 · ':'')+chapterDisplayName(browsing);
 $('chapter-browse-title').textContent=`${chapterRange(browsing)} · 做对 ${count} / ${total}`;
 if($('chapter-essence')){$('chapter-essence').textContent=chapterTheme(browsing.name);$('chapter-essence').hidden=!chapterTheme(browsing.name);}
 const first=browsing.items.findIndex(item=>!done.has(item.id)),next=first<0?0:first;
 $('picker-next').textContent=`${first<0?'再练':browsing.items[next].id===currentId?'继续练':'接着练'}第 ${questionNumber(browsing.items[next],next)} 题 →`;
 $('picker-next').onclick=()=>selectChapterQuestion(browsing.items[next].id);
 grid.replaceChildren(...questionButtons(browsing.items,{currentId,done,disabled,pick:selectChapterQuestion}));
 chapterGridItems={directory,items:browsing.items};chapterPanelSignature=signature;
 if(!panel.open){panel.showModal?.();document.body?.classList.add('drawer-open');}
 pickerPage(panel.dataset.page||'questions');
}
function renderPractice(){
 const mode=state.practice_mode||'recommended',p=state.practice_progress||{};
 renderChapterNavigation();renderLibrary();
 $('practice-mode').value=mode;$('practice-mode').disabled=!canNavigatePractice()||state.demo_active;
 const sequential=mode==='sequential',review=mode==='review',empty=(review&&p.review_count===0)||(sequential&&p.remaining===0)||(p.path_title==='三书主线'&&p.main_path_complete===true)||(!review&&p.study_path&&p.next_id===null);
 $('practice-progress').textContent=p.path_title==='基础闯关'?`基础闯关 · 做对 ${p.completed}/${p.total} 题`:p.path_title==='学习路线'&&!sequential&&!review?`学习路线 · ${p.chapter||''} · 做对 ${p.completed}/${p.total} 题`:sequential?`已通过 ${p.completed||0} / ${p.total||lessons.length} 关${p.current_index?' · 当前第 '+p.current_index+' 关':''}`:review?`待复习 ${p.review_count||0} 题`:'按教材主线和你的学习记录安排';
 const progress=$('practice-progress');
 const total=p.total||lessons.length;
 if(total&&(sequential||p.path_title==='基础闯关'||p.path_title==='学习路线'))progress.style.setProperty('--solved',`${Math.min(100,100*(p.completed||0)/total)}%`);
 else progress.style.removeProperty('--solved');
 if($('next-practice-eyebrow'))$('next-practice-eyebrow').textContent=sequential?'顺序练习':review?'错题复习':'适合你的下一题';
 if($('recommendation-title')&&$('recommendation-reason')){
  if(sequential){$('recommendation-title').textContent=p.remaining===0?'这一轮已全部通过':`继续第 ${p.next_index||1} 关`;$('recommendation-reason').textContent=(p.book_title?[p.book_title,p.chapter].filter(Boolean).join(' · ')+(p.path_title==='自选拓展'?'。继续当前选做题集，不影响教材成绩。':'。按原书题号继续，完成后进入下一本教材。'):'按手筋入门到10级、手筋10级到5级、死活入门到10级的顺序练习。基础巩固和 Go Game Guru 可在题库选做。')+'看过解答再做对也能过关，但不增加独立答题积分。';}
  if(p.path_title==='基础闯关'){$('recommendation-title').textContent='基础闯关 · '+p.chapter;$('recommendation-reason').textContent='每关有 5 道原创题。做对后可以直接去下一关，跳过的题留着以后练。';}
  if(p.path_title==='学习路线'){$('recommendation-title').textContent=p.next_id?'学习路线 · '+(p.next_chapter||p.chapter):'整条学习路线都做完了';$('recommendation-reason').textContent=p.next_id?(state.learning?.recommendation?.reason||'接着往下练。'):'可以从选题里重练，或切换到错题复习。';}
  if(p.path_title==='三书主线'&&p.main_path_complete&&mode!=='review'){$('recommendation-title').textContent='三本教材已完成';$('recommendation-reason').textContent='可以从题库自选配套巩固或最后的 Go Game Guru 拓展题。';}
  if(p.path_title==='自选拓展'&&p.next_id===null&&mode!=='review'){$('recommendation-title').textContent='这套拓展题已完成';$('recommendation-reason').textContent='可以回到题库选择教材或配套巩固。';}
  if(review){$('recommendation-title').textContent=empty?'暂时没有待复习题':'再练一次，弄懂它';$('recommendation-reason').textContent=empty?'可以切换智能推荐，或去题库挑题。':'重练还没做对的题；未收录的变化也留在这里，做对后移出。';}
 }
 if($('next-lesson')){$('next-lesson').textContent=sequential?'继续练习 →':review?'开始复习 →':'开始推荐练习 →';$('next-lesson').disabled=!canNavigatePractice()||empty||state.demo_active;}
}
function lessonFamily(l){return l.base_id||l.family_id||(l.variant!==undefined?l.id.replace(/-\d+$/,''):l.id)}
function sourceText(source){if(typeof source==='string')return source;if(!source)return '内置练习';return [source.title||source.book||source.name,source.page?'第 '+source.page+' 页':'',source.problem||source.problem_number||source.number?'题号 '+(source.problem||source.problem_number||source.number):'',source.kind==='licensed'&&source.author?'作者：'+source.author:'',source.kind==='licensed'?'':source.note].filter(Boolean).join(' · ')||'内置练习'}
function lessonSource(l){return `${l.size||9} 路 · ${sourceText(l.source)} · ${l.variant>1?'旋转 / 镜像变式 '+l.variant:l.variant===1?'原始局面':l.sequence?'多手局面':'基础局面'}`}
function renderLessonSource(lesson){
 const line=$('lesson-source');line.hidden=!lesson;line.replaceChildren();if(!lesson)return;line.append(document.createTextNode(lessonSource(lesson)));
 if(lesson.source?.kind!=='licensed')return;
 const addLink=(label,url)=>{const link=textEl('a',label);link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';line.append(document.createTextNode(' · '),link);};
 addLink('CC BY-NC-SA 4.0','https://creativecommons.org/licenses/by-nc-sa/4.0/');
 try{const url=new URL(lesson.source.url);if(url.protocol==='https:'&&!url.username&&!url.password)addLink('原题',url.href);}catch{}
}
// 题库：先选书，再看章节（每章有进度），点开章节直接点题号。
function chooseLesson(id){
 if(!state||!canNavigatePractice()||state.demo_active||!chapterDirectory().byId.has(id))return;
 if(state.mode==='lesson'&&state.lesson?.id===id){if(sandbox?.free)selectMode('lesson');showView('board',{focus:true});return;}
 clearInspection();act('lesson',{id});
}
function selectLibraryBook(id){if(id===libraryBookId)return;libraryBookId=id;renderLibrary();}
function bookNote(book){
 const items=book.chapters.filter(c=>!c.supplement&&!c.foundation).flatMap(c=>c.items),numbers=items.map(l=>lessonPath(l).number).filter(n=>n>0),first=numbers.length?Math.min(...numbers):null,last=numbers.length?Math.max(...numbers):null;
 if(book.id==='gogameguru')return 'Go Game Guru 的公开每周围棋题，由 David Ormerod 与职业棋手 An Younggil 编写。作为三本教材之后的选做补充，原题保留作者与许可。';
 if(!items.length)return '本组为配套巩固，按知识点选做；有对应教材时，以书题作为学习主线。';
 if(first===null)return '按章节顺序练习。';
 if(book.id==='beginner-tesuji')return `当前已收录第${first}–${last}题${first>1?`，前${first-1}题尚未入库`:''}。${first===241?'题面从原书第 45 页开始。点「换章节」可看闷吃前的视频预习。':'按原书题号练习。'}`;
 if(book.id==='intermediate-tesuji')return `前后部分已合并，按第${first}–${last}题接续${first<=421&&last>=421&&!numbers.includes(421)?'；第421题因原图答案不清暂未收录':''}。`;
 return `当前已收录第${first}–${last}题，按原书章节和题号练习。`;
}
function libraryChapterRow(chapter,{currentKey,done,disabled}){
 const {count,total}=chapterProgress(chapter,done),section=document.createElement('section'),head=document.createElement('button');
 section.className='library-chapter';if(chapter.key===currentKey)section.classList.add('is-current');if(total&&count===total)section.classList.add('is-done');
 head.type='button';head.className='library-chapter-head';head.disabled=disabled;head.setAttribute('aria-haspopup','dialog');head.onclick=()=>browseChapter(chapter.key);
 const bar=document.createElement('i');bar.className='library-progress';bar.style.setProperty('--done',String(total?count/total:0));
 head.append(textEl('strong',chapterDisplayName(chapter),'library-chapter-name'),textEl('span',chapterRange(chapter),'library-chapter-range'),textEl('span',`${chapter.key===currentKey?'正在练 · ':''}做对 ${count} / ${total}`,'library-chapter-count'),bar);
 section.append(head);
 return section;
}
function renderLibrary(){
 const directory=chapterDirectory(),books=directory.books,done=completedLessons(),current=currentDirectoryLesson(),currentPath=current?lessonPath(current):null;
 if(!books.some(b=>b.id===libraryBookId)){libraryBookId=(books.find(b=>b.id===currentPath?.id)||books.find(b=>b.rank===1)||books[0])?.id||null;}
 const disabled=!state||!canNavigatePractice()||!!state.demo_active,signature=JSON.stringify([libraryBookId,current?.id||null,disabled,state?.profile?.id,[...done]]);
 if(librarySignature?.directory===directory&&librarySignature.text===signature)return;
 librarySignature={directory,text:signature};
 const list=$('library-books');
 list.replaceChildren(...books.map(book=>{
  const main=book.chapters.filter(c=>!c.supplement&&!c.foundation),counted=main.length?main:book.chapters;let count=0,total=0;for(const c of counted){const p=chapterProgress(c,done);count+=p.count;total+=p.total;}
  const button=document.createElement('button'),bar=document.createElement('i');button.type='button';button.className='library-book';button.setAttribute('aria-pressed',String(book.id===libraryBookId));button.onclick=()=>selectLibraryBook(book.id);
  bar.className='library-progress';bar.style.setProperty('--done',String(total?count/total:0));
  button.append(textEl('strong',bookShortTitle(book.title)),textEl('span',`做对 ${count} / ${total} 题 · ${counted.length} 章`),bar);return button;
 }));
 list.hidden=!books.length;
 const book=books.find(b=>b.id===libraryBookId),chapters=$('library-chapters'),supplements=$('library-supplements');
 if(!book){$('book-study-note').textContent='题库还没有载入。';chapters.replaceChildren();$('library-supplement-chapters').replaceChildren();supplements.hidden=true;return;}
 $('book-study-note').textContent=bookNote(book);
 const currentKey=current&&currentPath.id===book.id?JSON.stringify([book.id,sequentialChapter(current)]):null;
 const options={currentKey,done,disabled},main=book.chapters.filter(c=>!c.supplement&&!c.foundation),extra=book.chapters.filter(c=>c.supplement);
 const groups=main.length?[main,extra]:[extra,[]];
 chapters.replaceChildren(...foundationPanel(book,options),...groups[0].map(c=>libraryChapterRow(c,options)));
 $('library-supplement-chapters').replaceChildren(...groups[1].map(c=>libraryChapterRow(c,options)));
 supplements.hidden=!groups[1].length;if(groups[1].some(c=>c.key===currentKey))supplements.open=true;
 $('library-supplement-count').textContent=`${groups[1].length} 组`;
}
let boardFocusKey=null, boardFocusFull=false;
function lessonBoardBounds(s){
 const size=s.size||9;
 if(s.mode!=='lesson'||!s.lesson||size!==19)return null;
 const points=[],add=(x,y)=>{if(Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<size&&y<size)points.push([x,y]);};
 for(const board of [s.initial_board,s.board])if(Array.isArray(board))for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(board[y]?.[x])add(x,y);
 for(const p of s.lesson.stones||[])add(p.x,p.y);
 const bounds=s.lesson.focus_bounds||s.focus_bounds;
 if(bounds&&[bounds.min_x,bounds.min_y,bounds.max_x,bounds.max_y].every(Number.isInteger)&&bounds.min_x<=bounds.max_x&&bounds.min_y<=bounds.max_y){add(bounds.min_x,bounds.min_y);add(bounds.max_x,bounds.max_y);}
 for(const p of [...(s.moves||[]),...(s.marks||[])])if(!p.pass)add(p.x,p.y);
 if(!points.length)return null;
 const padded=axis=>{let lo=Math.max(0,Math.min(...points.map(p=>p[axis]))-2),hi=Math.min(size-1,Math.max(...points.map(p=>p[axis]))+2);const missing=Math.max(0,9-(hi-lo+1));lo=Math.max(0,lo-Math.floor(missing/2));hi=Math.min(size-1,lo+Math.max(9,hi-lo+1)-1);lo=Math.max(0,Math.min(lo,hi-8));return [lo,hi]};
 const [minX,maxX]=padded(0),[minY,maxY]=padded(1);
 if(Math.max(maxX-minX,maxY-minY)>=size-1)return null;
 return {minX,maxX,minY,maxY};
}
function renderBoard(preview=null){
 let view=preview?.view||(typeof boardView==='function'?boardView():state);
 if(!preview&&!inspection&&!pendingMove&&!actionRequest?.move){
  const latest=typeof moveLessons==='function'?moveLessons().at(-1):null;
  const coach=typeof sandbox!=='undefined'&&sandbox?null:view.lesson_coach;
  const marks=latest?.marks||coach?.marks;
  if(marks?.length){
   const eyes=coach?.marks?.filter(mark=>mark.label?.startsWith('眼'))||[];
   view={...view,marks:[...eyes,...marks,...(view.marks||[])],teaching:true};
  }
 }
 const root=preview?.root||(preview?.inline?$('board'):preview?$('teacher-board'):$('board')),size=view.size||9;
 const prefix=preview?.prefix||(preview?.root?'drill-':preview?.inline?'inline-teacher-':preview?'teacher-':'');
 const score=!preview&&!(typeof sandbox!=='undefined'&&sandbox)&&view.mode==='free'?(view.match?.result?.score||view.match?.score_proposal):null;
 let focused=false,bounds=null,optimisticMove=null;
 if(preview){
  bounds=preview.bounds;
  focused=!!bounds;
 }else{
  const focusKey=JSON.stringify([view.profile?.id,view.lesson?.id,size,view.initial_board]);
  if(focusKey!==boardFocusKey){boardFocusKey=focusKey;boardFocusFull=false;}
  const proposed=lessonBoardBounds(view);focused=!!proposed&&!boardFocusFull;
  optimisticMove=actionRequest?.move?.revision===view.revision&&actionRequest.move.profileId===view.profile?.id?actionRequest.move:null;
  const renderKey=JSON.stringify([typeof sandbox!=='undefined'&&!!sandbox,typeof sandbox!=='undefined'&&!!sandbox?.busy,view.to_play,focusKey,view.board,view.last_move,view.marks,score,inspection,pendingMove,optimisticMove,selectedPoints,boardZoom,focused,proposed]);
  if(renderKey===boardRenderKey&&root.childElementCount)return;
  boardRenderKey=renderKey;
  const focusButton=$('board-focus');focusButton.hidden=!proposed;focusButton.textContent=focused?'查看全盘':'放大棋题局部';focusButton.setAttribute('aria-pressed',String(focused));focusButton.onclick=()=>{boardFocusFull=!boardFocusFull;renderBoard()};
  const {minX,minY,maxX,maxY}=proposed||{};
  const note=$('board-focus-note');note.hidden=!focused;note.textContent=focused?`当前显示 ${cols[minX]}${size-minY} 至 ${cols[maxX]}${size-maxY} 的局部，仍是 ${size} 路棋盘。虚线外仍有棋盘，虚线不是棋盘边缘。`:'';
  $('board-zoom').hidden=size!==19||focused;document.querySelector('.board-shell').classList.toggle('board-focused',focused);document.querySelector('.board-shell').classList.toggle('board-zoomed',size===19&&boardZoom&&!focused);
  bounds=focused?proposed:null;
 }
 const {minX,maxX,minY,maxY}=bounds||{minX:0,maxX:size-1,minY:0,maxY:size-1};
 const width=maxX-minX,height=maxY-minY,step=(preview?.result?384:432)/Math.max(width,height);
 const coordOffset=preview?.result?58:30;
 const startX=54+(432-width*step)/2,startY=54+(432-height*step)/2;
 const atX=x=>startX+(x-minX)*step,atY=y=>startY+(y-minY)*step;
 root.setAttribute('aria-label',`${size} 路围棋棋盘`);root.dataset.focused=String(focused);root.dataset.visibleBounds=[minX,minY,maxX,maxY].join(',');if(focused&&!preview)root.setAttribute('aria-describedby','board-focus-note');else root.removeAttribute('aria-describedby');
 root.replaceChildren();const defs=svg('defs');
 for(const [id,c1,c2]of[['blackStone','#48504a','#151c19'],['whiteStone','#fffefa','#d7d8cc']]){const g=svg('radialGradient',{id:prefix+id,cx:'33%',cy:'26%',r:'75%'});g.append(svg('stop',{offset:'0%','stop-color':c1}),svg('stop',{offset:'100%','stop-color':c2}));defs.append(g)}root.append(defs);
 const left=atX(minX)-(minX>0?step*.3:0),right=atX(maxX)+(maxX<size-1?step*.3:0),top=atY(minY)-(minY>0?step*.3:0),bottom=atY(maxY)+(maxY<size-1?step*.3:0);
 for(let y=minY;y<=maxY;y++){root.append(svg('line',{x1:left,y1:atY(y),x2:right,y2:atY(y),class:'board-line'+(y===0||y===size-1?' board-real-edge':'')}));for(const x of [atX(minX)-coordOffset,atX(maxX)+coordOffset])root.append(svg('text',{x,y:atY(y),class:'coord'},String(size-y)));}
 for(let x=minX;x<=maxX;x++){root.append(svg('line',{x1:atX(x),y1:top,x2:atX(x),y2:bottom,class:'board-line'+(x===0||x===size-1?' board-real-edge':'')}));for(const y of [atY(minY)-coordOffset,atY(maxY)+coordOffset])root.append(svg('text',{x:atX(x),y,class:'coord'},cols[x]));}
 if(focused){for(const [show,x1,y1,x2,y2]of[[minX>0,left,top,left,bottom],[maxX<size-1,right,top,right,bottom],[minY>0,left,top,right,top],[maxY<size-1,left,bottom,right,bottom]])if(show)root.append(svg('line',{x1,y1,x2,y2,class:'board-crop-boundary'}));}
 for(const [x,y]of(size===19?[3,9,15].flatMap(x=>[3,9,15].map(y=>[x,y])):[[2,2],[6,2],[4,4],[2,6],[6,6]]))if(x>=minX&&x<=maxX&&y>=minY&&y<=maxY)root.append(svg('circle',{cx:atX(x),cy:atY(y),r:Math.min(3.1,step*.09),fill:'#6c583c'}));
 for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
  const dead=score?.dead?.some(point=>point[0]===x&&point[1]===y),uncertain=score?.uncertain?.some(point=>point[0]===x&&point[1]===y);
  const color=view.board[y][x],cx=atX(x),cy=atY(y),g=svg('g',{class:'intersection',role:preview||view.lesson?.interaction==='choose_answer'?'img':'button',tabindex:preview||view.lesson?.interaction==='choose_answer'?'-1':'0','aria-label':`${cols[x]}${size-y} ${color===1?'黑子':color===2?'白子':'空位'}`});
  g.append(svg('rect',{x:cx-step/2,y:cy-step/2,width:step,height:step,fill:'transparent',rx:7,class:'hit'}));
  if(color){g.append(svg('ellipse',{cx:cx+1,cy:cy+3,rx:step*.445,ry:step*.43,fill:'#5c48243a'}),svg('circle',{cx,cy,r:step*.435,fill:`url(#${prefix}${color===1?'blackStone':'whiteStone'})`,stroke:color===1?'#1c2620':'#b7b6a4','stroke-width':.6}));if(view.last_move?.x===x&&view.last_move?.y===y)g.append(svg('circle',{cx,cy,r:Math.min(5,step*.13),fill:'none',stroke:color===1?'#f1e7cc':'#526957','stroke-width':2}));}
  if(score){
   const owner=score.territory?.[y]?.[x];
   if(owner&&(!color||dead))g.append(svg('rect',{x:cx-step*.14,y:cy-step*.14,width:step*.28,height:step*.28,rx:step*.025,fill:owner===1?'#1f3028':'#fffef3',stroke:owner===1?'#fffef3':'#3b5545','stroke-width':Math.max(1,step*.025),class:'score-territory'}));
   if(dead)g.append(svg('path',{d:`M ${cx-step*.22} ${cy-step*.22} L ${cx+step*.22} ${cy+step*.22} M ${cx+step*.22} ${cy-step*.22} L ${cx-step*.22} ${cy+step*.22}`,fill:'none',stroke:'#f0b03e','stroke-width':Math.max(3,step*.075),'stroke-linecap':'round',class:'score-dead'}));
   if(uncertain)g.append(svg('circle',{cx,cy,r:step*.32,fill:'#fff8e8',stroke:'#b46b1f','stroke-width':1.5}),svg('text',{x:cx,y:cy+1,'text-anchor':'middle','dominant-baseline':'middle',fill:'#8a4815','font-size':step*.43,'font-weight':700,class:'score-uncertain'},'?'));
   const scoringLabel=dead?'，死子，按移除后数子':uncertain?'，死活待核对':!color&&owner?`，${owner===1?'黑':'白'}方空地`:'';
   g.setAttribute('aria-label',g.getAttribute('aria-label')+scoringLabel);
   if(color&&!view.match?.result)g.setAttribute('aria-label',g.getAttribute('aria-label')+'，点击切换整块死活');
  }
  if(!preview&&!score){
   if(inspection?.stones?.some(s=>s.x===x&&s.y===y))g.append(svg('circle',{cx,cy,r:step*.46,fill:'none',stroke:'#58896d','stroke-width':3}));
   if(inspection?.liberties?.some(s=>s.x===x&&s.y===y))g.append(svg('circle',{cx,cy,r:Math.min(9,step*.2),fill:'#f4fbdb',stroke:'#597a42','stroke-width':2}));
   if(pendingMove?.x===x&&pendingMove?.y===y)g.append(svg('circle',{cx,cy,r:step*.4,fill:view.to_play===1?'#253b34':'#fffdf7',opacity:.55,stroke:'#b7853c','stroke-width':2,'stroke-dasharray':'3 2'}));
   if(!color&&optimisticMove?.x===x&&optimisticMove?.y===y)g.append(svg('circle',{cx,cy,r:step*.435,fill:`url(#${optimisticMove.color===1?'blackStone':'whiteStone'})`,opacity:.65,stroke:'#b7853c','stroke-width':2,class:'optimistic-stone'}));
   if(view.lesson&&selectedPoints.some(p=>p[0]===x&&p[1]===y))g.append(svg('path',{d:`M ${cx} ${cy-step*.27} L ${cx-step*.25} ${cy+step*.22} L ${cx+step*.25} ${cy+step*.22} Z`,fill:'none',stroke:'#bd6f26','stroke-width':Math.max(2,step*.07),'stroke-linejoin':'round'}));
  }
  const mark=!score&&view.marks?.find(m=>m.x===x&&m.y===y);
  if(preview?.pivot?.x===x&&preview.pivot.y===y){
   g.append(svg('circle',{cx,cy,r:step*.48,fill:'none',stroke:'#a64317','stroke-width':step*.065}));
  }
  if(mark&&!(preview?.move?.x===x&&preview.move.y===y)&&!(mark.label==='气'&&inspection&&!preview)){
   if(mark.label==='△'&&color&&(preview||view.lesson_coach||view.teaching)){
    const stroke=mark.danger===undefined?(color===1?'#ffcc6d':'#b35225'):mark.danger?'#dd392a':'#26926e';
    g.append(svg('circle',{cx,cy,r:step*.33,fill:'none',stroke,'stroke-width':step*.065,class:'teacher-ring'}));
   }else{
    const liberty=mark.label==='气'&&!color;
    const radius=preview?.result?step*.36:Math.min(16,step*.32);
    g.append(svg('circle',{cx,cy,r:radius,fill:liberty?'#17624f':color?'#b7853cd9':'#f4eee0e8',stroke:liberty?'#eaffc4':'#a17635','stroke-width':2,class:liberty?'teacher-liberty':'board-mark'}),svg('text',{x:cx,y:cy+1,'text-anchor':'middle','dominant-baseline':'middle',fill:color||liberty?'#fff':'#735224','font-size':Math.min(14,step*.4),'font-weight':700},mark.label||'·'));
   }
  }
  if(preview){
   if(mark?.order&&g.lastChild?.tagName==='text'){
    g.lastChild.textContent=String(mark.order);
    g.style.setProperty('--breath-order',String(Math.min(mark.order,12)));
    g.classList.add('breath-point');
   }
   if(mark?.label==='×'||mark?.label==='↓')g.classList.add('teacher-change');
   if(preview.pick&&(!color||preview.inspect)){
    g.setAttribute('role','button');g.setAttribute('tabindex','0');
    g.addEventListener('click',()=>preview.pick(x,y));
    g.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();preview.pick(x,y);}});
   }
   if(preview.tactics&&preview.move?.x===x&&preview.move?.y===y){
    g.append(svg('circle',{cx,cy,r:step*.12,fill:color===1?'#fff6cf':'#284637'}));
   }else if(preview.move?.x===x&&preview.move?.y===y){
    if(preview.inspect)g.classList.add('teacher-drop');
    g.append(svg('circle',{cx,cy,r:step*.35,fill:color===1?'#243c36':'#fffdf7',stroke:'#bf8839','stroke-width':2}),
     svg('text',{x:cx,y:cy+1,'text-anchor':'middle','dominant-baseline':'middle',fill:color===1?'white':'#243c36','font-size':step*.44,'font-weight':700},String(preview.index)));
   }
   root.append(g);continue;
  }
  const onClick=()=>{
   if(score){
    if(color&&!busy&&!view.match?.result)act('toggle_dead',{x,y});
    return;
   }
   if(typeof sandbox!=='undefined'&&sandbox){if(color)inspectLocal(x,y);else if(sandbox.busy)toast('电脑正在算杀招，请稍候…');else sandboxPlay(x,y);return;}
   if(view.lesson?.interaction==='choose_answer'&&!view.lesson_attempted)return;
   if(view.lesson?.interaction==='select_stones'&&!view.lesson_attempted){
    if(busy)return;if(view.demo_active){toast('本题已作答，请重练或换题。');return;}if(color!==view.lesson.selection_color){toast('这道题只需选择白子。');return;}
    const index=selectedPoints.findIndex(p=>p[0]===x&&p[1]===y);if(index>=0)selectedPoints.splice(index,1);else selectedPoints.push([x,y]);inspection=null;pendingMove=null;render();return;
   }
   if(color){inspectLocal(x,y);return;}if(busy)return;
   if(view.computer_turn){
    if(view.lesson_playout&&!computerAvailable()){
     clearInspection();
     if($('confirm-enabled').checked){pendingMove={x,y,revision:view.revision,profile:view.profile?.id,manual:true};render();$('pending-move').scrollIntoView({block:'nearest'});return;}
     act('play',{x,y,manual:true});
     return;
    }
    toast(view.lesson_playout?$('board-teacher-tip').textContent:'现在轮到电脑，请等它落子。');
    return;
   }
   if((view.lesson_attempted&&!view.lesson_playout)||view.demo_active){toast(view.demo_active?'请先返回原局面。':'本题已作答，请重练或换题。');return;}
   clearInspection();
   if($('confirm-enabled').checked){pendingMove={x,y,revision:view.revision,profile:view.profile?.id};render();$('pending-move').scrollIntoView({block:'nearest'});return;}
   act('play',{x,y});
  };
  g.addEventListener('click',onClick);g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onClick()}});root.append(g);
 }
}
function render(){if(!state)return;renderPending();renderSelection();renderAnswer();const choosing=state.lesson?.interaction==='choose_answer',selecting=state.lesson?.interaction==='select_stones'&&!state.lesson_attempted;$('board-zoom').textContent=boardZoom?'缩回棋盘':'放大棋盘';$('board-zoom').setAttribute('aria-pressed',String(boardZoom));$('board-prompt').textContent=state.lesson?.prompt||'';$('board-prompt').hidden=!state.lesson;renderBoard();$('board-title').textContent=state.demo_active?(choosing?'查看参考答案':'看一看这段变化'):state.lesson?.title||'自在落子，慢慢看清';$('board-eyebrow').textContent=`${state.size||9} 路 · ${state.mode==='lesson'?`练习 · ${lessonDifficultyLabel(state.lesson)}`:'自由对弈'}`;$('turn-pill').className='turn-pill'+(selecting||choosing?' selecting':state.to_play===2?' white':'');$('turn-pill').querySelector('span').textContent=state.ended?'本局已结束':choosing?(state.demo_active?'参考答案':state.lesson_attempted?'判断已提交':'请选择答案'):selecting?'请选择白子':`轮到${state.to_play===1?'黑':'白'}棋`;$('move-count').textContent=choosing?'观察棋形，选择答案':selecting?`已选 ${selectedPoints.length} 颗`:`第 ${state.move_number||0} 手`;$('captures').textContent=`黑提 ${state.captures?.black||0} 子 · 白提 ${state.captures?.white||0} 子`;$('prompt-title').textContent=state.lesson?.title||'每一手，都可以停下来想';$('prompt').textContent=state.lesson?.prompt||'黑白交替落子，试着观察棋子的气。需要对手时，点击“请陪练下一手”；想讨论时，把你的想法写下来。';$('message').textContent=state.message||'';$('message').hidden=!state.message||state.message===state.lesson?.prompt;$('hint').hidden=!state.lesson;$('ai-move').hidden=state.mode!=='free'||state.demo_active;$('ai-move').disabled=!state.engine?.available||state.ended;$('pass').disabled=state.ended||state.demo_active||state.mode==='lesson'&&!state.lesson_playout;$('undo').disabled=!state.history?.length||state.demo_active;$('restart').textContent=state.mode==='lesson'?'重练':'新开一局';renderInspectionText();$('engine-note').textContent=state.engine?.available?`KataGo · ${state.engine.status||'已配置'}。${state.engine.note||'点击按钮才会下下一手。'}${state.engine.error?' 引擎提示：'+state.engine.error:''}`:'陪练引擎尚未配置 · 仍可做题、数气、黑白交替下棋。';document.querySelectorAll('.lesson-option').forEach(b=>b.classList.toggle('selected',b.dataset.id===state.lesson?.id));$('saved').textContent=cloudMode?'已保存到家庭账号':'已保存到本机';renderLearning();renderMatch();renderLLM();renderRating();renderBoardChrome();renderActionStatus();}
const INSPECTION_HELP_STORAGE='go-coach-pending-inspection-help';
function readPendingInspectionHelp(){
 try{const values=JSON.parse(sessionStorage.getItem('go-coach-pending-inspection-help')||'[]');return new Set(Array.isArray(values)?values.filter(v=>typeof v==='string'):[]);}catch{return new Set();}
}
function storePendingInspectionHelp(){try{sessionStorage.setItem(INSPECTION_HELP_STORAGE,JSON.stringify([...pendingInspectionHelp]));}catch{}}
function inspectionHelpKey(s){return JSON.stringify([s?.profile?.id||null,s?.lesson?.id||null]);}
function inspectionViewKey(s){return JSON.stringify([s?.profile?.id,s?.lesson?.id,s?.match?.id,s?.mode,s?.demo_active,s?.board]);}
function needsInspectionHelp(s){return s?.mode==='lesson'&&!!s.lesson&&!s.lesson_attempted&&!s.demo_active&&!s.assisted;}
function firstOccupiedPoint(board){for(let y=0;y<board.length;y++)for(let x=0;x<board.length;x++)if(board[y][x])return {x,y};return null;}
function localInspection(board,x,y){
 const color=board[y]?.[x],result={color:color||0,stones:[],liberties:[]};if(!color)return result;
 const size=board.length,seen=new Set(),liberties=new Set(),pending=[[x,y]];
 while(pending.length){const [a,b]=pending.pop(),id=b*size+a;if(seen.has(id))continue;seen.add(id);result.stones.push({x:a,y:b});
  for(const [nx,ny]of [[a-1,b],[a+1,b],[a,b-1],[a,b+1]]){
   if(nx<0||ny<0||nx>=size||ny>=size)continue;
   if(board[ny][nx]===color)pending.push([nx,ny]);else if(!board[ny][nx])liberties.add(ny*size+nx);
  }
 }
 result.liberties=[...liberties].map(id=>({x:id%size,y:Math.floor(id/size)}));return result;
}
function renderInspectionText(){
 $('inspection').textContent=inspectionText();$('inspection').hidden=!$('inspection').textContent;
}
// The explanation card and buttons already say what to do once a problem is answered or a demo plays.
function inspectionText(){
 if(typeof sandbox!=='undefined'&&sandbox)return inspection?.stones?.length?`${inspection.color===1?'黑':'白'}棋 · ${inspection.stones.length} 子 · ${inspection.liberties.length} 口气`:'点空位落子，点棋子数气。';
 const answered=state?.mode==='lesson'&&state.lesson_attempted&&!state.lesson_playout;
 if(state?.demo_active)return '';
 if(state?.lesson?.interaction==='choose_answer')return state.lesson_attempted?'':'观察棋形，再用答案按钮作答。';
 if(state?.lesson?.interaction==='select_stones'&&!state.lesson_attempted)return selectedPoints.length?`已选择 ${selectedPoints.length} 颗白子；再次点击可取消。`:'点击需要标记的白子，再提交答案。';
 let text=inspection?.stones?.length?`${inspection.color===1?'黑':'白'}棋 · ${inspection.stones.length} 子 · ${inspection.liberties.length} 口气`:answered?'':'点空位落子，点棋子数气。';
 if(needsInspectionHelp(state)&&pendingInspectionHelp.has(inspectionHelpKey(state)))text+=busyAction==='inspect'?' · 辅助记录保存中':' · 保存辅助记录后才能作答';
 return text;
}
function inspectLocal(x,y){
 if(!state)return;inspection=localInspection(boardView().board,x,y);pendingMove=null;
 const record=!sandbox&&inspection.stones.length&&needsInspectionHelp(state);
 if(record){pendingInspectionHelp.add(inspectionHelpKey(state));storePendingInspectionHelp();}
 renderBoard();renderInspectionText();renderPending();$('inspection').hidden=false;
 if(record&&!busy&&navigator.onLine)void act('inspect',{x,y});
}
function clearInspection(){if(!pendingMove&&!inspection&&!(state?.marks||[]).some(mark=>mark.label==='气'))return;pendingMove=null;inspection=null;if(state){state.marks=(state.marks||[]).filter(mark=>mark.label!=='气');renderBoard();renderInspectionText();renderPending();}}
function renderPending(){$('finish-game').disabled=busy||!state?.move_number||!!pendingMove;$('pending-move').hidden=!pendingMove;$('pending-label').textContent=pendingMove?`准备落在 ${cols[pendingMove.x]}${state.size-pendingMove.y}`:'';}
function renderSelection(){const active=state?.lesson?.interaction==='select_stones'&&!state.lesson_attempted&&!state.demo_active;$('pending-selection').hidden=!active;$('selection-label').textContent=selectedPoints.length?`已选择 ${selectedPoints.length} 颗白子`:'尚未选择白子';$('submit-selection').disabled=busy||!selectedPoints.length;}
function renderAnswer(){
 const active=state?.lesson?.interaction==='choose_answer'&&!state.lesson_attempted&&!state.demo_active;
 $('pending-answer').hidden=!active;if(!active){$('answer-choices').replaceChildren();return;}
 const choices=state.lesson.choices||[];
 if(!choices.some(choice=>choice.id===selectedAnswer))selectedAnswer=null;
 $('answer-choices').replaceChildren(...choices.map((choice,index)=>{
  const button=textEl('button',choice.label,'answer-option secondary');button.type='button';button.disabled=busy;
  button.setAttribute('aria-pressed',String(selectedAnswer===choice.id));
  button.onclick=()=>{if(busy)return;selectedAnswer=choice.id;renderAnswer();$('answer-choices').children[index]?.focus({preventScroll:true});};return button;
 }));
 $('answer-label').textContent=selectedAnswer===null?'请选择一个答案':`已选择：${choices.find(choice=>choice.id===selectedAnswer).label}`;
 $('submit-answer').disabled=busy||selectedAnswer===null;
}
$('submit-answer').onclick=()=>{if(selectedAnswer!==null)act('submit_answer',{answer:selectedAnswer})};
$('confirm-enabled').checked=confirmMoves();
$('confirm-enabled').onchange=()=>{try{localStorage.setItem(CONFIRM_STORAGE,$('confirm-enabled').checked?'on':'off')}catch{}pendingMove=null;if(state)render()};
$('cancel-move').onclick=()=>{pendingMove=null;if(state)render()};
$('confirm-move').onclick=()=>{const move=pendingMove;if(!move||!state)return;if(move.revision!==state.revision||move.profile!==state.profile?.id){pendingMove=null;render();return}act('play',{x:move.x,y:move.y})};
$('clear-selection').onclick=()=>{selectedPoints=[];selectedAnswer=null;if(state)render()};$('submit-selection').onclick=()=>{if(selectedPoints.length)act('submit_selection',{points:selectedPoints.map(p=>[...p])})};
$('board-zoom').onclick=()=>{boardZoom=!boardZoom;if(state)render()};
$('undo').onclick=()=>act('undo');$('pass').onclick=()=>act('pass');$('hint').onclick=()=>act('hint');$('restart').onclick=()=>{if(state.lesson)act('retry');else startMatch(true)};$('ai-move').onclick=()=>{aiAttemptKey=null;aiFailedKey=null;act('ai_move')};$('restore-demo').onclick=()=>act('restore_demo');$('demo-next').onclick=()=>act('demo_next');$('lesson-why-play').onclick=()=>act('solution');
$('review-move').onclick=()=>act('review_move');
$('practice-mode').onchange=()=>{if(!canNavigatePractice()||!state||state.demo_active){if(state)renderPractice();return;}if($('practice-mode').value==='review'&&state.practice_progress?.review_count===0){renderPractice();toast('现在没有要复习的错题。做错的题会自动收进来。');return;}act('practice_mode',{mode:$('practice-mode').value});};
$('chapter-previous').onclick=()=>moveChapterQuestion(-1);$('chapter-question-toggle').onclick=toggleChapterQuestions;
$('picker-book').onclick=()=>pickerPage('books');
$('picker-chapter').onclick=()=>pickerPage('chapters');
$('pick-question').onclick=()=>currentChapterNavigation()?toggleChapterQuestions():showView('library',{focus:true});
$('picker-back').onclick=()=>{
 const {page,from}=$('chapter-question-panel').dataset;
 pickerPage(page==='books'&&from==='chapters'?'chapters':'questions');
};
$('chapter-question-panel').addEventListener('close',()=>{
 if($('chapter-question-panel').open)return;
 chapterNavigationOpen=false;chapterBrowseKey=null;
 $('picker-next').onclick=null;$('picker-video').onclick=null;$('picker-intro-list').replaceChildren();$('picker-intro').open=false;
 if(state)renderChapterNavigation();
});
$('next-result').onclick=()=>act('next_lesson');if($('next-lesson'))$('next-lesson').onclick=()=>act('next_lesson');
$('profile-form').onsubmit=e=>{e.preventDefault();const name=$('profile-name').value.trim();if(name)act('add_profile',{name})};
$('lesson-import-form').onsubmit=async e=>{
 e.preventDefault();if(busy||!state)return;const file=$('lesson-file').files[0];if(!file)return;
 if(file.size>240*1024){$('import-status').textContent='文件过大，请选择不超过 240 KiB 的单题 JSON。';return}
 busy=true;$('import-lesson').disabled=true;$('import-status').textContent='正在核对并导入…';
 try{const parsed=JSON.parse(await file.text());const result=await request('/api/lessons/import',{method:'POST',body:JSON.stringify({lesson:parsed.lesson||parsed,revision:state.revision})});
 const data=await request('/api/lessons');lessons=Array.isArray(data)?data:data.lessons||[];if(result.state)setState(result.state);else renderLibrary();
 const imported=result.lesson; if(imported){busy=false;await act('lesson',{id:imported.id});}
 $('import-status').textContent='已导入题库，已打开这道题；以后可在题库的章节里找到它。';$('lesson-file').value='';
 }catch(error){$('import-status').textContent=error instanceof SyntaxError?'无法读取 JSON，请使用 Codex 生成并核对的题库文件。':error.message}
 finally{busy=false;$('import-lesson').disabled=false;}
};
function computerKey(){return state?.computer_turn?`${state.profile?.id||'profile'}:${state.match?.id||state.match_id||state.lesson?.id||state.mode}:${state.revision}:${state.move_number}:${state.to_play}`:null}
function computerAvailable(){
 if(typeof accountSession!=='undefined'&&accountSession&&!accountSession.private_library)return false;
 if(state?.ai_error||state?.engine?.status==='暂不可用')return false;
 return state?.match?.local_first?!!globalThis.LocalKataGo?.supported():!!state?.engine?.available;
}
function scheduleComputer(){
 setTimeout(()=>{
  const key=computerKey();
  if(!key||busy||state.demo_active||state.ended||!computerAvailable())return;
  if(state.match?.local_first&&(document.hidden||accountValidationRequired))return;
  if(typeof sandbox!=='undefined'&&sandbox)return;
  if(typeof teacherPlayback!=='undefined'&&teacherPlayback?.replay.guide)return;
  if(key===aiFailedKey||`${key}:${state.revision}`===aiAttemptKey)return;
  act('ai_move');
 },0);
}
function selectMode(mode){if(busy||!state)return;if(mode==='lesson'&&typeof accountSession!=='undefined'&&accountSession&&!accountSession.private_library&&sandbox){clearTeacherReplay();parkSandbox();sandbox=null;render();}selectedMode=mode;selectionPending=true;if(mode==='lesson'){if(state.mode!=='lesson')act('next_lesson');else {selectionPending=false;renderMatch()}}else renderMatch()}
function resumableMatch(){
 if(state?.mode==='free'&&state.match?.id&&!state.match.result)return {...state.match,size:state.size,move_number:state.move_number};
 return (state?.recent_matches||[]).find(match=>!match.result&&(!match.ended||match.awaiting_score||match.result_proposal))||null;
}
function selectFreePlay(){
 if(busy||!state)return;
 if(typeof accountSession!=='undefined'&&accountSession&&!accountSession.private_library){showView('board');if(!sandbox?.free)openFreeBoard();return;}
 const mode=selectedMode==='lesson'?(resumableMatch()?.mode||'human_ai'):selectedMode;
 selectMode(mode);
 $('match-settings').open=state.mode!=='free'||!resumableMatch();
 showView('board');
}
function resumeCurrentMatch(){
 const match=resumableMatch();if(!match||busy)return;
 if(state.mode==='free'&&state.match?.id===match.id){selectedMode=match.mode;selectionPending=false;renderMatch();showView('board',{focus:true});}
 else act('resume_match',{match_id:match.id});
}
function renderPlayLauncher(){
 const free=selectedMode!=='lesson',match=resumableMatch();
 document.body.dataset.matchState=state.mode!=='free'||!state.match?'':state.match.result?'finished':state.ended?'scoring':'playing';
 document.body.dataset.playMode=free?'free':'lesson';document.body.dataset.boardMode=state.mode;
 document.querySelector('.play-launcher').dataset.playMode=free?'free':'lesson';
 document.querySelector('.play-launcher').dataset.settingsOpen=String($('match-settings').open);
 $('mode-free').classList.toggle('selected',free);$('mode-free').setAttribute('aria-pressed',String(free));
 $('free-play-controls').hidden=!free;
 $('match-settings').hidden=!!state.ended&&!selectionPending;
 $('resume-match-card').hidden=!free||!match||state.match?.id===match.id;
 if(match){
  const black=match.players?.black||match.black,white=match.players?.white||match.white;
  $('resume-match-description').textContent=`${match.size||9} 路 · ${match.mode==='human_ai'?'和电脑下':'两个人下'} · 第 ${match.move_number||0} 手 · ${black?.name||'黑方'} / ${white?.name||'白方'}`;
 }
 $('resume-current-match').disabled=busy;
 $('start-new-match').disabled=busy;
 $('mode-free').disabled=$('mode-lesson').disabled=busy;
}
function startMatch(useCurrent=false){
 const match=useCurrent?state.match:null, mode=match?.mode||selectedMode;
 const size=useCurrent?(state.size||9):Number($('board-size').value);
 if(mode==='human_ai'){
  const local=typeof accountSession!=='undefined'&&accountSession?.private_library&&(match?match.local_first:$('match-engine')?.value==='device');
  act('new',{match_mode:mode,size,...(local?{local_first:true}:{}),human_color:match?.human_color||(match?.black?.type==='ai'?2:match?.white?.type==='ai'?1:Number($('human-color').value))});
 }
 else if(mode==='two_player'){
  const black=match?.black?.profile_id||$('black-player').value,white=match?.white?.profile_id||$('white-player').value;
  if(black===white){toast('请为黑方和白方选择不同的学习者。');return}
  act('new',{match_mode:mode,size,black_profile_id:black,white_profile_id:white});
 }
}
function aiSettlementText(){
 const settlement=state?.match?.ai_settlement;
 if(!state?.match?.result||!Number.isFinite(settlement?.delta))return '';
 const delta=settlement.delta;
 const title=state.rating?.ai_by_size?.[state.size]?.match_title;
 const promotion=title?.unlocked?` · 解锁新称号「${title.label}」`:'';
 return `本局对战分 ${delta>0?'+':''}${delta} 分`+promotion;
}
function signedPoints(value){
 return value>0?'+'+value:String(value);
}
function outcomePreview(preview){
 if(!preview)return [];
 return ['赢 '+signedPoints(preview.win),'输 '+signedPoints(preview.loss),'和 '+signedPoints(preview.draw)];
}
function duelPlayer(color,name,label,level,points){
 const card=textEl('div','','duel-player');
 const side=textEl('strong',(color===1?'黑棋':'白棋')+' · '+name,'duel-side '+(color===1?'black':'white'));
 const score=textEl('div','','duel-score');
 if(Number.isFinite(points))score.append(textEl('b',String(points)),textEl('span','分'),textEl('strong',level+' 级','duel-level'));
 card.append(side,score,textEl('span',label,'duel-title'));
 return card;
}
function renderDuel(rating){
 const host=$('ai-opponent'),match=state.match,pairing=match?.ai_pairing;
 host.replaceChildren();
 host.hidden=state.mode!=='free'||match?.mode!=='human_ai'||!rating;
 if(host.hidden)return;
 const human=match.human_color===2?2:1;
 const name=match[human===1?'black':'white']?.name||state.profile?.name||'我';
 const players=textEl('div','','duel-players');
 players.append(duelPlayer(human,name,rating.player_title||'棋手',rating.level,rating.points),
  duelPlayer(3-human,pairing&&!match.result?'电脑 · KataGo':'电脑',pairing?.label||'旧版对局',pairing?.level,pairing?.points));
 host.append(players);
 if(match.local_first){
  host.append(textEl('span','本机真人陪练 · 保存棋谱，不计分','duel-note'));
  return;
 }
 if(!pairing){
  host.append(textEl('span','这盘旧棋不计对战分。新开一局会匹配 '+rating.level+' 级电脑。','duel-note'));
  return;
 }
 const receipt=match.ai_settlement;
 const progress=rating.qualification;
 if(match.result){
  if(receipt){
   const outcome={win:'你赢了！',loss:'这局输了',draw:'这局和棋'}[receipt.outcome]||'已结算';
   host.append(textEl('strong',outcome+' · 对战分 '+signedPoints(receipt.delta),'duel-change duel-result'));
   if(Number.isFinite(receipt.before_points)&&Number.isFinite(receipt.after_points)){
    host.append(textEl('span','本局 '+receipt.before_points+' → '+receipt.after_points+' 分','duel-note'));
   }
   const tiers=state.rating.ai_levels||[];
   const before=tiers.findLast(tier=>receipt.before_points>=tier.min);
   const after=tiers.findLast(tier=>receipt.after_points>=tier.min);
   if(before&&after&&after.level>before.level)host.append(textEl('strong','升到对战 '+after.level+' 级啦！','duel-next'));
   if(rating.match_title?.unlocked)host.append(textEl('strong','解锁称号「'+rating.match_title.label+'」','duel-note'));
  }else{
   host.append(textEl('strong','本局未计对战分','duel-change'));
   if(progress&&!progress.eligible)host.append(textEl('span','这局双方还没有各落满 '+progress.minimum_moves+' 子。','duel-note'));
  }
  host.append(textEl('span','下一局匹配 '+rating.level+' 级 · '+rating.label,'duel-note'));
 }else{
  if(rating.preview){
   const forecast=textEl('div','','duel-change duel-forecast');
   for(const change of outcomePreview(rating.preview))forecast.append(textEl('strong',change));
   host.append(forecast);
  }
  if(progress&&!progress.eligible){
   host.append(textEl('span','各落满 '+progress.minimum_moves+' 子才计分。黑已落 '+progress.black_moves+' 子，白已落 '+progress.white_moves+' 子。','duel-note'));
  }
 }
 if(rating.next_level_points){
  const remaining=rating.next_level_points-rating.points;
  const goal='再得 '+remaining+' 分升到 '+(rating.level+1)+' 级';
  const tier=state.rating.ai_levels?.find(item=>item.level===rating.level);
  host.append(textEl('span',goal,'duel-next'));
  if(tier&&rating.next_level_points>tier.min){
   const bar=textEl('progress','','duel-progress');
   bar.max=rating.next_level_points-tier.min;
   bar.value=rating.points-tier.min;
   bar.setAttribute('aria-label',goal);
   host.append(bar);
  }
 }
}
function renderAiMatchmaking(){
 const size=Number($('board-size').value)||9,rating=state.rating?.ai_by_size?.[size];
 const setup=$('ai-matchmaking');
 setup.hidden=selectedMode!=='human_ai'||!rating;
 const device=typeof accountSession!=='undefined'&&accountSession?.private_library&&$('match-engine')?.value==='device';
 const next=rating?.next_player_title;
 const target=next?next.points+' 分解锁「'+next.label+'」':'';
 const tier=state.rating?.ai_levels?.find(item=>item.level===rating?.level);
 setup.textContent=rating?[size+' 路对战分 '+rating.points+' · '+rating.level+' 级 · '+(rating.player_title||'棋手'),
  '整局由 KataGo 陪练，匹配「'+rating.label+'」'+(tier?'，'+tier.description:''),device?'仅在本机计算，首次加载约 98 MB，建议使用 Wi-Fi。保存棋谱，不计分':outcomePreview(rating.next_preview).join('　'),device?'':target].filter(Boolean).join('。'):'';
 renderDuel(state.rating?.ai_by_size?.[state.size]);
 const rows=Object.entries(state.rating?.ai_by_size||{});
 $('rating-ai').hidden=!rows.length;
 $('rating-ai').textContent=rows.map(([size,row])=>size+' 路对战分 '+row.points+' · '+row.level+' 级 · '+(row.player_title||'棋手')+' · '+(row.wins||0)+' 胜 '+(row.losses||0)+' 负 '+(row.draws||0)+' 和').join(' / ');
 const ladder=$('ai-ladder'),levels=state.rating?.ai_levels||[];
 ladder.hidden=!rows.length||!levels.length;
 ladder.replaceChildren();
 if(!ladder.hidden){
  ladder.append(textEl('strong','对战分决定下一局的电脑等级'));
  for(const tier of levels){
   const row=textEl('div','','ladder-row');
   row.append(textEl('b',tier.level+' 级'),textEl('span',tier.min+' 分起'),textEl('span',tier.label+' · '+tier.description));
   ladder.append(row);
  }
  ladder.append(textEl('p','9 路和 19 路分开计分。对手分数越高，赢了加得越多，输了扣得越少。和棋不变。称号按最高对战分解锁，得到后一直保留。','quiet'));
 }
}
function renderMatch(){
 const review=$('review-match-patterns'),options=$('board-options').querySelector('.board-options-content');
 if(state.match&&!state.match.result){
  if(review.parentElement!==options)options.append(review);
 }else if(review.parentElement===options)$('pattern-return').after(review);
 review.hidden=!state.match?.id||state.demo_active;
 $('pattern-return').hidden=!patternReturn||patternReturn.profileId!==state.profile?.id||state.mode!=='lesson';
 if($('next-practice'))$('next-practice').hidden=state.mode!=='lesson'||!!state.lesson_attempted;
 renderPlayLauncher();renderAiMatchmaking();
 const match=state.match,profiles=state.match_players||state.profiles||[];
 for(const [id,mode] of [['mode-lesson','lesson'],['mode-human-ai','human_ai'],['mode-two-player','two_player']]){$(id).classList.toggle('selected',selectedMode===mode);$(id).setAttribute('aria-pressed',String(selectedMode===mode))}
 $('practice-controls').hidden=selectedMode!=='lesson';
 $('match-form').hidden=selectedMode==='lesson';$('human-settings').hidden=selectedMode!=='human_ai';$('two-player-settings').hidden=selectedMode!=='two_player';
 for(const [id,fallback] of [['black-player',0],['white-player',1]]){const selected=$(id).value;$(id).replaceChildren(...profiles.map(p=>{const o=textEl('option',p.name);o.value=p.id;return o}));$(id).value=profiles.some(p=>p.id===selected)?selected:profiles[fallback]?.id||profiles[0]?.id||''}
 if(![$('black-player').value,$('white-player').value].includes(state.profile?.id))$('black-player').value=state.profile?.id||'';
 $('mode-description').textContent=selectedMode==='lesson'?(state.practice_mode==='sequential'?(state.practice_progress?.book_title?`${state.practice_progress.book_title} · ${state.practice_progress.chapter||sequentialChapter(state.lesson)||''}`:'按三本教材的章节和原题号接续练习。'):state.practice_mode==='review'?'重练还没做对的题。':'按教材主线和练习记录推荐下一题。'):selectedMode==='human_ai'?'电脑自动应手，可随时悔棋。':'黑白轮流落子，对局存入双方档案。';
 if(selectionPending&&selectedMode!=='lesson')$('mode-description').textContent+=' 当前棋盘保持原局，点击“开始新对局”进入所选模式。';
 if(match&&state.mode!=='lesson'){
  const black=match.black?.name||'黑方',white=match.white?.name||'白方';const player=state.to_play===1?black:white;
  $('board-title').textContent=state.demo_active?'看一看这段变化':match.local_first?state.size+' 路 · 真人风格练习':!$('ai-opponent').hidden?state.size+' 路 · 对战分':`黑 · ${black}\n白 · ${white}`;
  $('board-eyebrow').textContent=`${state.size||9} 路 · ${match.mode==='human_ai'?'人机对弈':'双人对弈'}`;
  $('board-prompt').hidden=true;$('board-prompt').textContent='';
  const color=state.to_play===1?'黑棋':'白棋';
  const turn=match.mode==='human_ai'?(state.to_play===match.human_color?'轮到你':'轮到电脑')+' · '+color:'轮到'+color;
  $('turn-pill').querySelector('span').textContent=state.ended?(match.result?'本局已结束':'待核对结果'):`${state.passes===1?'对方停了一手 · ':''}${turn} · 第 ${state.move_number+1} 手`;
  $('prompt-title').textContent=state.ended?'这一局先下到这里':state.computer_turn?'电脑正在接着想':`轮到${player}落子`;
  $('prompt').textContent=match.result?'对局结果已确认，棋谱已保存。可以回看棋型，或再下一局。':state.ended?'棋谱已保存。核对棋盘后可以数子、确认结果，或继续下清楚。':match.mode==='human_ai'?'你下一手，电脑自动应一手。这里会反馈气数、提子等规则事实；它不是完整的棋力评判。':'按黑白轮流落子。双方的对局记录会各自保存，棋盘上方会提示下一位。';
  $('coach-eyebrow').textContent='对局 · 本地规则反馈';
  $('pass').disabled=state.ended||state.demo_active||state.computer_turn;
  $('ai-move').hidden=!state.computer_turn||state.demo_active||state.ended;
  $('ai-move').textContent=busy?'电脑思考中…':aiFailedKey===computerKey()?'重试电脑落子':'电脑准备落子…';
  $('ai-move').disabled=busy||!computerAvailable();
  if(state.computer_turn&&!inspection)$('inspection').textContent=aiFailedKey===computerKey()?'电脑暂时没有完成落子。可点击“重试电脑落子”，或悔棋后继续。':'现在轮到电脑，落子后会自动回到你。';
 }else if(state.mode==='lesson'){
  const playout=!!state.lesson_playout;
  $('ai-move').hidden=!playout||!state.computer_turn||state.demo_active||state.ended||!computerAvailable();
  $('ai-move').textContent=busy?'思考中…':aiFailedKey===computerKey()?'重试应手':'KataGo 准备落子…';
  $('ai-move').disabled=busy;
  $('pass').disabled=!playout||state.ended||state.demo_active||(state.computer_turn&&computerAvailable());
  if(playout){
   const completed=state.lesson_result?.correct===true;
   if(state.computer_turn)$('turn-pill').querySelector('span').textContent=computerAvailable()?'等待电脑应手':'轮到另一方，可手动落子';
   $('coach-eyebrow').textContent=completed?'题目完成 · 继续下棋':'练习续弈';
   $('prompt-title').textContent=completed?'题目完成':'继续观察这一局';
   $('prompt').textContent=state.computer_turn
    ?(computerAvailable()?'电脑正在准备应手。等它落子后，你继续下一手。':'电脑陪练暂时不可用，可以直接点棋盘手动走另一方。')
    :'可以继续落子、停一手或悔棋。想练下一题时，再点“接着练”。';
   if(state.computer_turn&&!inspection)$('inspection').textContent=computerAvailable()?'现在轮到电脑，等应手完成后再下。':'没有可用的电脑陪练，可以点击棋盘手动走这一方。';
  }
 }
 const backend=state.engine_backend||state.match?.engine_backend;
  $('engine-source').hidden=state.match?.mode!=='human_ai'||!['device','cloudflare','vps'].includes(backend);$('engine-source').textContent=backend==='device'?'最近一次 AI 落子：本机真人陪练':backend==='cloudflare'?'最近一次 AI 落子：Cloudflare 计算服务':backend==='vps'?'最近一次 AI 落子：VPS 后备通道':'';
 if(cloudMode){const engine=state.engine||{},configured=[];if(engine.cloudflare_configured)configured.push('Cloudflare 计算服务已配置');if(engine.vps_configured)configured.push('VPS 后备通道已配置');$('engine-note').textContent=(configured.length?configured.join(' · ')+'。可用性以实际应手为准。':engine.available?'KataGo 计算服务已配置，可用性以实际应手为准。':'计算服务尚未配置。')+' 做题与双人对弈仍可使用。';}
 else $('engine-note').textContent=state.engine?.available?`KataGo · ${state.engine.status||'已配置'}。人机模式自动应手，双人模式不调用引擎。${state.engine.error?' 引擎提示：'+state.engine.error:''}`:'陪练引擎尚未配置 · 仍可做题与双人对弈。';
 if(state.match?.local_first)$('engine-note').textContent=computerAvailable()?'真人风格陪练仅在本机运行。':'当前设备不支持本机陪练，请换设备继续本局。';
 $('matches-title').textContent=`${state.profile?.name||'我'}的对局`;
 const matches=(state.recent_matches||[]).slice(0,5);
 $('matches').replaceChildren(...(matches.length?matches.map(m=>{
  const li=textEl('li'),black=m.players?.black||m.black,white=m.players?.white||m.white;
  li.append(textEl('strong',`${black?.name||'黑方'}（黑）· ${white?.name||'白方'}（白）`));
  const date=new Date(m.updated_at),when=Number.isNaN(date.getTime())?'':date.toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  li.append(textEl('small',`${m.size||9} 路 · ${m.mode==='human_ai'?'人机':'双人'} · ${m.move_number||0} 手 · ${m.result?({black:'黑方胜',white:'白方胜',draw:'和棋'}[m.result.winner||m.result]||'结果已登记'):m.ended?'待核对结果':'进行中'} · ${when}`));
  const actions=textEl('div','','match-history-actions'),resume=textEl('button',m.result?'查看棋局':m.ended?'核对结果':'继续这局','secondary');resume.onclick=()=>act('resume_match',{match_id:m.id});
  const link=textEl('a','导出棋谱');link.href=`/api/sgf?match_id=${encodeURIComponent(m.id)}`;link.download=`${m.id}.sgf`;const review=textEl('button','回看基本棋型','secondary');review.onclick=()=>openMatchPatterns(m.id);actions.append(resume,review,link);li.append(actions);return li;
 }):[textEl('li','开始对弈后，这里会保存你的对局。','empty-history')]));
}
async function openMatchPatterns(matchId){
 const epoch=++patternReviewEpoch,profileId=state?.profile?.id;
 patternWorker?.terminate();patternWorker=null;
 toast('正在回看这盘棋的基本棋型…');
 try{
  const result=await request('/api/match-patterns?match_id='+encodeURIComponent(matchId));
  if(epoch!==patternReviewEpoch||state?.profile?.id!==profileId||result.profile_id!==profileId)return;
  const worker=new Worker('/pattern-worker.js?v=20260912-review');patternWorker=worker;
  const data=await new Promise((resolve,reject)=>{worker.onmessage=event=>event.data.error?reject(new Error(event.data.error)):resolve(event.data);worker.onerror=()=>reject(new Error('棋型回看暂时不可用，请重试。'));worker.postMessage({state:result.state,catalog:lessons,profileId});});
  worker.terminate();if(patternWorker===worker)patternWorker=null;
  if(epoch!==patternReviewEpoch||state?.profile?.id!==profileId)return;
  closeDrawers();window.GoMatchPatterns.open(data,{onPractice:(lessonId,id)=>{patternReturn={matchId:id,profileId};act('lesson',{id:lessonId});},onReturn:id=>act('resume_match',{match_id:id})});
 }catch(error){if(epoch===patternReviewEpoch){patternWorker?.terminate();patternWorker=null;toast(error.message);}}
}
$('review-match-patterns').onclick=()=>{if(state?.match?.id)openMatchPatterns(state.match.id);};
$('return-pattern-match').onclick=()=>{if(patternReturn?.profileId===state?.profile?.id)act('resume_match',{match_id:patternReturn.matchId});};
$('mode-free').onclick=selectFreePlay;$('resume-current-match').onclick=resumeCurrentMatch;
$('mode-lesson').onclick=()=>{selectMode('lesson');showView('board');};$('mode-human-ai').onclick=()=>selectMode('human_ai');$('mode-two-player').onclick=()=>selectMode('two_player');$('match-form').onsubmit=e=>{e.preventDefault();startMatch()};
$('board-size').onchange=()=>{if(state)renderAiMatchmaking()};
$('match-engine').onchange=()=>{if(state)renderAiMatchmaking()};

function scoreBreakdown(score,board=[]){
 if(!score)return [];
 const dead=new Set((score.dead||[]).map(point=>point.join(',')));
 const alive={1:0,2:0},removed={1:0,2:0};
 for(let y=0;y<board.length;y++)for(let x=0;x<board.length;x++){
  const color=board[y][x];
  if(color)(dead.has(x+','+y)?removed:alive)[color]++;
 }
 const blackArea=score.black_area??score.black_total,whiteArea=score.white_area??(score.white_total-score.komi);
 const blackEmpty=blackArea-alive[1],whiteEmpty=whiteArea-alive[2];
 const diff=Math.abs(score.black_total-score.white_total);
 const blackHuman=state.match?.black?.profile_id===state.profile?.id;
 const humanSide=state.match?.mode==='human_ai'?(blackHuman?'black':'white'):null;
 const winner=score.winner||(score.black_total===score.white_total?'draw':score.black_total>score.white_total?'black':'white');
 const prediction=state.match?.result?'':'预计';
 const verdict=winner==='draw'?`${prediction}双方平分`:humanSide?
  `${prediction}${winner===humanSide?'你赢':'你输'} ${diff} 目`:`${prediction}${winner==='black'?'黑棋':'白棋'}赢 ${diff} 目`;
 const removedSides=[removed[1]?`黑棋 ${removed[1]} 颗`:null,removed[2]?`白棋 ${removed[2]} 颗`:null].filter(Boolean);
 const removal=removedSides.length?`移除${removedSides.join('、')}死子，空点重新划归地盘。`:'';
 const boardLead=blackArea-whiteArea;
 const standing=boardLead===0?'盘面双方一样多':`盘面${boardLead>0?'黑':'白'}棋多 ${Math.abs(boardLead)} 个点`;
 const komiReason=boardLead>0&&winner==='white'?`，白棋加上 ${score.komi} 目补偿后反超`:`，白棋加上 ${score.komi} 目补偿`;
 const territoryLead=blackEmpty-whiteEmpty;
 const territoryReason=territoryLead===0?'双方空地一样多':`${territoryLead>0?'黑':'白'}棋空地多 ${Math.abs(territoryLead)} 个`;
 let uncertainty=score.uncertain?.length?'带问号的棋暂按活棋算。':'';
 for(const [x,y]of score.uncertain||[]){
  const group=localInspection(board,x,y);
  if(group.liberties.length!==1)continue;
  const liberty=group.liberties[0],size=board.length;
  uncertainty=`${group.color===1?'黑':'白'}棋 ${cols[x]}${size-y} 这块只剩 ${cols[liberty.x]}${size-liberty.y} 一口气，暂按活棋算。${state.match?.result?'':'拿不准就继续下。'}`;break;
 }
 return [verdict,`黑棋 ${alive[1]} 活子 + ${blackEmpty} 空点 = ${score.black_total}`,`白棋 ${alive[2]} 活子 + ${whiteEmpty} 空点 + ${score.komi} 补偿 = ${score.white_total}`,`${standing}${komiReason}。`,`${territoryReason}。`,removal,uncertainty].filter(Boolean);
}
function scoreExplanation(score,board){return scoreBreakdown(score,board).join(' ');}
function renderScoreBreakdown(host,score){
 const [verdict,...details]=scoreBreakdown(score,state.board);
 host.replaceChildren(textEl('strong',verdict,'score-verdict'),...details.map(text=>textEl('span',text,'score-detail-line')));
}
function renderScoreMap(score){
 const host=$('score-map-note');
 host.hidden=!score;host.replaceChildren();
 if(!score)return;
 const legend=textEl('div','','score-map-legend');
 for(const [kind,label]of [['black','黑方空地'],['white','白方空地'],['dead','死子'],['uncertain','待核对']]){
  const item=textEl('span','','score-map-item'),symbol=textEl('i',kind==='dead'?'×':kind==='uncertain'?'?':'');
  symbol.className='score-key '+kind;item.append(symbol,document.createTextNode(label));legend.append(item);
 }
 const label=state.match?.result?'已确认的数子图':score.adjusted?'已手动调整死子':state.match?.local_first?'本机练习局数子':score.source==='katago'?'AI 数子预测':score.source==='unavailable'?'AI 暂未完成判断':'旧数子记录';
 const instruction=state.match?.result?'':!state.match?.local_first&&score.source!=='katago'?'可重试 AI 判断，或点棋块手动标出死子。':'点棋块可切换整块死活，拿不准可继续下。';
 host.append(textEl('strong',label),legend,textEl('p',instruction,'quiet'));
}
function renderMatchScore(){
 const match=state.match,proposal=match?.score_proposal;
 renderScoreMap(state.mode==='free'?(match?.result?.score||proposal):null);
 const active=state.mode==='free'&&!!match?.id&&!match.result&&!state.demo_active;
 const finish=$('finish-game');
 finish.hidden=!active||!!state.ended;
 const available=active&&state.ended&&!!(proposal||state.passes>=2);
 $('match-score-panel').hidden=!available;
 if(!available){$('match-score-detail').textContent='';return;}
 const paired=match.mode==='two_player';
 const waiting=paired&&match.result_proposal?.confirmed_by?.includes(state.profile?.id);
 $('score-heading').textContent=proposal?'核对死子和胜负 · 还没结算':'双方都停了一手，可以数子了';
 $('score-help').textContent=proposal?.uncertain?.length?`有 ${proposal.uncertain.length} 颗棋的死活待核对，暂按活棋算。点问号所在棋块调整，或继续下清楚。`:proposal?.source==='unavailable'?'暂按盘上棋子数。AI 还没判断死子，可重试或手动标记。':proposal?.source==='katago'?'AI 按双方继续下的预测标死子。请对照棋盘核对，再确认结果。':'还有死子没提走，可以继续下。';
 if(match.local_first&&proposal)$('score-help').textContent='请点棋块标记死子，核对后再确认结果。';
 $('retry-score').hidden=!!match.local_first||!proposal||proposal.source==='katago';
 $('retry-score').disabled=busy;
 $('count-match-score').hidden=!!proposal;
 $('confirm-match-score').hidden=!proposal||paired;
 $('confirm-scored-result').hidden=!proposal||!paired||!match.result_proposal||!!waiting;
 $('count-match-score').disabled=$('confirm-match-score').disabled=$('confirm-scored-result').disabled=$('continue-match').disabled=busy;
 if(!proposal){$('match-score-detail').textContent='';return;}
 let next='';
 if(waiting){
  const other=match.black?.profile_id===state.profile?.id?match.white:match.black;
  next=`请${other?.name||'另一位棋手'}用自己的学习档案打开这局确认。`;
 }
 renderScoreBreakdown($('match-score-detail'),proposal);
 if(next)$('match-score-detail').append(textEl('span',next,'score-detail-line'));
}
function observeMatchGrowth(previous,next,actionType){
 if(matchGrowthReceipt&&(next.profile?.id!==matchGrowthReceipt.profileId||next.match?.id!==matchGrowthReceipt.matchId))matchGrowthReceipt=null;
 if(!['confirm_score','confirm_result','resign'].includes(actionType)||!previous||previous.profile?.id!==next.profile?.id||previous.match?.id!==next.match?.id)return;
 const before=previous.rating?.free_play,after=next.rating?.free_play;
 if(after?.method!=='family-go-free-play-v1'||after.current_match?.id!==next.match?.id||after.current_match.status!=='awarded'||before?.current_match?.status==='awarded'||!(after.xp>before?.xp))return;
 matchGrowthReceipt={profileId:next.profile.id,matchId:next.match.id,fromLevel:before.level,toLevel:after.level};
}
function beginNextMatch(){
 selectionPending=true;selectedMode=state.match?.mode||'human_ai';
 $('match-settings').hidden=false;$('match-settings').open=true;
 render();$('match-settings').scrollIntoView({block:'nearest',behavior:'smooth'});
}
function renderFinishedMatch(){
 const result=state.mode==='free'?state.match?.result:null;
 document.querySelector('.board-card').classList.toggle('finished-match',!!result);
 if(!result)return;
 const winner=result.winner==='black'?'黑方胜':result.winner==='white'?'白方胜':'和棋';
 const score=result.score;
 const resultMethod=result.reason==='resign'?`${result.winner==='black'?'白方':'黑方'}认输`:'双方确认结果';
 const method=[score?scoreExplanation(score,state.board):resultMethod,aiSettlementText()].filter(Boolean).join(' · ');
 if(score)renderScoreBreakdown($('inline-assessment'),score);
 else $('inline-assessment').replaceChildren(textEl('strong',winner,'inline-assessment-summary'),textEl('span',resultMethod,'inline-assessment-detail'));
 $('inline-assessment').className='inline-assessment neutral';$('inline-assessment').hidden=false;
 $('assessment-summary').textContent=winner;$('assessment-explanation').textContent=method;$('assessment').hidden=false;
 $('message').hidden=true;$('inspection').textContent='';
}
function renderMatchGrowth(){
 const host=$('match-growth-summary'),growth=state.rating?.free_play;
 host.hidden=state.mode!=='free'||!state.match?.id||growth?.method!=='family-go-free-play-v1';
 if(host.hidden){host.replaceChildren();return;}
 const heading=textEl('div','','match-growth-heading');
 heading.append(textEl('strong',`成长等级 · Lv.${growth.level||1}`),textEl('span',`${growth.xp||0} 积分`));
 const progress=document.createElement('progress');progress.max=growth.next_level_xp||30;progress.value=growth.level_xp||0;progress.setAttribute('aria-label','本级下棋成长进度');
 const distance=textEl('p',`距离 Lv.${(growth.level||1)+1} 还差 ${growth.xp_to_next||0} 积分`,'quiet');
 host.replaceChildren(heading,progress,distance);
 const current=growth.current_match;
 if(current?.id===state.match.id){
  const upgraded=matchGrowthReceipt?.profileId===state.profile?.id&&matchGrowthReceipt?.matchId===state.match.id&&matchGrowthReceipt.toLevel>matchGrowthReceipt.fromLevel;
  const message=current.status==='awarded'?`这一局 +${current.points||0} 成长积分${upgraded?' · 升到 Lv.'+growth.level+' 啦！':''}`:(current.reason||'完成对局并确认结果后，更新成长积分。');
  host.append(textEl('p',message,'match-growth-result'));
 }
 if(state.match.result&&!selectionPending){const again=textEl('button','再下一局','primary');again.type='button';again.disabled=busy;again.onclick=beginNextMatch;host.append(again);}
}
function renderRating(){
 renderMatchScore();renderMatchGrowth();
 const rating=state.rating;const match=state.match;const inMatch=state.mode==='free'&&!!match;
 $('rating-title').textContent=`${state.profile?.name||'我'}的练习概览`;
 $('rating-practice').textContent=rating?`练习等级 ${rating.practice_level||1} · ${rating.practice_xp||0} XP（独立完成新题积累）`:'完成练习后逐步积累；此服务暂未提供等级统计。';
 const count=rating?.matches_played||0;const ratingScope=rating?`${rating.summary_size||state.size||9} 路 · ${rating.summary_mode==='human_ai'?'人机':'双人'} · `:'';
 const growth=rating?.free_play;$('rating-free-play').hidden=growth?.method!=='family-go-free-play-v1';$('rating-free-play').textContent=growth?.method==='family-go-free-play-v1'?`成长等级 Lv.${growth.level} · ${growth.xp} 积分 · 距离下一级还差 ${growth.xp_to_next} 分 · 已完成 ${growth.settled_matches} 局`:'';
 $('rating-summary').textContent=ratingScope+(count?`已确认 ${count} 局 · ${rating.wins||0} 胜 / ${rating.losses||0} 负 / ${rating.draws||0} 和`:'对局样本不足，胜率待评估。');
 $('rating-sizes').replaceChildren(...(rating?.by_size||[]).map(row=>{const line=textEl('p','','quiet');const played=row.matches_played||0;const rate=played?Math.round(100*(row.wins||0)/played):0;line.textContent=`${row.size} 路 · ${row.mode==='human_ai'?'人机':'双人'} · ${played} 局${played?' · 胜率 '+rate+'%':' · 胜率待评估'}${row.rating!==undefined?' · 站内评分 '+Math.round(row.rating)+(row.rated_games<5?'（暂定）':''):''}`;return line}));
 $('rating-note').textContent='练习等级记录独立完成新题的积累，不对应围棋段位。站内评分仅参考同尺寸、双方确认的人类对局；少于 5 局为暂定。人机对弈双方各落子至少 6 手，确认结果后结算。成长积分按胜、和、负分别增加 13、11、10 分。';
 $('match-result-panel').hidden=!inMatch||!!match?.result||!!match?.score_proposal;
 const result=match?.result,proposal=match?.result_proposal||match?.proposal;const winnerText=value=>value==='black'?'黑方胜':value==='white'?'白方胜':value==='draw'?'和棋':'待确认';
 $('match-result-status').textContent=result?`已登记结果：${winnerText(result.winner||result)}`:proposal?`待另一位学习者确认：${winnerText(proposal.winner)}`:'当前尚无已确认结果。请核对棋盘后登记。';
 $('match-result-panel').querySelector('summary').textContent=match?.mode==='human_ai'?'认输':'认输或登记对局结果';
 $('result-winner').hidden=$('propose-result').hidden=match?.mode==='human_ai';$('result-winner').previousElementSibling.hidden=match?.mode==='human_ai';
 $('propose-result').disabled=!!result;$('resign').disabled=!!result;$('confirm-result').hidden=!proposal||!!result||proposal.confirmed_by?.includes(state.profile?.id);
}
$('finish-game').onclick=()=>act('count_score');
$('retry-score').onclick=()=>act('count_score',{retry:true});
$('confirm-scored-result').onclick=()=>act('confirm_result');$('count-match-score').onclick=()=>act('count_score');$('confirm-match-score').onclick=()=>act('confirm_score');$('continue-match').onclick=()=>act('continue_match');
$('resign').onclick=()=>{$('resign-confirmation').hidden=false};$('cancel-resign').onclick=()=>{$('resign-confirmation').hidden=true};$('confirm-resign').onclick=()=>act('resign');
$('propose-result').onclick=()=>act('propose_result',{winner:$('result-winner').value});$('confirm-result').onclick=()=>act('confirm_result');

function explanationContext(){return state?`${state.profile?.id}:${state.context_key||JSON.stringify([state.match?.id,state.lesson?.id,state.mode,state.move_number,state.lesson_attempted,state.board,state.assessment?.review])}`:null}
function cancelExplanation(){
 clearTimeout(llmAutoTimer);
 const previous=llmRequest;if(!previous)return;
 llmRequest=null;llmBusy=false;llmAutoSeen.delete(previous.key);previous.controller.abort();
}
function currentExplanation(){
 const saved=state.llm_explanation;
 return llmResult?.profile_id===state.profile?.id&&llmResult.revision===state.revision?llmResult:saved?.profile_id===state.profile?.id&&!saved.stale?saved:null;
}
function renderLLM(){
 if(!state)return;
 if(teacherPlayback&&(teacherPlayback.key!==explanationContext()||teacherPlayback.revision!==state.revision))clearTeacherReplay();
 if(teacherPlayback?.replay.visual!=='ask')return;
 const personal=accountSession&&!accountSession.private_library;
 const result=personal?teacherPlayback.personalAnswer:currentExplanation();
 $('llm-replay').hidden=!result?.replay?.steps?.length;
 $('llm-answer').textContent=result?.text||'';
 $('llm-answer').hidden=!result?.text;
 $('personal-key').hidden=!personal;
 $('llm-mode').textContent=personal?`仅本次直连 ${PersonalTeacher.provider} · ${PersonalTeacher.model}。发送问题、棋盘和轮次，费用由你承担。密钥用后清空。`:
  '发送问题、棋局和学习概况给已配置的模型，回答保存在当前档案。';
 const error=llmError?.profile_id===state.profile?.id&&llmError.revision===state.revision?llmError:null;
 const waiting=llmBusy||!!teacherPlayback.pending;
 $('llm-status').textContent=waiting?'老师正在思考…':teacherPlayback.notice||error?.message||(result?'模型回答请结合棋盘核对。':'先在本机解答，确认后才会发送给模型。');
 $('llm-retry').hidden=!error||!!personal;$('llm-retry').disabled=waiting;
 $('llm-send').disabled=waiting;$('llm-ask').disabled=waiting;$('llm-question').disabled=waiting;
 if(waiting||result&&!$('llm-question').value)$('model-request').hidden=true;
 else if(error&&!personal)$('model-request').hidden=false;
 renderBoardChrome();
}
function scheduleExplanation(){
 // AI explanation is exclusively requested by the learner's explicit button click.
 clearTimeout(llmAutoTimer);llmAutoTimer=null;
}
async function explainCurrent(question){
 if(!state||llmBusy||!llmSettings.enabled)return;
 const revision=state.revision,profile_id=state.profile?.id,key=explanationContext();
 const current={key,revision,controller:new AbortController()};llmRequest=current;
 llmAutoSeen.add(key);llmBusy=true;llmError=null;renderLLM();
 try{
  const result=await request('/api/llm/explain',{method:'POST',body:JSON.stringify({revision,trigger:'manual',...(question?{question}:{})}),timeoutMs:70000,signal:current.controller.signal});
  if(llmRequest===current&&state&&!result.stale&&explanationContext()===key&&state.revision===revision&&result.revision===revision&&result.profile_id===profile_id){llmResult=result;$('llm-question').value='';
   if(result.replay?.steps?.length&&$('teacher-dialog').open&&!$('explain-panel').hidden)openTeacherReplay({...result,replay:VisualTeacher.replay(result.replay)});}
 }catch(error){
  if(!error.cancelled&&llmRequest===current&&state&&explanationContext()===key&&state.revision===revision)llmError={revision,profile_id,message:error.status===400?error.message:'这次模型讲解暂时没有完成，请重试。'};
 }finally{
  if(llmRequest===current){llmRequest=null;llmBusy=false;renderLLM()}
 }
}
function resetTeacherQuestion(){
 teacherPlayback?.pending?.abort();
 $('llm-question').value='';$('personal-key').value='';
 $('model-request').hidden=true;$('explain-panel').hidden=true;
 $('llm-answer').textContent='';$('llm-status').textContent='';
}
function clearTeacherReplay(){
 if(teacherPlayback?.replay.guide&&state?.computer_turn)scheduleComputer();
 const wasInline=!!teacherPlayback?.inline;
 resetTeacherQuestion();
 stopTeacherVoice();
 clearTimeout(teacherTimer);
 teacherPlayback=null;
 document.body?.classList?.remove('inline-teacher-playing');
 const dialog=$('teacher-dialog');
 if(dialog.open)dialog.close();
 $('teacher-board').replaceChildren();
 $('order-results')?.replaceChildren();
 $('teacher-variations').replaceChildren();
 $('inline-teacher-variations')?.replaceChildren();
 $('teacher-legend').replaceChildren();
 $('inline-teacher-replay').hidden=true;
 for(const id of ['teacher-answer','teacher-progress','teacher-move','teacher-reason','teacher-outcome'])$(id).textContent='';
 for(const id of ['inline-teacher-progress','inline-teacher-move','inline-teacher-reason'])if($(id))$(id).textContent='';
 if(wasInline&&state)render();
}
function openTeacherReplay(result){
 const replay=result?.replay;
 if(!replay?.steps?.length||!state)return;
 if(typeof resetTeacherQuestion==='function')resetTeacherQuestion();
 const inline=!!replay.guide;
 teacherPlayback={replay,inline,question:!!result.question||!!result.text,example:0,index:1,playing:false,key:explanationContext(),revision:state.revision};
 document.body?.classList?.toggle('inline-teacher-playing',inline);
 $('teacher-dialog').setAttribute('data-order',String(!!replay.sections));
 $('teacher-title').textContent=replay.title||'棋盘讲解';
 $('teacher-answer').textContent=result.text||'';
 $('teacher-summary').hidden=!result.text;
 $('teacher-summary').open=false;
 const variations=replay.sections||[{title:replay.label||'这样下'},...(replay.examples||[])];
 const variationsNode=inline?$('inline-teacher-variations'):$('teacher-variations');
 variationsNode.hidden=variations.length<2;
 variationsNode.replaceChildren(...variations.map((variation,index)=>{
  const button=textEl('button',variation.title,'secondary');
  button.type='button';
  button.onclick=replay.sections?()=>teacherStepBy(variation.index-teacherPlayback.index):()=>selectTeacherExample(index);
  return button;
 }));
 if(inline){
  $('inline-teacher-replay').hidden=false;
  $('next-action-card').hidden=true;
  $('board-teacher').hidden=true;
  document.querySelector('.board-actions').hidden=true;
 }else if(!$('teacher-dialog').open)$('teacher-dialog').showModal();
 selectTeacherExample(0);
 if(replay.visual==='ask')renderLLM();
}
function teacherLine(){
 const {replay,example}=teacherPlayback;
 return example===0?replay:replay.examples[example-1];
}
function selectTeacherExample(example){
 clearTimeout(teacherTimer);
 if(!teacherPlayback)return;
 teacherPlayback.example=example;
 teacherPlayback.index=example?1:teacherPlayback.replay.start||1;
 teacherPlayback.revealed=null;
 teacherPlayback.playing=!!teacherPlayback.replay.auto&&!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 teacherPlayback.original=false;
 const line=teacherLine(),size=teacherPlayback.replay.size;
 const points=line.steps.flatMap(step=>[...(step.marks||[]),...(step.move?[step.move]:[])]);
 teacherPlayback.bounds=lessonBoardBounds({...state,lesson:teacherPlayback.replay.sample?{}:state.lesson,initial_board:line.initial_board,board:line.initial_board,
  size,moves:[],marks:points});
 const variations=teacherPlayback?.inline?$('inline-teacher-variations'):$('teacher-variations');
 Array.from(variations?.children||[]).forEach((button,index)=>{
  button.setAttribute('aria-pressed',String(index===example));
 });
 renderTeacherStep();
}
function renderTeacherLegend(step){
 const entries=step?.legend?.length?step.legend:[];
 if(!entries.length){
  const marks=new Map();
  for(const mark of step?.marks||[]){
   const label=mark.label||'标记';
   if(/^\d+$/.test(label))continue;
   if(!marks.has(label))marks.set(label,[]);
   marks.get(label).push(cols[mark.x]+(teacherPlayback.replay.size-mark.y));
  }
  for(const [label,points]of marks){
   entries.push({label:label==='△'?'圈':label,text:label==='气'?'紧挨着棋子的空点，斜角不算。':label==='△'?'一起数气的棋子。':points.join('、')+' 的标记。'});
  }
 }
 $('teacher-legend').hidden=!entries.length;
 $('teacher-legend').replaceChildren(...entries.map(entry=>{
  const item=document.createElement('li'),label=textEl('strong',entry.label||'标记');
  const eye=/^眼\d+$/.test(entry.label),mark=eye?step.marks?.find(mark=>mark.label===entry.label):null;
  const text=mark?cols[mark.x]+(teacherPlayback.replay.size-mark.y):entry.text;
  if(mark)item.className='eye-marker';
  item.append(label,document.createTextNode(' '+text));
  return item;
 }));
}
function guidePoint(x,y){
 const session=teacherPlayback;
 if(!session?.replay.follow)return;
 const step=teacherLine().steps[session.index-1];
 if(!step?.expected)return;
 if(step.expected.x===x&&step.expected.y===y){
  teacherStepBy(1);
  const next=teacherLine().steps[session.index];
  if(next?.move&&!next.example&&!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
   session.replyAt=session.index;
   scheduleTeacherStep(session,3200);
  }
  return;
 }
 const where=cols[x]+(step.board.length-y);
 const seen=new Set(teacherLine().steps.slice(0,session.index).map(frame=>GoBoardRules.boardKey(frame.board)));
 const move={x,y,color:step.expected.color};
 const trial=GoBoardRules.play(step.board,move,move.color,seen);
 const comparison=trial.board&&step.number===1&&VisualTeacher.orderLesson?.(session.replay.orderSource,[move]);
 const button=session.inline?$('inline-teacher-order'):$('guide-order');
 if(button){
  button.hidden=!comparison;
  button.onclick=comparison?()=>openTeacherReplay({replay:comparison}):null;
 }
 if(comparison&&button){
  (session.inline?$('inline-teacher-reason'):$('teacher-reason')).textContent=comparison.tip;
  speakTeacher(comparison.tip);
  return;
 }
 const tactic=trial.board&&globalThis.MoveTactics?.describe(step.board,trial.board,move,seen);
 let hint='这次先跟参考走法练。';
 if(tactic)hint=tactic.title+'。'+tactic.text;
 else if(trial.reason==='suicide')hint='这里下完没气，也提不走对方。';
 else if(trial.reason==='repetition')hint='这里会重复之前的棋形。';
 const reason=session.inline?$('inline-teacher-reason'):$('teacher-reason');
 reason.textContent='如果下在 '+where+'，'+hint+'回到这一步，'+step.text;
 speakTeacher(reason.textContent);
}
function renderInlineGuideStep(step,last){
 const session=teacherPlayback,{replay,index}=session;
 const {move,number,expected}=step,following=replay.follow;
 const waiting=following&&!!expected,reveal=expected&&(!following||session.revealed===index);
 const next=replay.steps[index],point=expected||move,yourTurn=following&&next?.expected;
 const label=point&&!point.pass?(point.color===1?'黑':'白')+' '+cols[point.x]+(replay.size-point.y):'';
 const marks=reveal?[{...expected,label:'↓'},...step.marks]:step.marks;
 $('inline-teacher-progress').textContent=step.example?`后续举例 · 第 ${number-replay.total} / 2 手`:replay.canFollow?`参考走法 · 第 ${number} / ${replay.total} 手`:'参考答案';
 $('inline-teacher-move').textContent=expected?(reveal?'看箭头 · '+label:step.heading):step.example?'假如这样走 · '+label:label||'看棋盘上的标记';
 $('inline-teacher-reason').textContent=reveal&&following?'点箭头处的 '+label.slice(2)+'，看看棋形怎么变。':step.text;
 if(yourTurn){
  $('inline-teacher-move').textContent=label+' · 轮到你了';
  $('inline-teacher-reason').textContent=step.text+' '+next.text;
 }
 if(step.tactic)$('inline-teacher-move').textContent=label+' · '+step.tactic+(yourTurn?' · 轮到你了':'');
 $('inline-teacher-prev').hidden=index<=1;
 $('inline-teacher-prev').disabled=index<=1;
 $('inline-teacher-next').hidden=last;
 $('inline-teacher-next').disabled=false;
 if(waiting)$('inline-teacher-next').textContent=reveal?'帮我下':'提示落点';
 else if(next?.example&&!step.example)$('inline-teacher-next').textContent='看后续举例';
 else if(yourTurn)$('inline-teacher-next').textContent='提示落点';
 else if(next?.move&&next.move.color!==state.initial_player)$('inline-teacher-next').textContent='看对手应手';
 else $('inline-teacher-next').textContent='下一步';
 $('inline-teacher-auto').hidden=following||replay.steps.length===1;
 $('inline-teacher-auto').textContent=session.playing?'Ⅱ 暂停':last?'↻ 再看一次':'▶ 自动演示';
 $('inline-teacher-auto').setAttribute('aria-pressed',String(session.playing));
 $('inline-teacher-mode').hidden=!replay.canFollow;
 $('inline-teacher-mode').textContent=following?'看答案演示':'我来跟着下';
 const boardMarks=yourTurn?[...next.marks,...marks]:marks;
 const pick=yourTurn?(x,y)=>{teacherStepBy(1);guidePoint(x,y);}:waiting?guidePoint:null;
 renderBoard({inline:true,view:{size:replay.size,board:step.board,marks:boardMarks},bounds:session.bounds,move,index:number,inspect:!!move,pick});
}
function renderGuideStep(step,last){
 const session=teacherPlayback,{replay,index}=session;
 const {move,number,expected}=step,following=replay.follow;
 const waiting=following&&!!expected,reveal=expected&&(!following||session.revealed===index);
 const next=replay.steps[index],point=expected||move;
 const yourTurn=following&&next?.expected;
 const label=point&&!point.pass?(point.color===1?'黑':'白')+' '+cols[point.x]+(replay.size-point.y):'';
 const marks=reveal?[{...expected,label:'↓'},...step.marks]:step.marks;
 $('teacher-progress').textContent=step.example?`后续举例 · 第 ${number-replay.total} / 2 手`:replay.canFollow?
  `参考走法 · 第 ${number} / ${replay.total} 手`:'参考答案';
 $('teacher-move').textContent=expected?(reveal?'看箭头 · '+label:step.heading):
  step.example?'假如这样走 · '+label:label||'看棋盘上的标记';
 $('teacher-reason').textContent=reveal&&following?'点箭头处的 '+label.slice(2)+'，看看棋形怎么变。':step.text;
 if(yourTurn){
  $('teacher-move').textContent=label+' · 轮到你了';
  $('teacher-reason').textContent=step.text+' '+next.text;
 }
 if(step.tactic)$('teacher-move').textContent=label+' · '+step.tactic+(yourTurn?' · 轮到你了':'');
 $('teacher-original').hidden=true;
 $('teacher-next').hidden=last;
 if(waiting)$('teacher-next').textContent=reveal?'帮我下':'提示落点';
 else if(next?.example&&!step.example)$('teacher-next').textContent='看后续举例';
 else if(yourTurn)$('teacher-next').textContent='提示落点';
 else if(next?.move&&next.move.color!==state.initial_player)$('teacher-next').textContent='看对手应手';
 $('teacher-auto').hidden=following||replay.steps.length===1;
 $('guide-mode').hidden=!replay.canFollow;
 $('guide-mode').textContent=following?'看答案演示':'我来跟着下';
 $('guide-retry').hidden=!last;
 const boardMarks=yourTurn?[...next.marks,...marks]:marks;
 const pick=yourTurn?(x,y)=>{teacherStepBy(1);guidePoint(x,y);}:waiting?guidePoint:null;
 renderBoard({view:{size:replay.size,board:step.board,marks:boardMarks},bounds:session.bounds,move,index:number,
  inspect:!!move,pick});
}
function renderOrderResults(results,size,pivot=results[1].frame.move){
 const points=results.flatMap(({frame})=>[frame.move,...frame.marks]);
 // Both diagrams use the same window, including a row of surrounding stones.
 function range(axis){
  const values=points.map(point=>point[axis]);
  const min=Math.min(...values),max=Math.max(...values);
  const width=Math.min(size,Math.max(5,max-min+3));
  const start=Math.max(0,Math.min(size-width,Math.floor((min+max-width+1)/2)));
  return [start,start+width-1];
 }
 const [minX,maxX]=range('x'),[minY,maxY]=range('y');
 $('order-results').replaceChildren(...results.map(({label,frame},index)=>{
  const figure=document.createElement('figure');
  const root=svg('svg',{viewBox:'0 0 540 540',role:'img'});
  const view={board:frame.board,marks:frame.marks,last_move:frame.move,size};
  renderBoard({root,prefix:'order-'+index+'-',result:true,pivot,view,bounds:{minX,maxX,minY,maxY}});
  root.setAttribute('aria-label',label+'。'+frame.text);
  figure.append(textEl('figcaption',label),root);
  return figure;
 }));
}
function renderOrderStep(step,last){
 const {replay,index}=teacherPlayback;
 const section=last?2:index<replay.sections[1].index?0:1;
 Array.from($('teacher-variations').children).forEach((button,i)=>{
  button.setAttribute('aria-pressed',String(section===i));
 });
 const nextSection=replay.sections[section+1];
 const label=section===0?'一种应法':step.number>3?'后续举例':'参考走法';
 $('teacher-progress').textContent=last?step.note:label+' · 第 '+step.number+' / '+(nextSection.index-replay.sections[section].index)+' 手';
 $('teacher-original').hidden=true;
 $('teacher-next').hidden=last;
 if(nextSection?.index===index+1)$('teacher-next').textContent=section===0?'接着看'+nextSection.title:'对比结果';
 $('guide-actions').hidden=!last;
 $('guide-mode').hidden=false;
 $('guide-mode').textContent='跟着老师下';
 $('guide-retry').hidden=false;
 if(last)renderOrderResults(step.results,replay.size,step.pivot);
}
function renderTeacherStep(){
 clearTimeout(teacherTimer);
 if(!teacherPlayback)return;
 teacherPlayback.replyAt=null;
 const line=teacherLine(),{replay,bounds,index,original}=teacherPlayback;
 const showOriginal=original||index===0;
 const step=showOriginal?null:line.steps[index-1],move=step?.move,last=index===line.steps.length;
 if($('order-results')){
  $('order-results').hidden=!step?.results;
  $('teacher-position').hidden=!!step?.results;
 }
 if($('guide-order')){
  $('guide-order').hidden=true;
  $('guide-order').onclick=null;
 }
 const color=move?.color===1?'黑':'白',single=line.steps.length===1;
 const position=move?(move.pass?'停一手':cols[move.x]+(replay.size-move.y)):'';
 $('teacher-outcome').textContent=line.outcome||'';
 $('teacher-outcome').hidden=!line.outcome||last&&!showOriginal;
 $('teacher-progress').textContent=showOriginal?'落子前':single?'落子后':'第 '+index+' / '+line.steps.length+' 步';
 $('teacher-move').textContent=step?.heading||(move?color+'棋 · '+position:showOriginal?'先看原来的棋形':'看棋形');
 $('teacher-reason').textContent=step?.text||line.description||'先看看原来的空点和棋子，再看这一手改变了哪里。';
 $('teacher-original').textContent=showOriginal?'回到讲解':'看原局';
 $('teacher-original').setAttribute('aria-pressed',String(showOriginal));
 $('teacher-prev').hidden=single||showOriginal;
 $('teacher-next').hidden=single||showOriginal;
 $('teacher-auto').hidden=single||showOriginal;
 $('teacher-prev').disabled=index<=1;
 $('teacher-next').disabled=last;
 $('teacher-next').textContent='下一步';
 $('guide-actions').hidden=!replay.guide||line!==replay;
 if(last)teacherPlayback.playing=false;
 $('teacher-auto').textContent=teacherPlayback.playing?'Ⅱ 暂停':last?'↻ 再看一次':'▶ 自动演示';
 $('teacher-auto').setAttribute('aria-pressed',String(teacherPlayback.playing));
 const interactive=replay.visual&&replay.visual!=='why';
 $('teacher-tools').hidden=!interactive;
 $('teacher-switch').hidden=!replay.source?.steps?.length;
 $('teacher-show').hidden=!replay.counter||step?.complete;
 $('teacher-reset').hidden=replay.visual==='ask';
 $('teacher-reset').textContent=replay.counter?'重新数':'回到起点';
 $('explain-panel').hidden=replay.visual!=='ask';
 $('teacher-original').hidden=!!interactive||!!replay.tactics;
 if(interactive)$('teacher-progress').textContent=replay.visual==='try'?'试下 · 不计入原局':'点棋子数气 · 点空位试下';
 if(replay.counter)$('teacher-progress').textContent='点空点数气 · 点棋子换一块';
 if(step?.phase)$('teacher-progress').textContent=`${step.phase} · ${index} / ${line.steps.length}${move?' · '+color+' '+position:''}`;
 renderTeacherLegend(replay.sections||replay.guide&&!step.legend?.length?null:replay.visual?{...step,marks:step?.marks?.filter(mark=>!['↓','×','气','△'].includes(mark.label))}:step);
 const view={size:replay.size,board:step?.board||line.initial_board,marks:step?.marks||[]};
 if(replay.sections)renderOrderStep(step,last);
 if(replay.guide&&line===replay){
  if(teacherPlayback.inline)renderInlineGuideStep(step,last);
  else renderGuideStep(step,last);
 }
 else if(!step?.results)renderBoard({view,bounds,move,index:step?.number||index,tactics:replay.tactics,inspect:!!replay.visual,pick:replay.visual?pickTeacherPoint:null});
 if(typeof speakTeacher==='function')readTeacherStep();
}
function readTeacherStep(){
 const session=teacherPlayback;
 const silent=session.question||session.replay.visual==='ask';
 const reason=session.inline?$('inline-teacher-reason'):$('teacher-reason');
 updateTeacherVoice();
 stopTeacherVoice();
 const current=teacherLine().steps[session.index-1];
 const introduction=current?.tactic&&!session.original?moveLabel(current)+'，':'';
 session.narration=silent?null:speakTeacher(introduction+reason.textContent);
 if(session.playing){
  const step=teacherLine().steps[session.index-1];
  const delay=step?.phase==='落子前'?3400:Math.max(4500,Math.min(16000,(reason.textContent.length+8)*235));
  scheduleTeacherStep(session,delay);
 }else if(session.replyAt===session.index)scheduleTeacherStep(session,3200);
}
function scheduleTeacherStep(session,delay){
 clearTimeout(teacherTimer);
 const index=session.index,voice=session.narration;
 function schedule(ms){
  if(teacherPlayback!==session||session.index!==index||session.narration!==voice)return;
  teacherTimer=setTimeout(()=>{
   if(teacherPlayback!==session||session.index!==index||(!session.inline&&!$('teacher-dialog').open)||document.hidden)return;
   if(session.playing){
    session.index++;
    renderTeacherStep();
   }else if(session.replyAt===index){
    teacherStepBy(1);
   }
  },ms);
 }
 if(voice)voice.then(result=>{
  if(result!==false)schedule(result?650:delay);
 });
 else schedule(delay);
}
function teacherStepBy(delta){
 if(!teacherPlayback)return;
 teacherPlayback.playing=false;
 teacherPlayback.original=false;
 teacherPlayback.index=Math.max(1,Math.min(teacherLine().steps.length,teacherPlayback.index+delta));
 renderTeacherStep();
}
$('llm-replay').onclick=()=>{const result=currentExplanation();if(result?.replay)openTeacherReplay({...result,replay:VisualTeacher.replay(result.replay)});};
$('teacher-original').onclick=()=>{
 if(!teacherPlayback)return;
 teacherPlayback.playing=false;
 teacherPlayback.original=!teacherPlayback.original;
 renderTeacherStep();
};
$('teacher-prev').onclick=()=>teacherStepBy(-1);
$('teacher-next').onclick=()=>{
 const session=teacherPlayback;
 if(session?.replay.follow&&teacherLine().steps[session.index]?.expected){
  session.revealed=session.index+1;
  teacherStepBy(1);
 }else if(session?.replay.follow&&teacherLine().steps[session.index-1]?.expected&&session.revealed!==session.index){
  session.revealed=session.index;
  renderTeacherStep();
 }else teacherStepBy(1);
};
$('guide-mode').onclick=()=>{
 const replay=teacherPlayback?.replay;
 if(replay?.sections){
  clearTeacherReplay();
  act('hint',{guide:true,follow:true});
  return;
 }
 if(!replay?.guide)return;
 replay.follow=!replay.follow;
 replay.auto=!replay.follow;
 replay.start=1;
 replay.title=replay.follow?'跟着老师下':'答案演示';
 openTeacherReplay({replay});
};
$('guide-retry').onclick=()=>{
 if(!teacherPlayback?.replay.guide&&!teacherPlayback?.replay.sections)return;
 clearTeacherReplay();
 if(state.lesson_attempted||state.moves?.length)act('retry');
 else{
  selectedPoints=[];selectedAnswer=null;inspection=null;
  render();
  showView('board',{focus:true});
 }
};
$('teacher-auto').onclick=()=>{
 if(!teacherPlayback)return;
 const restart=teacherPlayback.index===teacherLine().steps.length;
 if(teacherPlayback.playing){
  teacherPlayback.playing=false;
  teacherPlayback.narration=null;
  clearTimeout(teacherTimer);
  stopTeacherVoice();
  $('teacher-auto').textContent='▶ 继续演示';
  $('teacher-auto').setAttribute('aria-pressed','false');
  return;
 }
 teacherPlayback.playing=true;
 teacherPlayback.original=false;
 if(restart)teacherPlayback.index=1;
 else if(teacherPlayback.playing)teacherPlayback.index++;
 renderTeacherStep();
};
function toggleTeacherGuideMode(){
 const replay=teacherPlayback?.replay;
 if(replay?.sections){
  clearTeacherReplay();
  act('hint',{guide:true,follow:true});
  return;
 }
 if(!replay?.guide)return;
 replay.follow=!replay.follow;
 replay.auto=!replay.follow;
 replay.start=1;
 replay.title=replay.follow?'跟着老师下':'答案演示';
 openTeacherReplay({replay});
}
$('inline-teacher-prev').onclick=()=>teacherStepBy(-1);
$('inline-teacher-next').onclick=()=>{
 const session=teacherPlayback;
 if(session?.replay.follow&&teacherLine().steps[session.index]?.expected){
  session.revealed=session.index+1;
  teacherStepBy(1);
 }else if(session?.replay.follow&&teacherLine().steps[session.index-1]?.expected&&session.revealed!==session.index){
  session.revealed=session.index;
  renderTeacherStep();
 }else teacherStepBy(1);
};
$('inline-teacher-auto').onclick=()=>{
 if(!teacherPlayback)return;
 const restart=teacherPlayback.index===teacherLine().steps.length;
 if(teacherPlayback.playing){
  teacherPlayback.playing=false;
  teacherPlayback.narration=null;
  clearTimeout(teacherTimer);
  stopTeacherVoice();
  renderTeacherStep();
  return;
 }
 teacherPlayback.playing=true;
 teacherPlayback.original=false;
 if(restart)teacherPlayback.index=1;
 else teacherPlayback.index++;
 renderTeacherStep();
};
$('inline-teacher-mode').onclick=toggleTeacherGuideMode;
$('inline-teacher-exit').onclick=clearTeacherReplay;
$('teacher-dialog').addEventListener('cancel',resetTeacherQuestion);
document.querySelector('[data-close-dialog="teacher-dialog"]').onclick=clearTeacherReplay;
$('teacher-dialog').addEventListener('close',()=>{if(!$('teacher-dialog').open)clearTeacherReplay();});
$('teacher-summary').addEventListener('toggle',()=>{
 if($('teacher-summary').open&&teacherPlayback?.playing)teacherStepBy(0);
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&teacherPlayback?.playing)teacherStepBy(0);});

function fillLLMSettings(){
 $('llm-base').value=llmSettings.base_url||'';$('llm-model').value=llmSettings.model||'';$('llm-enabled').checked=!!llmSettings.enabled;
 $('llm-key').value='';$('llm-key-status').textContent=llmSettings.has_api_key?'已保存密钥，留空可保留；更换服务地址后需重新填写。':'尚未保存 API Key。';renderLLM();
}
async function loadLLMSettings(){if(accountSession&&!accountSession.private_library){llmSettings={enabled:false};renderLLM();return;}const epoch=authEpoch;try{const settings=await request('/api/llm/settings');if(epoch!==authEpoch||!authenticated)return;llmSettings=settings;if(cloudMode)renderLLM();else fillLLMSettings()}catch(error){if(epoch===authEpoch){$('llm-settings-status').textContent='模型状态暂时无法读取；规则讲解仍可用。';renderLLM()}}}
function settingsPending(value){llmSettingsBusy=value;$('llm-save').disabled=value;$('llm-test').disabled=value;}
function recordTeacherHelp(){
 if(!needsInspectionHelp(state)||!firstOccupiedPoint(state.board))return;
 pendingInspectionHelp.add(inspectionHelpKey(state));storePendingInspectionHelp();
}
function openVisualTeacher(mode){
 if(!state||sandbox||state.demo_active||state.match?.mode==='two_player')return;
 const replay=VisualTeacher.lesson(state,mode);
 if(mode==='why'&&replay.auto)recordTeacherHelp();
 openTeacherReplay({replay});
}
function pickTeacherPoint(x,y){
 const session=teacherPlayback;
 if(!session||session.pending||llmBusy)return;
 const line=teacherLine(),point={x,y},mode=session.replay.visual;
 const current=session.original?line.initial_board:line.steps[session.index-1].board;
 if(session.replay.counter){
  if(current[y][x]){
   session.replay.counter=VisualTeacher.counting(current,point);
   line.steps[0]=session.replay.counter.start;
  }else{
   recordTeacherHelp();
   line.steps[0]=session.replay.counter.tap(point);
  }
  renderTeacherStep();
  return;
 }
 const inspection=VisualTeacher.inspect(mode==='ask'?state.board:current,point);
 if(mode==='why'&&!inspection)return;
 const frame=inspection||session.replay.trial.tryAt(point);
 if(!frame)return;
 recordTeacherHelp();
 session.playing=false;
 clearTimeout(teacherTimer);
 if(mode==='why'){
  renderBoard({view:{size:current.length,board:current,marks:frame.marks},bounds:session.bounds,inspect:true,pick:pickTeacherPoint});
  $('teacher-move').textContent=frame.heading;$('teacher-reason').textContent=frame.text;
  speakTeacher(frame.text);
  $('teacher-auto').textContent='▶ 继续演示';$('teacher-auto').setAttribute('aria-pressed','false');
  $('teacher-legend').hidden=true;
  return;
 }
 if(mode==='ask'){
  $('personal-key').value='';
  session.point=GoBoardRules.coord(point,current.length);
  session.notice=`已选 ${session.point}，可以接着问这一步。`;
  $('model-request').hidden=true;
  renderLLM();
 }
 if(!session.start)session.start=line.steps[0];
 if(mode==='try'&&frame.move)session.tried=frame;
 line.steps[0]=frame;
 renderTeacherStep();
}
$('teacher-reset').onclick=()=>{
 if(!teacherPlayback)return;
 if(teacherPlayback.replay.counter){
  const point=teacherPlayback.replay.counter.start.marks[0];
  return pickTeacherPoint(point.x,point.y);
 }
 teacherPlayback.tried=null;
 if(teacherPlayback.start)teacherLine().steps[0]=teacherPlayback.start;
 renderTeacherStep();
};
$('teacher-show').onclick=()=>{
 const counter=teacherPlayback?.replay.counter;
 if(!counter)return;
 recordTeacherHelp();
 teacherLine().steps[0]={...counter.show(),complete:true};
 renderTeacherStep();
};
$('teacher-switch').onclick=()=>{
 const {source}=teacherPlayback.replay,frame=teacherPlayback.tried;
 const replay=VisualTeacher.replay(source);
 if(frame)replay.examples.unshift({title:'我的试下',initial_board:source.initial_board,steps:[frame]});
 openTeacherReplay({replay});
};
$('llm-question').oninput=()=>{$('model-request').hidden=true;$('personal-key').value='';};
window.addEventListener('pagehide',()=>{if(teacherPlayback?.replay.visual==='ask')clearTeacherReplay();});
$('llm-question-form').onsubmit=event=>{
 event.preventDefault();
 const session=teacherPlayback,question=$('llm-question').value.trim();
 if(!question||!session||session.pending||llmBusy)return;
 recordTeacherHelp();
 const address=question.match(/([A-HJ-T])([1-9]|1[0-9])(?!\d)/i);
 if(address){
  const x=cols.indexOf(address[1].toUpperCase()),y=state.board.length-Number(address[2]);
  if(state.board[y]?.[x]==null){$('llm-status').textContent='这个坐标不在棋盘内。';return;}
  pickTeacherPoint(x,y);
 }
 if(/^(为什么这样下|换个走法试试|讲简单一点)[？?！!。]*$/.test(question)){
  return openVisualTeacher(question.startsWith('为什么')?'why':question.startsWith('换')?'try':'simple');
 }
 const counting=/几口气|多少(口)?气|数气/.test(question);
 if(counting&&!session.point){
  session.notice='点棋盘上的一颗棋子，我来圈出它的气。';
 }else if(counting){
  session.notice=`${session.point} · ${teacherLine().steps[0].heading}`;
 }else if(!llmSettings.enabled&&(!accountSession||accountSession.private_library)){
  session.notice='这里尚未配置语言模型。可以在棋盘上点子数气或试下。';
 }else{
  session.notice='这类问题可以请语言模型解释。';
  $('model-request').hidden=false;
 }
 renderLLM();
};
async function sendTeacherQuestion(){
 const session=teacherPlayback,question=$('llm-question').value.trim();
 if(!session||session.replay.visual!=='ask'||!question||session.pending||llmBusy)return;
 const prompt=(session.point?`关于原局的 ${session.point}：${question}`:question).slice(0,1000);
 session.notice='';
 if(!accountSession||accountSession.private_library)return explainCurrent(prompt);
 const key=$('personal-key').value.trim();
 if(!key){$('llm-status').textContent='请先填写自己的 API Key。';return;}
 $('personal-key').value='';
 session.pending=new AbortController();
 const timeout=setTimeout(()=>session.pending?.abort(),60000);
 renderLLM();
 try{
  const text=await PersonalTeacher.ask({key,question:prompt,board:state.board,toPlay:state.to_play,signal:session.pending.signal});
  if(teacherPlayback!==session)return;
  session.personalAnswer={text};$('llm-question').value='';
 }catch{
  if(teacherPlayback===session){session.notice='本次未取得回答，请检查密钥和网络。';$('model-request').hidden=false;}
 }finally{
  clearTimeout(timeout);
  session.pending=null;
  if(teacherPlayback===session)renderLLM();
 }
}
$('llm-send').onclick=sendTeacherQuestion;
$('llm-retry').onclick=sendTeacherQuestion;
$('llm-settings-form').onsubmit=async e=>{
 e.preventDefault();if(cloudMode||llmSettingsBusy)return;settingsPending(true);$('llm-settings-status').textContent='正在保存…';
 try{llmSettings=await request('/api/llm/settings',{method:'POST',body:JSON.stringify({revision:state?.revision,base_url:$('llm-base').value.trim(),model:$('llm-model').value.trim(),api_key:$('llm-key').value,enabled:$('llm-enabled').checked})});await refresh();fillLLMSettings();llmAutoSeen.clear();llmError=null;$('llm-settings-status').textContent=llmSettings.enabled?'设置已保存，可点击按钮请求 AI 讲解。':'设置已保存，当前使用本地反馈。';}
 catch(error){$('llm-settings-status').textContent='设置未保存，请检查服务地址与模型名后重试。';}
 finally{$('llm-key').value='';settingsPending(false);renderLLM()}
};
$('llm-test').onclick=async()=>{
 if(cloudMode||llmSettingsBusy)return;settingsPending(true);$('llm-settings-status').textContent='正在测试已保存的连接（不发送棋盘）…';
 try{const result=await request('/api/llm/test',{method:'POST',body:'{}',timeoutMs:30000});$('llm-settings-status').textContent=result.ok?'连接测试通过。':'连接测试未通过，请核对已保存的地址、模型和密钥。';}
 catch(error){$('llm-settings-status').textContent='连接测试未完成，请核对已保存的地址、模型和密钥。';}
 finally{settingsPending(false)}
};

let teachingVideos=[],teachingVideosPromise=null,teachingVideosFailed=false,teachingVideosLoaded=false,teachingVideosCheckedAt=0;
const videoTopicNames={liberties:'气与提子',capture:'吃子技巧',escape:'逃子',atari:'打吃',connect:'连接',connection:'连接',cut:'分断',cutting:'分断',eyes:'眼与做活',life_death:'死活',tsumego:'死活',ladder:'征子',net:'枷吃',snapback:'倒扑',ko:'劫',rules:'基本规则',opening:'布局',endgame:'官子',double_atari:'双打吃',gate:'关门吃',connection_trap:'接不归',edge_chase:'边线追吃',life_shapes:'基本死活形',hug:'抱吃',wedge:'挖吃'};
Object.assign(videoTopicNames,{capture_race:'攻杀与对杀',eye_vs_no_eye:'有眼杀无眼',extend_liberties:'延气',squeeze:'滚打包收',golden_rooster:'金鸡独立',rat_steals_oil:'老鼠偷油',big_head_ghost:'大头鬼',under_the_stones:'倒脱靴'});
Object.assign(videoTopicNames,{make_eyes:'做眼',destroy_eyes:'破眼',enlarge_eyes:'扩大眼位',vital_point:'占据要点',three_space_eyes:'三格眼位',four_space_eyes:'四格眼位',straight_bent_four:'直四曲四',five_six_space_eyes:'五格六格眼位',swell_kill:'胀死牛',loose_ladder:'宽征（缓征）',kaodan:'靠单',second_line:'吃二线子',third_line:'吃三线子',make_net:'制造枷吃',make_snapback:'制造倒扑',counter_mistake:'反击错着'});
Object.assign(videoTopicNames,{smother:'闷吃',make_smother:'制造闷吃',first_line:'吃一线子',two_liberties:'二气对杀',three_liberties:'三气对杀',alive_dead:'活棋与死棋'});
function course(prompt,...ids){return {prompt,ids};}
function review(prompt,...ids){return {prompt,ids,review:true};}
const foundationCourses={
 '数气与提子':course('棋子旁边能呼吸的空点叫「气」。沿着线找，斜角不算，同一个空点只数一次。','chen-2'),
 '连接':course('用手指从一颗 ▲ 出发，只沿着黑棋走。哪里还缺一颗，就能走到伙伴身边？','wang-23','chen-53'),
 '分断':course('先替白棋想一想，它最想下在哪里连起来？黑棋能先抢到吗？','intro-049','wang-24'),
 '双打吃':course('两块白棋各有两口气。找它们共用的一口气，能让两边一起喊救命吗？','intro-061','chen-8'),
 '制造双打吃':course('还不能同时打吃两边。先逼一边逃跑，等它靠近另一块，再找共用的气。','intro-103','intro-097'),
 '征吃':course('白棋每逃一步，就从另一边打吃。想一想，怎样让它像走楼梯一样拐弯？','chen-12'),
 '制造征吃':course('先看看直接追会不会让白棋跑掉。能不能先逼它走一步，再开始拐着追？','wang-04'),
};
const chapterCourses={
 'beginner-tesuji':{
  '闷吃':course('闷吃，就是把对方逼到跑一步也长不出气的地方。先数一数，它能往哪儿跑？','andy-smother','smother-v1'),
  '制造闷吃':course('现在还闷不住。先打吃一下，等它应手，哪一块就跑不掉了？','zhou-make-smother','make-smother-v1'),
  '枷吃':course('这次先别贴着追。隔开一步，能把几条逃跑的路一起拦住吗？','chen-11','sha-22','net'),
  '制造枷吃':course('如果现在张网还有缺口，能先打吃，逼它往网里跑吗？','wang-05'),
  '逃子':course('往两边各试着走一步，哪边能多长出几口气？','sha-02','chen-52','peiqi-4'),
  '杀棋':review('数一数白棋的气。哪一块快被提走了？','atari-capture','sha-11'),
  '倒扑':course('先送一颗子。对方提走后，连在一起的大块棋还剩几口气？','chen-14','snapback'),
  '制造倒扑':course('能先打吃让对方接上，再送一颗子，下一手提回更多吗？','wang-06'),
  '接不归':course('让两块棋试着接起来。接完以后还能再跑吗？','chen-15','connection-trap','peiqi-12'),
  '倒扑和接不归':course('把对方的两种回答都想一遍。它提掉一颗会怎样？它接上又会怎样？','wang-07','sha-21'),
  '滚打包收':course('每打吃一次，看看对方的棋是不是挤得更紧了。','chen-16','sha-35'),
  '吃一线子':course('最靠边的线外面没有气。白子沿着边跑一步，还剩几口气？','chenchen-first-line','sha-23'),
  '吃二线子':course('如果把它赶向中间，它会长出几口气？想想怎么把它压在二线上。','chenchen-second-line','sha-24','second-line'),
  '吃三线子':course('先找断点。白子一逃，第二步从哪边追才能挡住出口？','chenchen-third-line','sha-25','xjj-third-line'),
  '反击错着':course('对方刚刚走的这一手，留下了断点，还是让自己的气变少了？','wang-26'),
  '综合运用':review('先看对方最紧的那块棋。直接打吃能抓住吗？不行再试试张网。','sha-11','chen-11')
 },
 'intermediate-tesuji':{
  '二气杀二气':course('两边都是两口气，谁能先把对方逼到只剩一口气？','race-two'),
  '二气杀多气':review('我们只有两口气。直接追来得及吗？先找一步给自己长气的棋。','race-extend-liberties','chen-41'),
  '三气杀三气':course('双方各有三口气，哪几口是两边一起用的？','race-three','chen-38'),
  '有眼杀无眼':course('把眼里的那口气单独圈出来。对方什么时候才能进去？','chen-40','gu-66'),
  '实战常形':review('找出互相包围的两块棋，先数各自的气，再看共用的气。','gu-63','race-basics'),
  '综合运用':review('两块棋都危险时，哪一步能一边救自己，一边紧对方的气？','chen-38','chen-41'),
  '滚打包收':course('每次打吃后，对方必须往哪里接？最后能把整块一起收住吗？','sha-35','chen-16'),
  '金鸡独立':course('看边上那颗孤零零的子。对方真的能从两边都紧气吗？','chen-62'),
  '老鼠偷油':course('看角里的空点。能偷偷钻进去，让对方两边顾不过来吗？','chen-63'),
  '大头鬼':course('想象对方把送进去的子都吃了。它的棋会挤成什么形状？','chen-66'),
  '倒脱靴':course('先让对方提走一串。空出来的地方，哪一点能反过来吃它？','chen-67'),
  '摆脱对杀':review('一定要拼气吗？先找找能连回自己大块棋的路。','chen-53','chen-41'),
  '二气的对杀':course('只剩两口气，救一颗和弃一颗，哪种能让整块棋脱险？','race-two'),
  '延气对杀':course('数一数自己现在有几口气，再找一步能多长气的棋。','chen-41','race-extend-liberties'),
  '连接':course('两块棋想牵手。对方先挡一边，我们能从另一边接吗？','wang-23','chen-53'),
  '分断':course('换你替对方下，最想在哪里连接？抢先占住那个点试试。','wang-24','chen-54'),
  '靠单':course('先靠住对方一颗孤单的子。它往哪边走会留下断点？','kaodan'),
  '宽征':course('不用每步都打吃。离开一步，白子往两边逃，你分别怎么拦？','wide-ladder','chen-68')
 },
 'beginner-life':{
  '真眼假眼':course('看小空点四周的棋，再看看斜角。围住空点的棋会被提掉吗？','chen-30','eyes'),
  '做眼':course('先找一只眼。剩下的地方够不够再围一只？','wang-13','sha-05','gu-50'),
  '破眼':course('如果让对方先做眼，它最想下哪儿？你能先占那里吗？','wang-14','sha-06','gu-55'),
  '判断真眼假眼（一至十）':course('每个小空点都检查一遍。去掉假眼后，黑棋还剩几只真眼？','eyes','chen-30'),
  '判断真眼假眼（十一至十二）':review('轮到黑棋先下。它能从斜角挤进去，让白棋的眼变假吗？','chen-30','wang-14'),
  '判断真眼假眼（十三）':review('现在你来破眼。抢哪一个点，白棋就围不出完整的眼？','wang-14','sha-06'),
  '做完整眼':review('围住了空点，还要看斜角。补在哪儿才能让这只眼站得稳？','gu-50','chen-30'),
  '三格眼位':course('三格排成一条线或拐个弯，哪一点能把它分成两只眼？','sha-08','gu-41','chen-32'),
  '四格眼位':course('同样四格，排成一行和摆成一个方块，哪里不一样？','gu-42','chen-35'),
  '五格六格眼位':course('先数格子，再看形状。有没有一个点能把大眼分成两只小眼？','gu-43','gu-44'),
  '直四曲四':course('直四拐了个弯，还有两个分眼的点吗？试试对方占一个，你占另一个。','chen-33','chen-34','sha-16'),
  '做眼综合运用':review('先找能做眼的空间。要先扩大一点，还是现在就分成两只眼？','sha-37','wang-13','wang-19'),
  '胀死牛':course('先别急着提子。提完以后还够做两只眼吗？','wang-18','chen-64','sha-28'),
  '扩大眼位':course('里面太小，先往外走一步。哪里能给第二只眼留出位置？','wang-19','gu-61'),
  '占据要点':course('找找虎口。虎口对面有没有一点，能把里面分成两只眼？','wang-17'),
  '综合测试':review('黑先做活。先在心里圈出两只眼的位置，再决定第一手。','sha-37','chen-31'),
  '判断活棋死棋':course('如果对方先下，这块棋还能保住两只分开的真眼吗？','chen-31','live-check')
 }
};
function lessonCourse(lesson){
 const path=lesson?.study_path;
 if(path?.role==='foundation')return foundationCourses[path.chapter]||null;
 if(path?.role!=='main')return null;
 if(path.id==='beginner-tesuji'&&path.chapter==='杀棋'){
  if(path.number>=421&&path.number<=444||path.number>=457&&path.number<=468)return review('白棋刚走了一步。它留下了哪处破绽，让黑棋能反击？','wang-26','sha-11');
  if(path.number>=445&&path.number<=456)return review('打吃以后，白棋能往哪里跑？再想一步，看看能不能提掉它。','sha-11','atari-capture');
 }
 if(path.id==='beginner-life'&&path.chapter==='五格六格眼位'&&[304,305,306,311,312].includes(path.number))return course('看这六格眼位。它们排成了什么形状？中间哪一点最关键？','gu-44','chen-37','gu-43');
 return chapterCourses[path.id]?.[path.chapter]||null;
}
const chapterVideoConcepts={
 '闷吃':['smother'],'制造闷吃':['make_smother'],'门吃':['gate'],'关门吃':['gate'],'制造门吃':['gate'],'打吃':['atari'],'叫吃':['atari'],'枷吃':['net'],'制造枷吃':['make_net'],'逃子':['escape'],'杀棋':['liberties','atari'],'倒扑':['snapback'],'制造倒扑':['make_snapback'],'接不归':['connection_trap'],'倒扑和接不归':['snapback','connection_trap'],'滚打包收':['squeeze'],'吃一线子':['first_line'],'吃二线子':['second_line'],'吃三线子':['third_line'],'反击错着':['counter_mistake'],'综合运用':[],
 '二气杀二气':['two_liberties'],'二气杀多气':['extend_liberties'],'三气杀三气':['three_liberties'],'有眼杀无眼':['eye_vs_no_eye'],'实战常形':['capture_race'],'金鸡独立':['golden_rooster'],'老鼠偷油':['rat_steals_oil'],'大头鬼':['big_head_ghost'],'倒脱靴':['under_the_stones'],'摆脱对杀':['capture_race'],'二气的对杀':['two_liberties'],'延气对杀':['extend_liberties'],'连接':['connection','connect'],'分断':['cutting','cut'],'靠单':['kaodan'],'宽征':['loose_ladder'],
 '真眼假眼':['eyes'],'做眼':['make_eyes'],'破眼':['destroy_eyes'],'判断真眼假眼（一至十）':['eyes'],'判断真眼假眼（十一至十二）':['eyes'],'判断真眼假眼（十三）':['eyes'],'做完整眼':['make_eyes','eyes'],'三格眼位':['three_space_eyes'],'四格眼位':['four_space_eyes'],'五格六格眼位':['five_six_space_eyes'],'直四曲四':['straight_bent_four','four_space_eyes'],'做眼综合运用':['make_eyes','eyes'],'胀死牛':['swell_kill'],'扩大眼位':['enlarge_eyes'],'占据要点':['vital_point'],'综合测试':['eyes','life_shapes'],'判断活棋死棋':['alive_dead'],
};
function videoTags(value){return Array.isArray(value)?value.filter(v=>typeof v==='string'):typeof value==='string'?[value]:[];}
function videoTopics(video){const concepts=videoTags(video.concepts);return concepts.length?concepts:videoTags(video.skills);}
// The base stays a quoted path: a gateway that mounts the app under a prefix (xixi's /go/) rewrites
// it together with the catalog's playback_url, so both keep matching.
function teachingPlaybackUrl(video){
 if(video.embedded){
  const source=/^https:\/\/www\.bilibili\.com\/video\/(BV[a-zA-Z0-9]{10})\/?(?:\?p=([1-9]\d*))?$/.exec(video.url);
  return source?`https://player.bilibili.com/player.html?bvid=${source[1]}&p=${source[2]||1}&autoplay=0&danmaku=0`:null;
 }
 const base='/api/videos/';
 try{const url=new URL(video.playback_url,location.origin);return video.playback_url&&url.origin===location.origin&&url.pathname.startsWith(base)&&/^[A-Za-z0-9_-]+\.mp4$/.test(url.pathname.slice(base.length))&&!url.search&&!url.hash?url.pathname:null;}catch{return null;}
}
function stopTeachingPlayback(){
 teachingPlaybackEpoch++;teachingPlaybackRequest?.abort();teachingPlaybackRequest=null;teachingPlayback=null;
 $('course-frame')?.remove();
 const player=$('teaching-video');player.onloadedmetadata=null;player.pause();player.removeAttribute('src');player.load();
 player.hidden=false;
 player.classList.remove('portrait','board-zoom');
 delete player.dataset.focus;
 $('video-player-retry').onclick=null;
 $('video-lesson-tools')?.replaceChildren();
 $('video-player-retry').hidden=true;
}
function videoByline(video){
 if(video.original)return '小棋老师 · 棋盘动画 · 合成配音';
 if(!video.teacher)return video.author||'教学视频';
 return `${video.supplement?'补充 · ':''}${video.teacher} · B站 ${video.author}`;
}
function renderVideoTools(video,epoch,group){
 const player=$('teaching-video');
 player.classList.toggle('portrait',!!video.portrait);
 if(!video.teacher&&!video.board_position&&!group.length)return;
 const tools=$('video-lesson-tools')||textEl('div');
 if(!tools.id){tools.id='video-lesson-tools';player.after(tools);}
 const seconds=video.focus_seconds;
 if(video.focus)tools.append(textEl('p',video.focus));
 if(seconds>0&&seconds<video.duration_seconds){
  const jump=textEl('button',`▶ 看重点 ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`,'secondary');
  const seek=()=>{player.onloadedmetadata=null;if(epoch===teachingPlaybackEpoch)player.currentTime=seconds;};
  const locate=()=>{if(player.readyState)seek();else player.onloadedmetadata=seek;};
  if(video.start_at_focus)locate();
  jump.onclick=()=>{
   locate();
   player.play().catch(()=>{if(epoch===teachingPlaybackEpoch)$('video-player-status').textContent='请点播放器里的播放按钮。';});
  };
  tools.append(jump);
 }
 if(video.board_position){
  const zoom=textEl('button','放大棋盘','secondary');
  zoom.setAttribute('aria-pressed','false');
  player.dataset.focus=video.board_position;
  zoom.onclick=()=>{
   const enlarged=player.classList.toggle('board-zoom');
   zoom.setAttribute('aria-pressed',String(enlarged));
   zoom.textContent=enlarged?'看全画面':'放大棋盘';
  };
  tools.append(zoom);
 }
 for(const other of group){
  if(other.original||other.problems&&!other.preview||other.id===video.id||!teachingPlaybackUrl(other))continue;
  const change=textEl('button',`再看 · ${other.title}`,'secondary');
  change.onclick=()=>openTeachingVideo(other,group);
  tools.append(change);
 }
}
function teachingVideoAuthExpired(){
 lockSession();$('login-status').textContent='会话已结束，请重新登录后继续看视频。';
}
async function checkTeachingPlayback(url,epoch){
 teachingPlaybackRequest?.abort();const controller=new AbortController();teachingPlaybackRequest=controller;
 try{
  const response=await fetch(url,{method:'HEAD',credentials:'same-origin',cache:'no-store',headers:accountSession?{'X-Go-Profile':accountSession.profile_id}:{},signal:controller.signal});
  if(epoch!==teachingPlaybackEpoch)return false;
  if(response.status===401){teachingVideoAuthExpired();return false;}
  if(response.status===429){$('video-player-status').textContent='今日动画额度已用完，明天再来吧。仍可练题和看 B 站课程。';return false;}
  if(!response.ok){$('video-player-status').textContent=teachingPlayback?.original?'视频暂时无法加载，请重试或返回棋盘看小棋形。':response.status===404?'这段视频暂时不可用，可以查看原网页。':'视频暂时无法加载，请稍后重试或查看原网页。';$('video-player-retry').hidden=false;return false;}
  return true;
 }catch(error){if(epoch===teachingPlaybackEpoch&&error.name!=='AbortError'){$('video-player-status').textContent='视频暂时无法连接，请检查网络后重试。';$('video-player-retry').hidden=false;}return false;}
 finally{if(teachingPlaybackRequest===controller)teachingPlaybackRequest=null;}
}
async function openTeachingVideo(video,group=[]){
 const url=teachingPlaybackUrl(video);if(!url||!authenticated)return;
 stopTeacherVoice();stopTeachingPlayback();teachingPlayback=video;const epoch=teachingPlaybackEpoch;
 $('video-player-retry').onclick=()=>openTeachingVideo(video,group);
 $('video-player-title').textContent=video.title;$('video-player-author').textContent=videoByline(video);
 const source=$('video-original-link');
 source.hidden=!video.url;
 if(video.url)source.href=video.url;else source.removeAttribute('href');
 $('video-player-status').textContent='正在准备视频…';
 if(!$('video-player-dialog').open)$('video-player-dialog').showModal();document.body.classList.add('drawer-open');
 if(video.embedded){
  const frame=document.createElement('iframe');
  frame.id='course-frame';frame.title=video.title;frame.referrerPolicy='no-referrer';
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');
  frame.allow='fullscreen; picture-in-picture';frame.src=url;
  $('teaching-video').hidden=true;$('teaching-video').after(frame);
  $('video-player-status').textContent='由哔哩哔哩提供播放。若原站限制播放，请到原作者页面观看。';
  if(document.body.hasAttribute('data-native-toolbar')){
   source.hidden=true;
   $('video-player-status').textContent=`由哔哩哔哩提供播放。若无法播放，可在 B 站搜索 ${new URL(url).searchParams.get('bvid')} 第 ${new URL(url).searchParams.get('p')} 集。`;
  }
  return;
 }
 if(await checkTeachingPlayback(url,epoch)){
  if(epoch!==teachingPlaybackEpoch||!$('video-player-dialog').open)return;
  $('teaching-video').src=url;renderVideoTools(video,epoch,group);
  $('video-player-status').textContent=video.teacher?'':'点击播放器的播放按钮开始观看。';
 }
}
$('video-player-dialog').addEventListener('cancel',stopTeachingPlayback);
$('video-player-dialog').addEventListener('close',()=>{if(!$('video-player-dialog').open)stopTeachingPlayback();});
$('teaching-video').addEventListener('playing',()=>{$('video-player-status').textContent='';});
$('teaching-video').addEventListener('error',async()=>{
 if(!teachingPlayback||!$('teaching-video').hasAttribute('src'))return;
 const epoch=teachingPlaybackEpoch,url=teachingPlaybackUrl(teachingPlayback);
 if(await checkTeachingPlayback(url,epoch)){
  $('video-player-status').textContent=teachingPlayback?.original?'视频暂时无法播放，请重试或返回棋盘看小棋形。':'这段视频暂时无法播放，请重试或查看原网页。';$('video-player-retry').hidden=false;
 }
});
window.addEventListener('pagehide',stopTeachingPlayback);
function videoItem(video,group=[]){
 const li=textEl('li'),playback=teachingPlaybackUrl(video);
 const seconds=Number(video.duration_seconds),duration=seconds>0?`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`:'时长未提供';
 if(playback){
  const title=textEl('strong',video.title,'video-title'),play=textEl('button',video.embedded?'▶ 播放 B 站课程':'▶ 在 App 内播放','video-play-button');
  play.setAttribute('aria-label',`在 App 内播放：${video.title}`);play.setAttribute('aria-haspopup','dialog');play.setAttribute('aria-controls','video-player-dialog');play.onclick=()=>openTeachingVideo(video,group);
  li.append(title,textEl('small',`${Array.isArray(video.problems)?`本书第 ${video.problems[0]}–${video.problems[1]} 题讲解 · `:''}${videoByline(video)} · ${duration}`));
  if(video.focus)li.append(textEl('small',video.focus));
  li.append(play);
 }else{
  const link=textEl('a','到原作者页面观看 ↗','video-source-button');link.href=video.url;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';link.setAttribute('aria-label',`到原作者页面观看：${video.title}`);
  li.append(textEl('strong',video.title,'video-title'),textEl('small',`${video.author||'教学视频'} · ${duration}`),link);
 }
 return li;
}
// Explanations of specific book problems reveal answers, so they are shown only after an attempt, like the reference solution.
function problemTeachingVideos(lesson,videos){
 const path=lesson?.study_path,number=Number(path?.number);
 return path?.role==='main'&&number>0?videos.filter(video=>Array.isArray(video.problems)&&video.book===path.id&&number>=video.problems[0]&&number<=video.problems[1]):[];
}
function relatedTeachingVideos(lesson,videos){
 const match=lessonCourse(lesson);
 if(match)return match.ids.map(id=>videos.find(video=>video.id===id&&(!video.problems||lesson.study_path.role==='foundation'&&video.preview===lesson.study_path.chapter))).filter(Boolean);
 if(lesson?.study_path?.role==='foundation')return [];
 if(lesson?.study_path?.role==='extra')return [];
 const chapter=lesson?.study_path?.role==='main'&&lesson.study_path.chapter;
 const topics=Object.hasOwn(chapterVideoConcepts,chapter)?[chapter]:[...videoTags(lesson?.concept),...videoTags(lesson?.concepts)];
 const concepts=new Set((topics.length?topics:lesson?.skill==='tsumego'?['life_shapes','eyes']:[]).flatMap(concept=>chapterVideoConcepts[concept]||[concept]));
 // A known concept must match: book problems all share the tsumego skill, so the skill alone is only a tie-breaker.
 const ranked=videos.filter(video=>!video.problems).map(video=>{
  const matched=videoTags(video.concepts).filter(concept=>concepts.has(concept)).length;
  const teacherBonus=matched&&video.teacher?(video.supplement?1:2):0;
  return {video,matched,score:matched*6+(videoTags(video.skills).includes(lesson?.skill)?3:0)+teacherBonus};
 }).filter(item=>topics.length||concepts.size?item.matched>0:item.score>0).sort((a,b)=>b.score-a.score);
 const related=[],authors=new Set();
 while(ranked.length&&related.length<3){
  // Diversity only breaks relevance ties; a lower score never displaces a higher one.
  const next=ranked.findIndex(item=>item.score===ranked[0].score&&!authors.has(item.video.author||'教学视频'));
  const {video}=ranked.splice(next<0?0:next,1)[0];related.push(video);authors.add(video.author||'教学视频');
 }
 return related;
}
function renderPickerVideos(book,chapter){
 const lesson=chapter.items.find(item=>item.id&&item.id===state?.lesson?.id)||chapter.items[0];
 const match=lessonCourse(lesson),clips=match?relatedTeachingVideos(lesson,teachingVideos):[];
 const play=$('picker-video'),intro=$('picker-intro');
 play.hidden=!clips.length;
 play.textContent=clips.length?chapter.foundation?`▶ ${chapter.name}示范课`:`▶ ${match.review?'复习 · ':''}${clips[0].title}`:'';
 play.onclick=clips.length?()=>openTeachingVideo(clips[0],clips):null;
 const first=book.chapters.find(item=>!item.supplement&&!item.foundation)?.items[0];
 intro.dataset.gap=book.id==='beginner-tesuji'&&first?.study_path?.number===241?'yes':'';
 if(!intro.dataset.gap){intro.open=false;return;}
 const previews=teachingVideos.filter(video=>video.book===book.id&&video.preview&&video.problems?.[1]<241).sort((left,right)=>left.problems[0]-right.problems[0]);
 $('picker-intro-list').replaceChildren(...previews.map(video=>{
  const button=textEl('button',`▶ ${video.problems.join('–')}  ${video.preview}`,'secondary');
  button.type='button';button.onclick=()=>openTeachingVideo(video);return button;
 }));
 $('picker-intro-label').textContent=previews.length?`闷吃之前 · ${previews.length} 节视频预习`:'为什么从第 241 题开始？';
}
function renderTeachingVideos(){
 const lesson=state?.lesson,answers=problemTeachingVideos(lesson,teachingVideos),shown=state?.lesson_attempted?answers:[],clips=relatedTeachingVideos(lesson,teachingVideos),related=[...shown,...clips.slice(0,Math.max(1,3-shown.length))];
 const foundation=lesson?.study_path?.role==='foundation';
 const chapter=foundation||lesson?.study_path?.role==='main'?lesson.study_path.chapter:lesson?.concept;
 const topic=foundation||chapterVideoConcepts[chapter]?chapter:videoTopicNames[chapter],mixed=chapterVideoConcepts[topic]?.length===0,waiting=answers.length&&!shown.length?'作答后这里会出现本题的讲解视频。':'';
 renderBoardTeacher(chapter,related[0]);
 $('lesson-videos').querySelector('summary').textContent=topic?`${topic} · 视频讲解`:'中文视频讲解';
 $('lesson-video-list').replaceChildren(...related.map(video=>videoItem(video,video.problems&&!foundation?[]:clips)));
 $('lesson-video-status').textContent=teachingVideosFailed?'视频目录暂时无法加载，棋盘练习可继续。':!teachingVideosLoaded?'正在载入视频目录…':!lesson?'可以到题库的“基础视频目录”按主题观看。':related.length?waiting:waiting||(mixed?'这一章是综合练习，没有专门对应的视频，可到题库的视频目录按主题查看。':'当前题目暂无匹配视频，可到题库查看基础视频目录。');
 if(lessonCourse(lesson)?.review&&clips.length&&!teachingVideosFailed)$('lesson-video-status').textContent=waiting+'本章配的是相关手法复习课。';
 renderVideoLibrary();
}
const shapePrompts={
 smother:'闷吃，就是把对方逼到跑一步也长不出气的地方。先数一数，它能往哪儿跑？',
 make_smother:'先找对方能跑出去的缺口。能不能先打吃别处，趁它应手时，再把这块棋闷住？',
 gate:'两颗棋子像门柱。堵住哪一边，能把对手赶进门里？',
 atari:'上下左右的空点叫气。把对方逼到只剩一口气，就叫打吃。',
 double_atari:'找两块都只剩两口气的棋。它们有没有共用的那口气？',
 net:'试试离开一步，在外面张开一张网。对手往哪边跑，你能拦住吗？',
 ladder:'想象走楼梯。每次打吃，它下一步会跑到哪儿？',
 snapback:'先想想，送给对方一颗子以后，能不能马上提回一大块？',
 connection_trap:'两块棋快要牵手了。就算连上，它们一共有几口气？',
 capture:'看看哪一块棋只剩一口气。占住最后一口气，就能提走它。',
 escape:'先找快没气的棋。往哪儿跑，能多出几口气？',
 connect:'两块棋之间，缺了哪一颗就能牵上手？',
 cut:'如果换对方先下，它会在哪里把两块棋连起来？',
 eyes:'先看空点四周，再看斜角。对方能从哪里挤进来？',
 make_eyes:'找一找，哪里能围出一个对方进不来的空点？',
 destroy_eyes:'换你替对方做眼，会选哪个点？试着抢先占住它。',
 capture_race:'两边各有几口气？一起用的空点先单独数。'
};
let teacherVoiceOn=false,teacherVoiceLoading=false;
function stopTeacherVoice(){
 TeacherVoice.stop();
 teacherVoiceLoading=false;
 updateTeacherVoice();
}
function speakTeacher(text){
 stopTeacherVoice();
 if(!teacherVoiceOn||document.hidden||!text)return null;
 const profile=accountSession?.teacher_voice?accountSession.profile_id:null;
 teacherVoiceLoading=!!profile;
 updateTeacherVoice();
 return TeacherVoice.speak(text,profile,()=>{
  teacherVoiceLoading=false;
  updateTeacherVoice();
 }).catch(()=>{
  teacherVoiceOn=false;
  teacherVoiceLoading=false;
  updateTeacherVoice();
  toast('朗读暂时中断，点「听老师说」可以重试。');
  return null;
 });
}
function updateTeacherVoice(){
 const cloud=accountSession?.teacher_voice;
 const available=cloud?!!(globalThis.AudioContext||globalThis.webkitAudioContext):!!(globalThis.speechSynthesis&&globalThis.SpeechSynthesisUtterance);
 for(const id of ['teacher-voice','replay-voice']){
  const button=$(id);
  button.hidden=!available||id==='replay-voice'&&(teacherPlayback?.question||teacherPlayback?.replay.visual==='ask');
  button.setAttribute('aria-pressed',String(teacherVoiceOn));
  button.textContent=teacherVoiceLoading?'准备中 · 取消':teacherVoiceOn?'关闭朗读':'听老师说';
  button.title=cloud?'MiniMax 合成当前讲解':'使用设备朗读';
 }
}
$('teacher-voice').onclick=$('replay-voice').onclick=()=>{
 teacherVoiceOn=!teacherVoiceOn;
 if(teacherPlayback)readTeacherStep();
 else if(!teacherVoiceOn)stopTeacherVoice();
 else speakBoardTeacher();
};
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden)return;
 stopTeacherVoice();
 if(teacherPlayback?.playing)$('teacher-auto').click();
});
function gateSample(shape='gate'){
 const prepare=shape==='make_smother',title=prepare?'制造闷吃':shape==='smother'?'闷吃':'关门吃';
 const size=7,initial=Array.from({length:size},()=>Array(size).fill(0));
 for(const [col,row] of [[3,2],[3,4],[4,2],[4,4]])initial[row][col]=1;
 initial[3][3]=2;
 if(prepare){
  initial[2][4]=0;
  initial[1][3]=initial[1][5]=1;
  initial[1][4]=2;
 }
 function line(good){
  const board=initial.map(row=>row.slice()),steps=[];
  function frame(text,move=null,col=3,row=3){
   if(move)board[move.y][move.x]=move.color;
   const block=localInspection(board,col,row);
   const marks=[...block.stones.map(point=>({...point,label:'△'})),...block.liberties.map(point=>({...point,label:'气'}))];
   steps.push({board:board.map(row=>row.slice()),marks,text,move,number:steps.length});
  }
  if(prepare){
   frame('今天学制造闷吃。中间的白棋往右跑，能和上面的白棋牵手吗？');
   if(!good){
    frame('先试试直接堵左边。',{color:1,x:2,y:3});
    frame('白棋往右一跑，就有两口气，还能往上连。',{color:2,x:4,y:3});
    return {initial_board:initial,steps};
   }
   frame('黑棋先堵住牵手的路。看，上面的白棋只剩一口气了！',{color:1,x:4,y:2},4,1);
   frame('假如白棋往上逃，中间的白棋就少了帮手。',{color:2,x:4,y:0});
  }else frame(`今天学${title}。白棋有左右两口气。你想堵哪边？`);
  const first=good?2:4,second=good?4:2;
  frame(good?'黑棋堵住左边，白棋只剩右边一口气。':'黑棋堵住右边。左边很宽呀！',{color:1,x:first,y:3});
  frame(good?'白棋往右跑，上下都有黑棋，还是只有一口气！':'白棋往左一跑，变成了三口气。这下抓不住它啦！',{color:2,x:second,y:3});
  if(good){
   board[3][3]=board[3][4]=0;
   frame(`填上最后一口气，两颗白子就被提掉了。这就是${title}。`,{color:1,x:5,y:3});
  }
  return {initial_board:initial,steps};
 }
 return {title:`小棋形 · ${title}`,label:prepare?'先堵缺口':'堵左边',sample:true,auto:true,size,...line(true),examples:[{title:prepare?'直接打吃呢？':'堵右边呢？',...line(false)}]};
}
const moveLessonCache=new WeakMap();
function moveHistory(){
 if(!sandbox)return state.history||[];
 // A sandbox starts with the moves that were on the board when it was opened.
 const offset=sandbox.moves.length-sandbox.history.length;
 return [...(state.history||[]).slice(0,offset),...sandbox.history];
}
function moveLessons(){
 if(!state||!sandbox&&(state.demo_active||state.lesson?.interaction||state.match?.mode==='two_player'||
    state.match?.score_proposal||state.match?.result))return [];
 const game=sandbox||state;
 if(!game.moves?.length||!globalThis.MoveTactics||!globalThis.VisualTeacher?.tacticReplay)return [];
 if(!moveLessonCache.has(game.moves)){
  moveLessonCache.set(game.moves,MoveTactics.recent({history:moveHistory(),moves:game.moves,board:game.board}));
 }
 return moveLessonCache.get(game.moves);
}
function moveLabel(step){
 const {move}=step,side=move.color===1?'黑':'白';
 return (move.pass?side:side+' '+GoBoardRules.coord(move,step.board.length))+' · '+(step.tactic||step.title);
}
function speakBoardTeacher(after=0){
 if(!teacherVoiceOn||activeView!=='board'||$('board-teacher').hidden||teacherPlayback)return;
 if($('order-lesson')?.hidden===false){
  speakTeacher($('order-tip').textContent);
  return;
 }
 const sentences=moveLessons().filter(step=>step.number>after).map(step=>moveLabel(step)+'。'+step.text);
 const tip=$('board-teacher-tip');
 if(!tip.hidden)sentences.push(tip.textContent);
 speakTeacher(sentences.join(' ').slice(0,360));
}
function renderMoveLessons(notes){
 const list=$('move-lessons');
 // A cached page can still use the previous teacher card while the scripts update.
 if(!list)return;
 list.hidden=!notes.length;
 if(list.notes===notes)return;
 list.notes=notes;
 list.replaceChildren(...notes.map((note,index)=>{
  const button=textEl('button','');
  button.type='button';
  button.setAttribute('aria-haspopup','dialog');
  button.append(textEl('span',moveLabel(note),'move-name'+(note.move.color===2?' white':'')),
   textEl('span',$('order-lesson')?.hidden===false?'›':'看变化 ›','move-replay'),textEl('span',note.text,'move-detail'));
  button.disabled=!!note.move.pass;
  if(!note.move.pass)button.setAttribute('aria-label',moveLabel(note)+'，看变化');
  if(note.move.pass)button.querySelector('.move-replay').hidden=true;
  button.onclick=()=>{
   const examples=!!sandbox||state.mode==='lesson'&&(state.lesson_attempted||state.assisted)||
    state.mode==='free'&&(!state.match||state.match.local_first);
   openTeacherReplay({replay:VisualTeacher.tacticReplay(notes,index,moveHistory(),examples)});
  };
  return button;
 }));
}
function renderBoardTeacher(chapter,clip){
 const box=$('board-teacher'),lesson=state?.lesson,coach=state?.lesson_coach;
 const notes=moveLessons(),practice=!!lesson&&state.mode==='lesson'&&!sandbox&&!state.demo_active;
 const orderBox=$('order-lesson');
 if(orderBox){
  const source=practice&&coach?.order;
  if(source!==orderBox.source){
   orderBox.source=source;
   const order=source&&globalThis.VisualTeacher?.orderLesson?.(source,state.moves);
   orderBox.hidden=!order;
   $('order-tip').textContent=order?.tip||'';
   $('teacher-order').onclick=order?()=>openTeacherReplay({replay:order}):null;
  }
 }
 renderMoveLessons(notes);
 box.classList.toggle('moves-only',!practice);
 box.hidden=!practice&&!notes.length;
 const tipNode=$('board-teacher-tip');
 if(!practice){
  tipNode.hidden=true;
  tipNode.textContent='';
  $('board-teacher-name').textContent='小棋老师';
  if(box.hidden)stopTeacherVoice();
  else updateTeacherVoice();
  return;
 }
 const shape=chapterVideoConcepts[chapter]?.[0]||chapter||lesson?.skill,gate=['gate','smother','make_smother'].includes(shape);
 const match=lessonCourse(lesson);
 const prompt=match?.prompt||shapePrompts[shape]||chapterVideoConcepts[chapter]?.map(id=>shapePrompts[id]).find(Boolean)||chapterTheme(lesson?.study_path?.chapter)||shapePrompts[lesson?.skill];
 const completed=state?.lesson_result?.correct===true;
 const result=completed?true:state?.assessment?.correct;
 let tip=coach?.text||(state?.lesson_attempted?state.assessment?.why||state.assessment?.explanation:prompt);
 if(gate&&!state.demo_active&&/^[黑白]先，找出这道题的手筋。$/.test(lesson.prompt))$('board-prompt').hidden=true;
 const title=match?chapter:videoTopicNames[shape]||chapter;
 let verdict=result===true?'✓ 答对了':result===false?'再想想':state.lesson_progress?.status==='unlisted'?'待验证 · 暂不计对错':title;
 const canGuide=lesson.id!=='custom',answered=state.lesson_attempted;
 const judged=!!lesson.interaction&&!state.moves?.length;
 const playingOut=state.lesson_playout&&!state.ended&&!judged;
 const computer=playingOut&&state.computer_turn;
 const failed=computer&&aiFailedKey===computerKey();

 const side=state.initial_player===2?'白':'黑',opponent=side==='黑'?'白':'黑';
 $('teacher-reply').hidden=!failed||!computerAvailable();
 $('teacher-reply').textContent='重试应手';
 $('teacher-back').hidden=!playingOut||!state.history?.length;
 $('teacher-back').disabled=busy&&busyAction!=='ai_move';
 $('teacher-reply').disabled=busy;
 if(computer){
  if(completed)tip=computerAvailable()?'题目完成。等待对手应手后，可以继续下棋。':'题目完成。电脑应手暂不可用，可以直接手动下另一方。';
  else if(!computerAvailable())tip='这手没有配套应手。可以退回换一手，或跟着答案再下。';
  else if(failed)tip=`${opponent}棋应手失败。可以重试，也可以退回换一手。`;
  else if(state.lesson_progress?.status==='exploring')tip=`${opponent}棋正在应手。`;
  else tip=`这手走出了参考变化。${opponent}棋正在应手，接下来是试下。`;
 }else if(playingOut){
  const last=state.moves?.at(-1);
  verdict=completed?'✓ 答对了 · 继续下棋':result===null?'试下中 · 暂不计对错':`试下中 · 轮到你下${side}棋`;
  const reply=last?.pass?'停了一手':last?`下在 ${cols[last.x]}${state.size-last.y}`:'已应手';
  const response=coach?.replay?.steps?.at(-1);
  const detail=response?.move?.color===last?.color&&response?.move?.x===last?.x&&response?.move?.y===last?.y?
   response?.text:null;
  tip=coach?.mistake?coach.text:`${opponent}棋${reply}。`+(detail||'可以接着试下，或退回上一手，跟着参考走法练。');
  if(coach?.mistake)verdict='这手还差一点';
 }
 if(playingOut&&state.lesson_progress?.status==='exploring'&&computer&&!completed)verdict='试下中';

 if(playingOut&&!computerAvailable()&&computer&&!completed)verdict='可以换一手';
 const canFollow=canGuide&&!lesson.interaction;
 const options=$('teacher-more');
 if(options.dataset.lesson!==lesson.id){
  options.open=false;
  options.dataset.lesson=lesson.id;
 }
 $('teacher-guide').hidden=!canFollow||answered;
 $('teacher-solution').hidden=!canGuide;
 $('teacher-retry').hidden=!answered||!canGuide;
 $('teacher-compare').hidden=!coach?.replay;
 const why=$('teacher-why'),explained=answered&&coach?.replay?.examples?.some(example=>example.insight);
 if(why){why.hidden=!coach?.mistake&&!explained;why.textContent=coach?.mistake?'看看为什么不行':'为什么下这里';}
 $('teacher-guide').textContent=state.moves?.length?'带我接着下':'带我一步步下';
 $('teacher-solution').textContent=busyAction==='hint'?'正在准备…':lesson.interaction?'看参考答案':'看答案演示';
 $('teacher-guide').classList.toggle('lead',canFollow&&!answered);
 const retryFirst=answered&&!playingOut&&result===false&&why?.hidden!==false;
 $('teacher-retry').classList.toggle('lead',retryFirst);
 $('teacher-solution').classList.toggle('lead',!retryFirst&&(answered||!canFollow)&&orderBox?.hidden!==false&&why?.hidden!==false);
 $('teacher-guide').disabled=busy;
 $('teacher-solution').disabled=busy&&!(playingOut&&busyAction==='ai_move');
 $('teacher-retry').disabled=!canNavigatePractice();
 $('board-teacher-name').textContent='小棋老师'+(verdict?' · '+verdict:'');
 tipNode.hidden=!computer&&!coach?.insight&&(orderBox?.hidden===false||notes.length>0&&!state.ended&&(playingOut||!answered||result===true&&!state.assessment?.why&&!state.assessment?.proof));
 tipNode.textContent=tip||'先点一颗棋子，看看它和谁连在一起，还有几口气。';
 $('teacher-shape').hidden=!gate;
 $('teacher-shape').onclick=gate?()=>openTeacherReplay({replay:gateSample(shape)}):null;
 $('teacher-help-note').hidden=!needsInspectionHelp(state);
 $('teacher-video').hidden=!clip;
 $('teacher-video').textContent=lesson.study_path?.role==='foundation'?`▶ ${title}课`:clip?.problems?`▶ 第 ${clip.problems.join('–')} 题视频 · ${Math.floor(clip.duration_seconds/60)}分${String(clip.duration_seconds%60).padStart(2,'0')}秒`:clip?.original?'▶ 棋形动画':match?.review?'▶ 复习':clip?.teacher?`▶ ${title}课`:'▶ 看视频';
 updateTeacherVoice();
}
$('teacher-guide').onclick=()=>act('hint',{guide:true,follow:true});
$('teacher-solution').onclick=()=>act('hint',{guide:true,follow:false});
$('teacher-retry').onclick=()=>act('retry');
$('teacher-back').onclick=()=>act('undo');
$('teacher-reply').onclick=$('ai-move').onclick;
$('teacher-compare').onclick=()=>openVisualTeacher('why');
if($('teacher-why'))$('teacher-why').onclick=()=>openVisualTeacher('why');
$('teacher-try').onclick=()=>openVisualTeacher('try');
$('teacher-simple').onclick=()=>openVisualTeacher('simple');
$('teacher-ask').onclick=()=>openVisualTeacher('ask');
$('teacher-video').onclick=()=>{
 stopTeacherVoice();
 const answer=state.lesson_attempted&&problemTeachingVideos(state.lesson,teachingVideos)[0];
 const group=answer?[]:relatedTeachingVideos(state.lesson,teachingVideos),clip=answer||group[0];
 if(clip&&teachingPlaybackUrl(clip))openTeachingVideo(clip,group);
 else{$('lesson-videos').open=true;openDrawer('coach-drawer');}
};
function renderVideoLibrary(){
 const shared=accountSession?.private_library===false;
 const library=teachingVideos.filter(video=>shared||!video.problems),previous=$('video-topic').value,previousAuthor=$('video-author').value,topics=[...new Set(library.flatMap(videoTopics))],authors=[...new Set(library.map(video=>video.author||'教学视频'))];
 if(shared)topics.unshift('原创动画','分题讲解');
 $('video-topic').replaceChildren(...['all',...topics].map(topic=>{const o=textEl('option',topic==='all'?'全部主题':videoTopicNames[topic]||topic);o.value=topic;return o}));
 $('video-topic').value=topics.includes(previous)?previous:'all';
 $('video-author').replaceChildren(...['all',...authors].map(author=>{const o=textEl('option',author==='all'?'全部作者':author);o.value=author;return o}));
 $('video-author').value=authors.includes(previousAuthor)?previousAuthor:'all';
 const selected=$('video-topic').value,author=$('video-author').value;
 const matchesTopic=video=>selected==='all'||(selected==='原创动画'?video.original:selected==='分题讲解'?video.problems:videoTopics(video).includes(selected));
 const videos=library.filter(video=>matchesTopic(video)&&(author==='all'||(video.author||'教学视频')===author)),perProblem=shared?0:teachingVideos.filter(video=>video.problems&&!video.preview).length;
 if(shared&&selected==='all')videos.sort((first,second)=>Number(!!second.original)-Number(!!first.original));
 if(shared&&videos.length>24){
  let count=0;
  const list=$('video-library-list'),more=textEl('button','再看 24 条','secondary');
  const append=()=>{
   more.remove();
   list.append(...videos.slice(count,count+24).map(video=>videoItem(video)));
   count+=24;
   if(count<videos.length){more.textContent=`再看 ${Math.min(24,videos.length-count)} 条`;list.append(more);}
  };
  more.onclick=append;list.replaceChildren();append();
  $('video-library-status').textContent=`共 ${videos.length} 条 · 点开 B 站课程后才连接原站`;
  return;
 }
 $('video-library-list').replaceChildren(...videos.map(video=>videoItem(video)));
 $('video-library-status').textContent=teachingVideosFailed?'视频目录暂时无法加载，稍后刷新重试。':teachingVideosLoaded?(videos.length?`${videos.length} 条中文视频`:'当前主题与作者组合暂无视频，可切换筛选。')+(perProblem?`；另有 ${perProblem} 条书题逐题讲解，作答后在对应题目的视频讲解里出现。`:''):'正在载入视频目录…';
}
function loadTeachingVideos(refresh=false){
 const catalogPath=accountSession?.private_library===false?'/api/video-courses':'/teaching-videos.json';
 if(refresh&&Date.now()-teachingVideosCheckedAt>60000)teachingVideosPromise=null;
 const epoch=authEpoch;
 if(!teachingVideosPromise){teachingVideosCheckedAt=Date.now();teachingVideosFailed=false;teachingVideosPromise=fetch(catalogPath,{credentials:'same-origin',cache:'no-store',headers:accountSession?{'X-Go-Profile':accountSession.profile_id}:{}}).then(response=>{if(response.status===401&&epoch===authEpoch){lockSession();throw new Error('video session');}if(!response.ok)throw new Error('video catalog');return response.json();}).then(data=>{
  if(epoch!==authEpoch||!authenticated)return;
  const videos=Array.isArray(data)?data:data.videos;if(!Array.isArray(videos))throw new Error('video catalog');
  teachingVideos=videos.filter(video=>{if(video.original===true)return !!video.title&&!video.url&&!!teachingPlaybackUrl(video);try{const url=new URL(video.url);return !!video.title&&url.protocol==='https:'&&!url.username&&!url.password;}catch{return false;}});
 }).catch(()=>{if(epoch===authEpoch)teachingVideosFailed=true;}).finally(()=>{if(epoch!==authEpoch)return;teachingVideosLoaded=true;if(authenticated){renderTeachingVideos();if(chapterNavigationOpen){chapterPanelSignature=null;renderChapterNavigation();}}});}
 else renderTeachingVideos();
 return teachingVideosPromise;
}
$('video-topic').onchange=renderVideoLibrary;$('video-author').onchange=renderVideoLibrary;

function reportRenderError(){
 refresh.renderPending=true;
 try{toast('页面显示暂时未完成，正在重试。')}catch{const message=$('message');if(message){message.hidden=false;message.textContent='页面显示暂时未完成，请稍后重试。';}}
}
function accountHasMatchPlayers(){return !cloudMode||!!state?.match_players?.some(player=>player.id!==state.profile?.id);}
function renderAccountAccess(){
 document.body.toggleAttribute('data-cloud-account',cloudMode);
 const restricted=!!accountSession&&!accountSession.private_library;
 document.body.toggleAttribute('data-public-account',restricted);
 $('account-menu').hidden=!accountSession;
 if(accountSession){
  $('account-current-name').textContent=accountSession.username;
  $('current-learner').textContent=accountSession.username;
  $('logout').textContent='退出 / 换账号';
  $('account-logout-slot').append($('logout'));
  $('saved').textContent='已保存到你的账号';
  $('password-title').textContent='修改密码';
 }
 document.querySelector('.profile-bar').hidden=cloudMode;
 document.querySelector('.llm-settings').closest('section').hidden=cloudMode;
 document.querySelector('.lesson-import').closest('details').hidden=cloudMode;
 $('install-help').closest('section').querySelector('h3').textContent=cloudMode?'添加到主屏幕':'手机与本地记录';
 $('install-help').hidden=document.body.hasAttribute('data-native-toolbar');
 $('match-result-panel').querySelector('.quiet').textContent=cloudMode?'点「下完了」可以先数子。双人对局由双方分别登录自己的账号确认。':'点「下完了」可以先数子。双人对局由另一位棋手切换到自己的档案确认。';
 for(const input of $('llm-settings-form').elements)input.disabled=cloudMode;
 $('mode-two-player').hidden=cloudMode&&!accountHasMatchPlayers();
 $('mode-human-ai').hidden=restricted;
 $('match-engine-choice').hidden=!accountSession?.private_library;
 $('mode-free').lastChild.textContent=restricted?'自由下棋':'自由下棋';
 if(restricted){
  if(!state)$('mode-free').disabled=true;
  $('mode-description').textContent=state?.practice_mode==='review'?'再练还没做对的题。':state?.practice_mode==='sequential'?'按知识点顺序练习内置题与原创题。':'按知识点与练习记录安排下一题。';
  for(const id of ['review-move','ai-move','ai-opponent','ai-ladder','rating-ai','free-play-controls'])$(id).hidden=true;
  $('engine-note').textContent='自由下棋可开启本机 KataGo，算力来自当前设备。';
  const manual=typeof sandbox!=='undefined'&&!!sandbox;
  $('mode-free').classList.toggle('selected',manual);$('mode-free').setAttribute('aria-pressed',String(manual));
  $('mode-lesson').classList.toggle('selected',!manual);$('mode-lesson').setAttribute('aria-pressed',String(!manual));
  if(manual){for(const id of ['practice-controls','pending-answer','pending-selection','chapter-navigation','lesson-why','lesson-progress'])$(id).hidden=true;$('board-title').textContent='黑白之间，慢慢想一想。';$('board-eyebrow').textContent=`${sandbox.board.length} 路 · 自由下棋`;$('board-prompt').hidden=true;$('current-mode').textContent='自由下棋';}
  if(!$('manual-board-size')){
   const label=textEl('label','棋盘 '),select=textEl('select');select.id='manual-board-size';select.setAttribute('aria-label','自由下棋棋盘大小');
   for(const size of [9,19]){const option=textEl('option',`${size} 路`);option.value=String(size);select.append(option);}
   select.onchange=()=>{openFreeBoard(Number(select.value));};
   const settings=textEl('div'),side=textEl('label','我执 '),stone=textEl('select');
   settings.className='local-settings';stone.id='manual-player';stone.setAttribute('aria-label','本机陪练时我执');
   for(const [value,name] of [[1,'黑棋'],[2,'白棋']]){const option=textEl('option',name);option.value=String(value);stone.append(option);}
   stone.onchange=()=>{if(!sandbox||sandbox.autoColor)return;sandbox.defenderColor=3-Number(stone.value);renderSandboxChrome();};
   const styles=textEl('div',null,'local-styles');
   styles.setAttribute('role','group');styles.setAttribute('aria-label','本机陪练风格');
   for(const [id,name] of [['light','轻量陪练'],['human','真人风格']]){
    const button=textEl('button',name,'secondary');button.type='button';button.id='manual-'+id;
    button.onclick=()=>{
     if(!sandbox?.free||sandbox.autoColor||sandbox.busy)return;
     sandbox.humanLevel=id==='human'?Number($('manual-level').value):0;
     sandbox.note='';render();
    };
    styles.append(button);
   }
   const levelLabel=textEl('label','棋风 '),level=textEl('select');
   levelLabel.id='manual-level-choice';level.id='manual-level';level.setAttribute('aria-label','真人风格档位');
   level.onchange=()=>{if(sandbox?.humanLevel&&!sandbox.autoColor){sandbox.humanLevel=Number(level.value);renderSandboxChrome();}};
   label.append(select);side.append(stone);levelLabel.append(level);
   settings.append(label,side,styles,levelLabel);$('sandbox-bar').prepend(settings);
  }
  if(manual){
   $('manual-board-size').value=String(sandbox.board.length);
   $('manual-player').value=String(3-sandbox.defenderColor);$('manual-player').disabled=!!sandbox.autoColor;
   const level=$('manual-level');
   if(!level.options.length)for(const tier of state.rating?.ai_levels||[]){
    const option=textEl('option',`${tier.level} 档 · ${tier.label}`);option.value=String(tier.level);level.append(option);
   }
   for(const id of ['light','human']){
    const button=$('manual-'+id);
    button.hidden=!sandbox.free;button.disabled=!!sandbox.autoColor||id==='human'&&!level.options.length;
    button.setAttribute('aria-pressed',String((id==='human')===!!sandbox.humanLevel));
   }
   $('manual-level-choice').hidden=!sandbox.humanLevel;
   level.value=String(sandbox.humanLevel||2);level.disabled=!!sandbox.autoColor;
   $('saved').textContent='本次摆棋不保存';
  }
 }else document.querySelector('.video-library').hidden=false;
 document.body.toggleAttribute('data-answer-pending',state?.lesson?.interaction==='choose_answer'&&!state.lesson_attempted&&!state.demo_active&&!sandbox);
}
function resetAccountSession(){
 renderMoveLessons([]);
 globalThis.PracticeRoom?.clear();
 globalThis.LocalAnalysis?.clear();
 globalThis.LocalKataGo?.stop();
 if($('match-engine'))$('match-engine').value='device';
 accountSession=null;accountValidationRequired=false;accountValidationRequest=null;
 stopTeachingPlayback();
 $('video-library-list').replaceChildren();$('lesson-video-list').replaceChildren();
 $('video-original-link').removeAttribute('href');
 teachingVideos=[];teachingVideosPromise=null;teachingVideosLoaded=false;teachingVideosCheckedAt=0;teachingVideosFailed=false;
 pendingInspectionHelp.clear();storePendingInspectionHelp();boardRenderKey=null;aiAttemptKey=null;aiFailedKey=null;
 $('password-form').reset();$('account-password').value='';$('account-password-confirm').value='';
 document.body.removeAttribute('data-public-account');document.body.removeAttribute('data-session-checking');
}
function applyAccountSession(session){
 if(session.authenticated&&(typeof session.profile_id!=='string'||!session.profile_id||typeof session.username!=='string'||!session.username||typeof session.private_library!=='boolean'))throw transientError('账号信息暂时不完整，请重试。','response');
 const changed=!!accountSession&&(accountSession.profile_id!==session.profile_id||accountSession.username!==session.username||accountSession.private_library!==session.private_library);
 if(changed){
  authEpoch++;authenticated=false;clearTimeout(pollTimer);clearPrivateUI();resetAccountSession();
 }
 accountSession=session.authenticated?{username:session.username,profile_id:session.profile_id,private_library:session.private_library,teacher_voice:session.teacher_voice===true}:null;
 accountValidationRequired=false;authenticated=!!session.authenticated;
 document.body.removeAttribute('data-session-checking');
 return changed;
}
async function validateAccountSession(){
 if(!accountSession)return authenticated;
 if(accountValidationRequest)return accountValidationRequest;
 accountValidationRequired=true;
 const pending=checkSession();
 accountValidationRequest=pending;
 try{return await pending;}finally{if(accountValidationRequest===pending)accountValidationRequest=null;}
}
function setAccountForm(mode){
 if(accountBusy)return;
 accountFormMode=mode;const register=mode==='register';
 $('account-login-tab').classList.toggle('selected',!register);$('account-login-tab').setAttribute('aria-pressed',String(!register));
 $('account-register-tab').classList.toggle('selected',register);$('account-register-tab').setAttribute('aria-pressed',String(register));
 $('account-heading').textContent=register?'创建你的围棋账号':'登录后接着练';
 $('account-description').textContent=register?'不需要手机号，取个名字就能开始。':'练习、棋局和星星，跟着你的账号走。';
 $('register-confirmation').hidden=!register;$('account-password-confirm').required=register;
 $('account-password').autocomplete={login:'current-password',register:'new-password'}[mode];
 $('account-password-confirm').value='';$('account-password').value='';
 resetPasswordVisibility();
 $('login-submit').textContent=register?'创建账号，开始练习':'进入练习室';$('login-status').textContent='';
}
function notifyAccountChange(){try{localStorage.setItem('go-coach-account-change',`${Date.now()}:${Math.random()}`);}catch{}}
function resetPasswordVisibility(){
 for(const input of document.querySelectorAll('.password-input input')){input.type='password';const button=input.nextElementSibling;button.textContent='显示';button.setAttribute('aria-label','显示密码');button.setAttribute('aria-pressed','false');}
}
function setupPasswordVisibility(){
 for(const input of document.querySelectorAll('#login-form input[type=password],#password-form input[type=password]')){
  const wrap=textEl('div','','password-input'),toggle=textEl('button','显示','password-toggle');toggle.type='button';toggle.setAttribute('aria-label','显示密码');toggle.setAttribute('aria-controls',input.id);toggle.setAttribute('aria-pressed','false');
  input.before(wrap);wrap.append(input,toggle);
  toggle.onclick=()=>{const show=input.type==='password';input.type=show?'text':'password';toggle.textContent=show?'隐藏':'显示';toggle.setAttribute('aria-label',show?'隐藏密码':'显示密码');toggle.setAttribute('aria-pressed',String(show));};
 }
}
async function accountPost(path,payload,{profile=null}={}){
 const epoch=authEpoch;
 return timedFetch(`/api/account/${path}`,{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json',...(profile?{'X-Go-Profile':profile}:{})},body:JSON.stringify(payload)},20000,async response=>{
  if(profile&&epoch!==authEpoch)throw Object.assign(new Error('账号已改变，请重新确认。'),{cancelled:true});
  let result;try{result=await response.json();}catch{throw new Error('暂时没有收到完整回应，请稍后重试。');}
  if(!response.ok){if(response.status===401&&profile)lockSession();throw Object.assign(new Error(result.error||result.message||'这次没有完成，请稍后再试。'),{status:response.status});}
  return result;
 });
}
async function downloadAccountSgf(link){
 const epoch=authEpoch,profile=accountSession?.profile_id;
 try{
  if(!await validateAccountSession()||epoch!==authEpoch||accountSession?.profile_id!==profile)return;
  const blob=await timedFetch(link.href,{cache:'no-store',credentials:'same-origin',headers:{'X-Go-Profile':profile}},12000,async response=>{
   if(epoch!==authEpoch)return null;
   if(response.status===401){lockSession();return null;}
   if(response.status===409){await validateAccountSession();throw new Error('账号已改变，请确认当前棋局后再导出。');}
   if(!response.ok)throw new Error('棋谱暂时无法导出，请稍后重试。');
   return response.blob();
  });
  if(!blob||epoch!==authEpoch)return;
  saveSgf(blob,link.download||'practice.sgf');
 }catch(error){if(epoch===authEpoch)toast(error.message);}
}
function resetSessionRecovery(){clearTimeout(sessionRetryTimer);sessionRetryTimer=null;sessionRetryAttempt=0;sessionRequest=null;}
function scheduleSessionRetry(epoch){
 clearTimeout(sessionRetryTimer);sessionRetryTimer=null;
 if(epoch!==authEpoch||authenticated&&!(typeof accountValidationRequired!=='undefined'&&accountValidationRequired)||document.hidden||!navigator.onLine)return;
 const delay=Math.min(30000,1000*2**Math.min(sessionRetryAttempt++,5));
 sessionRetryTimer=setTimeout(()=>{sessionRetryTimer=null;if(epoch===authEpoch&&(!authenticated||typeof accountValidationRequired!=='undefined'&&accountValidationRequired)&&!document.hidden&&navigator.onLine)checkSession()},delay);
}
async function init(){
 if(!authenticated)return;
 const epoch=authEpoch;
 try{
  if(typeof renderAccountAccess==='function')renderAccountAccess();
  loadTeachingVideos();$('login-panel').hidden=true;$('private-app').hidden=false;$('logout').hidden=!cloudMode;$('confirm-enabled').checked=confirmMoves();
  await refresh();if(!authenticated||epoch!==authEpoch)return;await loadLLMSettings();if(!authenticated||epoch!==authEpoch)return;
  try{await reloadLessonCatalog(state?.sync?.catalog_revision??null)}catch(error){if(authenticated)toast('练习列表暂时未载入，稍后会自动重试。');return}
 }finally{schedulePoll()}
}
async function checkSession(){
 if(document.hidden||!navigator.onLine)return false;
 if(sessionRequest?.epoch===authEpoch)return sessionRequest;
 clearTimeout(sessionRetryTimer);sessionRetryTimer=null;
 const epoch=authEpoch,pending=(async()=>{
  let response,session;
  try{
   ({response,session}=await timedFetch('/api/session',{cache:'no-store',credentials:'same-origin'},12000,async response=>({response,session:response.status===404?null:await response.json()})));
   if(epoch!==authEpoch)return false;
   if(response.status!==404&&(!response.ok||!session||typeof session.cloud!=='boolean'||typeof session.authenticated!=='boolean'))throw transientError('会话服务暂时不可用。','response');
   if(session?.accounts===true){
    const wasAuthenticated=authenticated;cloudMode=!!session.cloud;
    const changed=applyAccountSession(session);
    sessionRetryAttempt=0;connected(true);
    if(authenticated){if(changed||!wasAuthenticated||!state)await init();else{$('private-app').hidden=false;renderAccountAccess();}}
    else lockSession();
    return true;
   }
  }catch(error){
   if(epoch!==authEpoch)return false;
   if(!authenticated)$('login-panel').hidden=false;$('login-status').textContent='暂时无法连接，正在自动重试。';connected(false,{force:!navigator.onLine});scheduleSessionRetry(epoch);return false;
  }
  sessionRetryAttempt=0;
  if(response.status===404){cloudMode=false;authenticated=true;}else{cloudMode=!!session.cloud;authenticated=!!session.authenticated||!cloudMode;}
  connected(true);
  if(authenticated){try{await init()}catch(error){if(epoch===authEpoch)reportRenderError()}}else lockSession();
  return true;
 })();
 pending.epoch=epoch;sessionRequest=pending;try{return await pending}finally{if(sessionRequest===pending)sessionRequest=null}
}
function setupAccountControls(){
setupPasswordVisibility();
function saveSgf(blob,name){
 const url=URL.createObjectURL(blob),download=textEl('a');download.href=url;download.download=name;download.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
document.addEventListener('click',event=>{
 const link=event.target.closest('a[download]');
 if(link&&sandbox&&link.closest('.board-foot')){event.preventDefault();saveSgf(new Blob([sandboxSgf()],{type:'application/x-go-sgf'}),'free-board.sgf');return;}
 if(!accountSession||!link)return;
 const url=new URL(link.href,location.origin);
 if(url.origin!==location.origin||url.pathname!=='/api/sgf')return;
 event.preventDefault();void downloadAccountSgf(link);
});
$('account-login-tab').onclick=()=>setAccountForm('login');
$('account-register-tab').onclick=()=>setAccountForm('register');
$('login-form').onsubmit=async e=>{
 e.preventDefault();if(accountBusy)return;
 const username=$('account-username').value.trim(),password=$('account-password').value,register=accountFormMode==='register';
 if(!/^[\p{Script=Han}A-Za-z0-9_-]{2,24}$/u.test(username)){$('login-status').textContent='账号名请用 2–24 位汉字、英文字母、数字、下划线或短横线。';return;}
 if(password.length<10||password.length>128){$('login-status').textContent='密码需要 10–128 个字符。';return;}
 if(register&&password!==$('account-password-confirm').value){$('login-status').textContent='两次密码还没有对上，请再看一眼。';return;}
 accountBusy=true;$('login-submit').disabled=true;$('login-status').textContent=register?'正在为你准备练习室…':'正在登录…';
 try{
  const signedIn=await accountPost(register?'register':'login',{username,password});
  authEpoch++;resetSessionRecovery();clearPrivateUI();applyAccountSession(signedIn);
  notifyAccountChange();
  const epoch=authEpoch;
  void init().catch(()=>{if(epoch===authEpoch&&authenticated)reportRenderError();});
 }catch(error){$('login-status').textContent=navigator.onLine?error.message:'当前离线，联网后继续。';}
 finally{$('account-password').value='';$('account-password-confirm').value='';resetPasswordVisibility();accountBusy=false;$('login-submit').disabled=false;}
};
$('logout').onclick=async()=>{
 if(accountBusy)return;accountBusy=true;const profile=accountSession?.profile_id;
 lockSession();$('login-submit').disabled=true;$('login-status').textContent='正在退出…';
 try{await accountPost('logout',{}, {profile});notifyAccountChange();$('login-status').textContent='已退出。下次再来，接着进步。';}
 catch(error){$('login-status').textContent='页面已锁定。退出请求未送达，请联网后刷新并退出。';}
 finally{accountBusy=false;$('login-submit').disabled=false;}
};
$('open-password').onclick=()=>{$('password-form').reset();resetPasswordVisibility();$('password-status').textContent='';openDrawer('password-dialog');};
$('password-dialog').addEventListener('close',()=>{$('password-form').reset();resetPasswordVisibility();});
$('password-form').onsubmit=async e=>{
 e.preventDefault();if(accountBusy||!accountSession)return;
 const password=$('current-password').value,newPassword=$('new-password').value;
 if(password.length<10||password.length>128||newPassword.length<10||newPassword.length>128){$('password-status').textContent='密码需要 10–128 个字符。';return;}
 if(newPassword!==$('new-password-confirm').value){$('password-status').textContent='两次新密码还没有对上，请再看一眼。';return;}
 if(newPassword===password){$('password-status').textContent='换一个与旧密码不同的新密码吧。';return;}
 const epoch=authEpoch,profile=accountSession.profile_id;
 accountBusy=true;$('password-submit').disabled=true;$('password-status').textContent='正在保存…';
 try{await accountPost('password',{password,newPassword},{profile});if(epoch===authEpoch){$('password-form').reset();$('password-status').textContent='新密码已保存。安心留在这里，继续下一手。';notifyAccountChange();}}
 catch(error){if(epoch===authEpoch)$('password-status').textContent=error.message;}
 finally{accountBusy=false;$('password-submit').disabled=false;}
};
}
async function resumeSession(){
 if(accountSession){
  if(!await validateAccountSession())return;
 }
 if(authenticated){await lightSync();schedulePoll();if(state?.match?.local_first&&accountSession?.private_library&&!document.hidden){render();scheduleComputer();}if(!accountSession||accountSession.private_library)loadTeachingVideos(true);}else await checkSession();
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&actionRequest?.computing){aiAttemptKey=null;actionRequest.controller.abort();}
 if(document.hidden&&sandbox?.local&&sandbox.autoColor){cancelSandboxAi();sandbox.autoColor=0;sandbox.note='已暂停本机陪练。';render();}
 if(document.hidden){clearTimeout(pollTimer);clearTimeout(sessionRetryTimer);sessionRetryTimer=null;if(accountSession){accountValidationRequired=true;pendingMove=null;stopTeachingPlayback();document.body.setAttribute('data-session-checking','');}}
 else void resumeSession();
});
window.addEventListener('pageshow',event=>{if(event.persisted)void resumeSession();});
window.addEventListener('storage',event=>{if(event.key==='go-coach-account-change'){if(accountSession){accountValidationRequired=true;document.body.setAttribute('data-session-checking','');}if(!document.hidden)void resumeSession();}});
function networkState(){$('offline-banner').hidden=navigator.onLine;if(!navigator.onLine){connected(false,{force:true});pendingMove=null;if(state)render();}else void resumeSession();}
window.addEventListener('online',networkState);window.addEventListener('offline',networkState);$('offline-banner').hidden=navigator.onLine;
setupAccountControls();
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install-app').hidden=false;});$('install-app').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install-app').hidden=true;}};
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
checkSession();

function renderBoardChrome(){
 document.body.classList.add('session-ready');
 document.querySelector('.board-card').classList.toggle('answer-lesson',state.lesson?.interaction==='choose_answer');
 const board=$('board');
 if(board.dataset.focused==='true'){const [minX,minY,maxX,maxY]=board.dataset.visibleBounds.split(',').map(Number);$('board-eyebrow').textContent=`${state.size} 路 · 局部 ${cols[minX]}${state.size-minY}–${cols[maxX]}${state.size-maxY} · 虚线非边界`;}
 $('current-learner').textContent=state.profile?.name||'学习者';
 const practiceNames={recommended:'推荐练习',sequential:'按顺序练',review:'复习错题'};
 $('current-mode').textContent=state.mode==='lesson'?(practiceNames[state.practice_mode]||'推荐练习'):state.match?.mode==='human_ai'?'人机对弈':state.match?.mode==='two_player'?'双人对弈':'自由对弈';
 renderFinishedMatch();
 const hasFeedback=!$('inline-assessment').hidden;
 $('coach-question').hidden=state.match?.mode==='two_player';
 const aiReady=!$('coach-question').hidden&&!!currentExplanation();
 $('open-coach').dataset.aiReady=String(aiReady);
 const drawer=state.mode!=='lesson'?'讲解':!state.lesson_attempted?'提示':'看视频';
 $('coach-title').textContent={'提示':'提示与视频','看视频':'视频讲解'}[drawer]||'这一手的讲解';
 $('open-coach').textContent=aiReady?'看回答':llmBusy?'思考中…':drawer==='看视频'&&!$('teacher-video').hidden?'更多讲解':drawer;
 $('open-coach').classList.toggle('has-feedback',aiReady||state.mode!=='lesson'&&hasFeedback);
 $('open-coach').setAttribute('aria-label',aiReady?'老师讲解已就绪':`打开${$('coach-title').textContent}`);
 // A demo has its own controls in the explanation card; an answered problem has nothing to undo.
 $('open-coach').hidden=!!state.demo_active;
 $('restart').hidden=!!state.demo_active||state.mode==='free'&&!!state.match;
 $('undo').hidden=!!state.demo_active||state.mode==='free'&&state.ended||state.mode==='lesson'&&state.lesson_attempted&&!state.lesson_playout;
 $('inspection').hidden=!$('inspection').textContent;
 if(state.mode==='lesson'){
  const started=!!state.moves?.length,judged=!!state.lesson?.interaction&&!started;
  if(!started&&!state.lesson_attempted)$('restart').hidden=true;
  if(!state.history?.length||judged)$('undo').hidden=true;
  $('coach-question').hidden=true;
 }
 $('board-options').querySelector('summary').textContent=state.mode==='free'?'对局信息':'本题信息';
 $('pass').hidden=state.mode==='free'&&state.ended||state.mode==='lesson'&&(!state.lesson_playout||!!state.lesson?.interaction&&!state.moves?.length);
 const actions=document.querySelector('.board-actions');actions.hidden=!!teacherPlayback?.inline||[...actions.children].every(b=>b.hidden);
 $('inline-teacher-replay').hidden=!teacherPlayback?.inline;
 if(sandbox){$('inline-assessment').hidden=true;$('captures').textContent=sandboxCaptures();}
 if(teacherPlayback?.inline)$('board-teacher').hidden=true;
 renderSandboxChrome();
 tidyLessonFeedback();
 renderAccountAccess();
}
// Keep the side panel short: the drawer adds nothing once the teacher card offers the video; an answered problem needs no "已作答" pill, and a correct
// answer with its own "为什么对" card does not need a second success line above it.
function tidyLessonFeedback(){
 const answered=state.mode==='lesson'&&state.lesson_attempted&&!state.lesson_playout&&!state.demo_active;
 $('turn-pill').hidden=(answered||state.lesson_playout&&state.computer_turn&&computerAvailable())&&!(typeof sandbox!=='undefined'&&sandbox);
 const retry=answered&&state.assessment?.correct===false;
 $('restart').className=retry?'primary':'secondary';$('restart').style.order=retry?'-2':'';
 if(retry)$('restart').textContent='再试一次';
 $('ai-move').className='primary';
 if(state.mode==='lesson'&&state.lesson_attempted&&$('open-coach').dataset.aiReady!=='true'&&!$('teacher-video').hidden&&$('coach-card').hidden)$('open-coach').hidden=true;
 const detail=$('inline-assessment').querySelector('.inline-assessment-detail');
 if(detail&&!$('board-teacher').hidden&&detail.textContent===$('board-teacher-tip').textContent){
  detail.hidden=true;
  if(answered&&state.assessment?.correct===true)$('inline-assessment').hidden=true;
 }
 if(!sandbox&&state.mode==='lesson'&&!$('board-teacher').hidden&&!$('teacher-solution').hidden){
  $('lesson-why-play').hidden=true;
  if(!$('teacher-retry').hidden)$('restart').hidden=true;
  if(state.lesson_playout){
   if(state.assessment?.review?.source==='deferred')$('inline-assessment').hidden=true;
   $('ai-move').hidden=true;
   if(!$('teacher-back').hidden)$('undo').hidden=true;
   if(state.computer_turn&&!inspection)$('inspection').hidden=true;
  }
  if(state.assessment?.correct===true)$('inline-assessment').hidden=true;
  if(!$('lesson-why-demos').childElementCount)$('lesson-why').hidden=true;
 }
 if(answered||state.lesson_playout&&state.lesson?.interaction&&!state.moves?.length){if(state.lesson?.interaction&&!$('board-teacher').hidden)$('inline-assessment').hidden=true;}
 const actions=document.querySelector('.board-actions');if(actions.children)actions.hidden=actions.hidden||[...actions.children].every(b=>b.hidden);
 const title=$('lesson-why-title'),explained=state.assessment?.correct===true&&!$('lesson-why').hidden&&!state.demo_active;
 if(explained){
  $('inline-assessment').hidden=true;
  if(!$('board-teacher').hidden&&$('lesson-why-text').textContent===$('board-teacher-tip').textContent)$('lesson-why-text').hidden=true;
  if(!title.textContent.startsWith('✓ '))title.textContent='✓ 做对了 · '+title.textContent;
 }
}

// ---- Sound effects: short synthesized tones, no audio files, can be muted. ----
const SOUND_STORAGE='go-coach-sound';
let audioContext=null;
function soundEnabled(){try{return localStorage.getItem(SOUND_STORAGE)!=='off'}catch{return true}}
function unlockAudio(forVoice=false){
 if(forVoice!==true&&!soundEnabled())return null;
 const Context=globalThis.AudioContext||globalThis.webkitAudioContext;if(!Context)return null;
 if(!audioContext){try{audioContext=new Context();}catch{audioContext=null;return null;}}
 if(forVoice!==true&&audioContext.state==='suspended')audioContext.resume().catch(()=>{});
 return audioContext;
}
function tone(frequency,start,duration,{type='sine',volume=.26,slideTo=null}={}){
 const ctx=audioContext;if(!ctx)return;const osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+start;
 osc.type=type;osc.frequency.setValueAtTime(frequency,t);
 if(slideTo)osc.frequency.exponentialRampToValueAtTime(slideTo,t+duration);
 gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(volume,t+.015);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
 osc.connect(gain).connect(ctx.destination);osc.start(t);osc.stop(t+duration+.05);
}
function triggerSound(kind){
 if(kind==='right'){
  tone(523.25,0,.13,{type:'triangle',volume:.24});
  tone(659.25,.09,.13,{type:'triangle',volume:.25});
  tone(783.99,.18,.15,{type:'triangle',volume:.26});
  tone(1046.5,.27,.42,{type:'sine',volume:.30});
  tone(1567.98,.30,.32,{type:'sine',volume:.11});
 }else if(kind==='wrong'){
  tone(330,0,.18,{type:'triangle',volume:.26,slideTo:294});
  tone(220,.17,.36,{type:'triangle',volume:.28,slideTo:196});
  tone(165,.17,.32,{type:'sine',volume:.14});
 }else if(kind==='step'){
  tone(784,0,.10,{type:'sine',volume:.15});
  tone(1046.5,.07,.14,{type:'sine',volume:.16});
 }else if(kind==='stone'){
  tone(900,0,.045,{type:'triangle',volume:.10,slideTo:320});
 }
}
function playSound(kind){
 if(!soundEnabled())return;
 const ctx=unlockAudio();if(!ctx)return;
 if(ctx.state==='suspended'){ctx.resume().then(()=>triggerSound(kind)).catch(()=>{});return;}
 triggerSound(kind);
}
// Plays only for the learner's own answer, never for polling or other devices.
function playResultSound(previous,next,action){
 if(!previous||!next||!['play','submit_answer','submit_selection'].includes(action))return;
 if(next.mode!=='lesson'){if(action==='play'&&next.revision!==previous.revision)playSound('stone');return;}
 if(previous.profile?.id!==next.profile?.id||previous.lesson?.id!==next.lesson?.id)return;
 const before=previous.lesson_progress?.status,after=next.lesson_progress?.status,correct=next.assessment?.correct;
 if(after==='solved'&&before!=='solved')return playSound('right');
 if(after==='failed'&&before!==after)return playSound('wrong');
 if(next.revision===previous.revision||previous.lesson_playout){if(action==='play'&&next.revision!==previous.revision)playSound('stone');return;}
 // A one-move problem: the first answer decides; a multi-move one chimes softly on each right step.
 if(!previous.lesson_attempted&&next.lesson_attempted&&!next.lesson?.sequence){if(correct===true)return playSound('right');if(correct===false)return playSound('wrong');}
 if(correct===false)return playSound('wrong');
 if(after==='playing'&&correct===true)return playSound('step');
 if(action==='play')playSound('stone');
}
document.addEventListener('pointerdown',unlockAudio,{capture:true,passive:true});

// ---- Free board (自己摆棋): try both colours or turn on defender AI, saves nothing. ----
let sandbox=null,sandboxRequest=null;
function boardView(){if(!sandbox||!state)return state;return {...state,lesson:sandbox.free?null:state.lesson,size:sandbox.board.length,board:sandbox.board,last_move:sandbox.last,marks:[],to_play:sandbox.toPlay,computer_turn:false};}
function cancelSandboxAi(){
 if(typeof stopTeacherVoice==='function')stopTeacherVoice();
 if(sandboxRequest){sandboxRequest.controller.abort();sandboxRequest=null;}
 if(sandbox?.local)globalThis.LocalKataGo?.stop();
 if(sandbox)sandbox.busy=false;
}
function sandboxGroup(board,x,y){const size=board.length,color=board[y][x],stones=[],libs=new Set(),seen=new Set([x+','+y]),todo=[[x,y]];while(todo.length){const [a,b]=todo.pop();stones.push([a,b]);for(const [c,d] of [[a-1,b],[a+1,b],[a,b-1],[a,b+1]]){if(c<0||d<0||c>=size||d>=size)continue;const v=board[d][c],k=c+','+d;if(!v)libs.add(k);else if(v===color&&!seen.has(k)){seen.add(k);todo.push([c,d]);}}}return {stones,liberties:libs.size};}
function applySandboxMove(x,y,{byAi=false,pass=false}={}){
 if(!sandbox)return false;
 const color=sandbox.toPlay,colorName=color===1?'黑':'白',size=sandbox.board.length;
 if(pass){
  sandbox.history.push({board:sandbox.board,toPlay:sandbox.toPlay,last:sandbox.last,moves:[...sandbox.moves],byAi});
  sandbox.moves=[...sandbox.moves,{color,pass:true}];sandbox.last=null;sandbox.toPlay=3-color;inspection=null;
  sandbox.note=`${byAi?`电脑（${colorName}）`:`${colorName}棋`}停一手。`;render();return true;
 }
 if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=size||y>=size||sandbox.board[y][x])return false;
 const board=sandbox.board.map(row=>[...row]);board[y][x]=color;let captured=0;
 for(const [a,b] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){if(a<0||b<0||a>=size||b>=size||board[b][a]!==3-color)continue;const g=sandboxGroup(board,a,b);if(!g.liberties){captured+=g.stones.length;for(const [c,d] of g.stones)board[d][c]=0;}}
 if(!sandboxGroup(board,x,y).liberties){if(!byAi)toast('这一步自己没有气，不能下。');return false;}
 const k=board.flat().join('');if(sandbox.seenKeys.includes(k)||sandbox.history.some(h=>h.board.flat().join('')===k)){if(!byAi)toast('打劫：不能马上提回，先在别处下一手。');return false;}
 sandbox.history.push({board:sandbox.board,toPlay:sandbox.toPlay,last:sandbox.last,moves:[...sandbox.moves],byAi});
 sandbox.board=board;sandbox.last={x,y};sandbox.moves=[...sandbox.moves,{color,x,y}];sandbox.toPlay=3-color;inspection=null;
 playSound('stone');
 const moveLabel=`${cols[x]}${size-y}`;
 sandbox.note=byAi?`电脑（${colorName}）应 ${moveLabel}${captured?`，提掉 ${captured} 子`:''}。`:(captured?`${colorName}提掉 ${captured} 子。`:'');
 render();
 if(typeof speakBoardTeacher==='function'&&sandbox.autoColor!==sandbox.toPlay){
  speakBoardTeacher(byAi?Math.max(0,sandbox.moves.length-2):sandbox.moves.length-1);
 }
 return true;
}
async function requestSandboxAi(){
 if(!sandbox||sandbox.busy||!state)return;
 if(!sandbox.local&&!navigator.onLine){sandbox.autoColor=0;sandbox.note='当前离线，联网后点“电脑一直下”重试。';render();return;}
 const target=sandbox,moveLen=sandbox.moves.length,color=sandbox.toPlay,op={controller:new AbortController()};
 sandboxRequest=op;sandbox.busy=true;sandbox.note='电脑正在算局部杀招…';render();
 try{
  const report=note=>{if(sandboxRequest===op&&sandbox===target){target.note=note;renderSandboxChrome();}};
  let res;
  if(target.local){
   res=target.humanLevel?await LocalKataGo.humanMove(target,target.humanLevel,op.controller.signal,report)
    :await LocalKataGo.move(target,op.controller.signal,report);
  }else{
   res=await request('/api/sandbox-move',{method:'POST',body:JSON.stringify({size:target.board.length,board:target.board,initial_board:target.baseBoard,initial_player:target.basePlayer,to_play:color,moves:target.moves}),signal:op.controller.signal,handleConflict:false,timeoutMs:50000});
  }
  if(sandboxRequest!==op||sandbox!==target||sandbox.moves.length!==moveLen||sandbox.toPlay!==color)return;
  sandboxRequest=null;sandbox.busy=false;
  const applied=res?.pass?applySandboxMove(0,0,{byAi:true,pass:true}):applySandboxMove(res?.x,res?.y,{byAi:true});
  if(!applied){sandbox.autoColor=0;sandbox.note='没有找到合法应手，已暂停电脑。';render();}
 }catch(error){
  if(sandboxRequest!==op||sandbox!==target)return;
  sandboxRequest=null;sandbox.autoColor=0;
  sandbox.busy=false;sandbox.note=target.local?(error.message||'本机计算未完成，可重试或手动摆棋。'):'已暂停，点“电脑一直下”重试。';toast(error.message||'KataGo 暂时没有完成应手。');render();
 }
}
function sandboxPlay(x,y){
 if(!sandbox||sandbox.busy)return;
 if(!applySandboxMove(x,y,{byAi:false}))return;
 if(sandbox&&sandbox.autoColor===sandbox.toPlay)void requestSandboxAi();
}
// 离开自由下棋时把棋盘留在当前页面，回来接着摆。9 路和 19 路各留一盘。
function parkSandbox(){
 if(!sandbox?.free)return;
 cancelSandboxAi();
 parkedBoards.set(sandbox.board.length,{...sandbox,autoColor:0,busy:false,note:''});
 parkedBoards.last=sandbox.board.length;
}
function openFreeBoard(size=parkedBoards.last||9){
 if(!state)return;
 const level=sandbox?.free?sandbox.humanLevel:null;
 clearTeacherReplay();parkSandbox();
 const saved=parkedBoards.get(size);
 if(!saved||saved.profileId!==state.profile?.id){startSandbox(false,false,true,size);return;}
 sandbox={...saved,lessonId:state.lesson?.id,mode:state.mode,humanLevel:level??saved.humanLevel};
 pendingMove=null;inspection=null;render();
}
function startSandbox(fromStart=false,keepAuto=false,empty=false,size=state?.size||9){
 if(!state)return;
 const prevAuto=keepAuto&&sandbox?sandbox.autoColor:0;
 const humanLevel=empty&&sandbox?.free?sandbox.humanLevel:0;
 cancelSandboxAi();
 const local=typeof accountSession!=='undefined'&&!!accountSession;
 const basePlayer=empty?1:state.initial_player||state.to_play||1,defenderColor=keepAuto&&sandbox?sandbox.defenderColor:3-basePlayer;
 const baseBoard=empty?Array.from({length:size},()=>Array(size).fill(0)):(state.initial_board||state.board).map(row=>[...row]);
 const board=empty?baseBoard.map(row=>[...row]):((fromStart?state.initial_board:state.board)||state.board).map(row=>[...row]);
 const initialMoves=fromStart||empty?[]:(state.moves||[]).map(m=>m.pass?{color:m.color,pass:true}:{color:m.color,x:m.x,y:m.y});
 const priorKeys=fromStart||empty?[]:(state.history||[]).map(h=>h.board?.flat?.().join('')||'').filter(Boolean);
 sandbox={board,baseBoard,basePlayer,moves:initialMoves,seenKeys:priorKeys,toPlay:empty?1:fromStart?basePlayer:state.to_play,last:fromStart||empty?null:state.last_move,defenderColor,autoColor:prevAuto,busy:false,history:[],note:'',profileId:state.profile?.id,lessonId:state.lesson?.id,mode:state.mode,free:empty};
 sandbox.local=local;
 sandbox.humanLevel=humanLevel;
 pendingMove=null;inspection=null;render();
 if(sandbox.autoColor===sandbox.toPlay)void requestSandboxAi();
}
function sandboxCaptures(){
 const lost=[0,0,0];
 for(const row of sandbox.baseBoard)for(const color of row)lost[color]++;
 for(const move of sandbox.moves)if(!move.pass)lost[move.color]++;
 for(const row of sandbox.board)for(const color of row)lost[color]--;
 return `黑提 ${lost[2]} 子 · 白提 ${lost[1]} 子`;
}
// The server only knows the saved game, so a free board writes its own record.
function sandboxSgf(){
 const point=(x,y)=>String.fromCharCode(97+x,97+y),size=sandbox.board.length;
 let text=`(;GM[1]FF[4]CA[UTF-8]AP[GoCoach:Board]SZ[${size}]KM[7.5]RU[Chinese]PL[${sandbox.basePlayer===2?'W':'B'}]`;
 for(const [color,tag] of [[1,'AB'],[2,'AW']]){
  let stones='';
  sandbox.baseBoard.forEach((row,y)=>row.forEach((value,x)=>{if(value===color)stones+=`[${point(x,y)}]`;}));
  if(stones)text+=tag+stones;
 }
 for(const move of sandbox.moves)text+=`;${move.color===1?'B':'W'}[${move.pass?'':point(move.x,move.y)}]`;
 return text+')';
}
function renderSandboxChrome(){
 const bar=$('sandbox-bar'),on=!!sandbox;if(!bar)return;
 bar.hidden=!on;$('sandbox-start').hidden=on||!state||state.mode!=='lesson'||state.demo_active||state.lesson?.interaction==='choose_answer'||state.lesson?.interaction==='select_stones'&&!state.lesson_attempted;
 document.querySelector('.board-card')?.classList.toggle('sandbox-active',on);
 if(on){
  for(const id of ['open-coach','next-result','undo','pass','restart','ai-move'])$(id).hidden=true;
  const defName=(sandbox.defenderColor||2)===1?'黑':'白',atkName=defName==='白'?'黑':'白',autoOn=!!sandbox.autoColor,engineOk=sandbox.local?!!globalThis.LocalKataGo?.supported():!!state.engine?.available;
  $('sandbox-turn').textContent=`自己摆棋 · ${sandbox.busy?'KataGo 正在推演…':`轮到${sandbox.toPlay===1?'黑':'白'}`}`+(sandbox.note&&!sandbox.busy?' · '+sandbox.note:'');
  const toggle=$('sandbox-ai-toggle');
  if(toggle){toggle.hidden=!engineOk;toggle.disabled=!engineOk;toggle.setAttribute('aria-pressed',String(autoOn));toggle.textContent=autoOn?'⏸ 暂停电脑':'▶ 电脑一直下';}
  const help=$('sandbox-help');
  if(help)help.textContent=autoOn?`你执${atkName}，KataGo 执${defName}。它会推演局部变化，点“暂停电脑”就能自己摆。`:engineOk?`点“电脑一直下”，让 KataGo 执${defName}陪你练。不记成绩。`:'可以自己摆黑白两边的棋。不记成绩。';
  if(typeof resetArmed==='undefined'||!resetArmed)$('sandbox-reset').textContent=sandbox.free?'清空棋盘':'回到题目开始';
  $('sandbox-exit').hidden=!!sandbox.free;
  if(sandbox.local){
   toggle.textContent=autoOn?'暂停电脑':'和电脑下';
   $('sandbox-turn').textContent=sandbox.busy?sandbox.note:`轮到${sandbox.toPlay===1?'黑':'白'}棋`+(sandbox.note?' · '+sandbox.note:'');
   const grade=globalThis.LocalKataGo?.grade?.(sandbox.board.length);
   const speed=grade?`自动 · ${grade.name}（下一手目标 ${grade.visits} 次搜索）`:'首手自动测速';
   const detail=autoOn?`你执${atkName}，本机 KataGo 执${defName}`:'KataGo 在本机计算，首次下载约 12 MB';
   help.textContent=!engineOk?'这台设备暂不支持本机陪练，可以手动摆棋。':`${detail}。${speed}。本局不保存、不计分。`;
   if(engineOk&&sandbox.humanLevel){
    toggle.textContent=autoOn?'暂停电脑':'和电脑下';
    help.textContent=(autoOn?`你执${atkName}，真人风格 ${sandbox.humanLevel} 档执${defName}。`:'首次下载约 98 MB，建议使用 Wi-Fi。')+'仅在本机计算，不保存棋局。';
   }
  }
  $('sandbox-undo').disabled=!sandbox.history.length&&!sandbox.busy;
  $('sandbox-switch').disabled=sandbox.busy;
  $('sandbox-reset').disabled=sandbox.busy;
  $('turn-pill').className='turn-pill'+(sandbox.toPlay===2?' white':'');$('turn-pill').querySelector('span').textContent=sandbox.busy?'摆棋 · 电脑思考中':`摆棋 · 轮到${sandbox.toPlay===1?'黑':'白'}棋`;
 }
 const actions=document.querySelector('.board-actions');actions.hidden=[...actions.children].every(b=>b.hidden);
 globalThis.LocalAnalysis?.render({state,sandbox,allowed:!!accountSession&&(!state.match||state.match.local_first===true||!!state.match.result),busy});
 globalThis.PracticeRoom?.render({state,sandbox,account:accountSession});
}
let resetArmed=0;
const disarmReset=()=>{if(resetArmed)clearTimeout(resetArmed);resetArmed=0;if(sandbox)$('sandbox-reset').textContent=sandbox.free?'清空棋盘':'回到题目开始';};
$('sandbox-start').onclick=()=>startSandbox(false,false);
if($('sandbox-ai-toggle'))$('sandbox-ai-toggle').onclick=()=>{
 if(!sandbox)return;
 if(sandbox.autoColor){cancelSandboxAi();sandbox.autoColor=0;sandbox.note='已暂停电脑，现在黑白都由你下。';render();return;}
 sandbox.autoColor=sandbox.defenderColor||2;sandbox.note='';render();
 if(sandbox.toPlay===sandbox.autoColor)void requestSandboxAi();
};
$('sandbox-undo').onclick=()=>{
 if(!sandbox)return;
 const wasBusy=sandbox.busy;cancelSandboxAi();
 if(!sandbox.history.length){if(wasBusy){sandbox.note='';render();}return;}
 let h=sandbox.history.pop();
 if(wasBusy&&!h.byAi){Object.assign(sandbox,{board:h.board,toPlay:h.toPlay,last:h.last,moves:h.moves,note:''});inspection=null;render();return;}
 if(sandbox.autoColor&&h.byAi){
  if(sandbox.history.length)h=sandbox.history.pop();
  else sandbox.autoColor=0;
 }
 Object.assign(sandbox,{board:h.board,toPlay:h.toPlay,last:h.last,moves:h.moves,note:''});inspection=null;render();
};
$('sandbox-switch').onclick=()=>{if(!sandbox||sandbox.busy)return;sandbox.toPlay=3-sandbox.toPlay;sandbox.note='';if(sandbox.autoColor===sandbox.toPlay)void requestSandboxAi();else render();};
$('sandbox-reset').onclick=()=>{
 if(sandbox?.free&&sandbox.moves.length&&!resetArmed){
  resetArmed=setTimeout(disarmReset,4000);$('sandbox-reset').textContent='再点一次清空';return;
 }
 disarmReset();startSandbox(true,true,!!sandbox?.free,sandbox?.board.length||state.size);
};
$('sandbox-exit').onclick=()=>{cancelSandboxAi();sandbox=null;inspection=null;render();scheduleComputer();};
$('sound-enabled').checked=soundEnabled();
$('sound-enabled').onchange=e=>{try{localStorage.setItem(SOUND_STORAGE,e.target.checked?'on':'off')}catch{}if(e.target.checked){unlockAudio();playSound('right');}};
if($('sound-test-right'))$('sound-test-right').onclick=()=>{unlockAudio();playSound('right');};
if($('sound-test-wrong'))$('sound-test-wrong').onclick=()=>{unlockAudio();playSound('wrong');};

// Grade the first play before scheduling a reply. Later practice moves can include it.
function lessonReplyAllowed(){
 return state?.mode!=='lesson'||!!state.lesson_playout;
}

if(typeof ResizeObserver!=='undefined')new ResizeObserver(entries=>{document.documentElement.style.setProperty('--play-launcher-height',`${Math.ceil(entries[0].target.getBoundingClientRect().height)+12}px`);}).observe(document.querySelector('.play-launcher'));
if(typeof ResizeObserver!=='undefined')new ResizeObserver(([entry])=>document.documentElement.style.setProperty('--tools-height',`${entry.target.offsetHeight}px`)).observe(document.querySelector('.play-tools'));
$('match-settings').addEventListener('toggle',()=>{document.querySelector('.play-launcher').dataset.settingsOpen=String($('match-settings').open);});
