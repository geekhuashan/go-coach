export const SERVICE_ORIGIN='https://go.huashan.app';

export type Session={token:string;username:string};
export type LearningProgress={
  completed:number;
  total:number|null;
  currentTitle:string|null;
  chapter:string|null;
  attempts:number|null;
  independent:number|null;
};

export class AccountError extends Error {
  status:number;
  constructor(message:string,status=0){
    super(message);
    this.status=status;
  }
}

export function validateCredentials(username:string,password:string):string|null{
  const length=Array.from(username).length;
  if(length<2||length>24||!/^[\p{Script=Han}A-Za-z0-9_-]+$/u.test(username)){
    return '账号名需为 2–24 位汉字、英文字母、数字、_ 或 -。';
  }
  if(Array.from(password).length<10||Array.from(password).length>128){
    return '密码需为 10–128 个字符。';
  }
  return null;
}

function record(value:unknown):Record<string,unknown>{
  return typeof value==='object'&&value!==null&&!Array.isArray(value)?value as Record<string,unknown>:{};
}

function count(value:unknown):number|null{
  return typeof value==='number'&&Number.isFinite(value)&&value>=0?Math.floor(value):null;
}

function label(value:unknown):string|null{
  return typeof value==='string'&&value.trim()?value.slice(0,200):null;
}

export function learningProgress(value:unknown):LearningProgress{
  const state=record(value);
  const progress=record(state.practice_progress);
  const learning=record(state.learning);
  const lesson=record(state.lesson);
  const ids=Array.isArray(state.completed_lesson_ids)
    ?new Set(state.completed_lesson_ids.filter(id=>typeof id==='string')).size:null;
  return {
    completed:count(progress.completed)??ids??0,
    total:count(progress.total),
    currentTitle:label(lesson.title),
    chapter:label(progress.chapter)??label(progress.book_title),
    attempts:count(learning.attempts_count),
    independent:count(learning.independent_correct),
  };
}

export function allowedBoardUrl(url:string):boolean{
  if(url==='about:blank')return true;
  try{return new URL(url).origin===SERVICE_ORIGIN;}catch{return false;}
}

export function allowedNavigation(request:{url:string,isTopFrame?:boolean,hasTargetFrame?:boolean}):boolean{
  if(allowedBoardUrl(request.url))return true;
  if(request.isTopFrame!==false||request.hasTargetFrame!==true)return false;
  return /^https:\/\/(?:player\.bilibili\.com\/player|www\.bilibili\.com\/blackboard\/webplayer\/mbplayer)\.html\?bvid=BV[a-zA-Z0-9]{10}&p=\d+&autoplay=0&danmaku=0$/.test(request.url);
}

export function logoutMessage(data:string,url:string):boolean{
  if(!allowedBoardUrl(url)||url==='about:blank')return false;
  if(data==='logout')return true;
  try{return record(JSON.parse(data)).type==='logout';}catch{return false;}
}

export function boardHttpFailure(url:string,status:number):'session'|'document'|null{
  if(!allowedBoardUrl(url)||url==='about:blank')return null;
  const pathname=new URL(url).pathname;
  if(pathname!=='/app'&&pathname!=='/')return null;
  if(status===401||status===403)return 'session';
  return status>=400?'document':null;
}

export function boardSource(token:string){
  return {uri:`${SERVICE_ORIGIN}/app`,headers:{Authorization:`Bearer ${token}`}};
}

export class AccountApi {
  private transport:typeof fetch;
  constructor(transport:typeof fetch=fetch){
    this.transport=transport;
  }

  private async request(path:string,token?:string,body?:unknown):Promise<unknown>{
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),15000);
    try{
      const response=await this.transport(`${SERVICE_ORIGIN}${path}`,{
        method:body===undefined?'GET':'POST',
        headers:{
          Accept:'application/json',
          'X-Go-Client':'mobile',
          ...(body!==undefined?{'Content-Type':'application/json'}:{}),
          ...(token?{Authorization:`Bearer ${token}`}:{})
        },
        ...(body!==undefined?{body:JSON.stringify(body)}:{}),
        credentials:'omit',
        redirect:'error',
        signal:controller.signal,
      });
      if(!response.ok){
        const messages:Record<number,string>={
          400:'提交的信息不符合要求，请检查后重试。',
          401:'账号或密码无效，或登录已过期。',
          403:'当前账号不能完成此操作，请重新登录。',
          409:'这个账号名已被使用，请换一个。',
          429:'操作太频繁，请稍后重试。',
        };
        throw new AccountError(messages[response.status]||'服务暂时不可用，请稍后重试。',response.status);
      }
      if(response.status===204)return {};
      try{return await response.json();}catch{throw new AccountError('服务返回格式不正确，请稍后重试。');}
    }catch(error){
      if(error instanceof AccountError)throw error;
      throw new AccountError('连接未成功，请检查网络后重试。');
    }finally{clearTimeout(timer);}
  }

  async authenticate(mode:'login'|'register',username:string,password:string):Promise<Session>{
    const invalid=validateCredentials(username,password);
    if(invalid)throw new AccountError(invalid);
    const data=record(await this.request(`/api/account/${mode}`,undefined,{username,password}));
    if(typeof data.token!=='string'||!data.token||typeof data.username!=='string'||!data.username){
      throw new AccountError('登录响应缺少会话信息，请稍后重试。');
    }
    return {token:data.token,username:data.username};
  }

  async me(token:string):Promise<string>{
    const data=record(await this.request('/api/account/me',token));
    if(typeof data.username!=='string'||!data.username)throw new AccountError('账号信息暂不可用，请重试。');
    return data.username;
  }

  async progress(token:string):Promise<LearningProgress>{
    return learningProgress(await this.request('/api/state',token));
  }

  async logout(token:string):Promise<void>{
    try{await this.request('/api/account/logout',token,{});}
    catch(error){
      if(!(error instanceof AccountError)||![401,403].includes(error.status))throw error;
    }
  }

  async password(token:string,password:string,newPassword:string):Promise<void>{
    if(!password)throw new AccountError('请填写当前密码。');
    const invalid=validateCredentials('验证',newPassword);
    if(invalid)throw new AccountError(invalid);
    await this.request('/api/account/password',token,{password,newPassword});
  }
}
