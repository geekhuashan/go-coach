import {AccountApi,AccountError} from './account.ts';
import type {LearningProgress,Session} from './account.ts';

type Vault={read:()=>Promise<string|null>;write:(token:string)=>Promise<void>;clear:()=>Promise<void>};
type BrowserSession={clear:()=>Promise<void>};
export type SessionState={
  phase:'booting'|'anonymous'|'authenticated'|'clearing'|'locked';
  session:(Session&{generation:number})|null;
  progress:LearningProgress|null;
  error:string|null;
  notice:string|null;
  busy:boolean;
  refreshing:boolean;
};

export class SessionController {
  private vault:Vault;
  private browser:BrowserSession;
  private api:AccountApi;
  private generation=0;
  private refreshRun=0;
  private cleanupRequired=false;
  private restoringToken:string|null=null;
  private vaultQueue:Promise<unknown>=Promise.resolve();
  private browserQueue:Promise<unknown>=Promise.resolve();
  private listeners=new Set<()=>void>();
  private state:SessionState={
    phase:'booting',session:null,progress:null,error:null,notice:null,busy:false,refreshing:false
  };

  constructor(api:AccountApi,vault:Vault,browser:BrowserSession){
    this.api=api;
    this.vault=vault;
    this.browser=browser;
  }

  getSnapshot=():SessionState=>this.state;
  subscribe=(listener:()=>void)=>{
    this.listeners.add(listener);
    return ()=>{this.listeners.delete(listener);};
  };
  private publish(update:Partial<SessionState>){
    this.state={...this.state,...update};
    this.listeners.forEach(listener=>listener());
  }
  private unauthorized(error:unknown){
    return error instanceof AccountError&&(error.status===401||error.status===403);
  }
  private store(action:()=>Promise<void>){
    const pending=this.vaultQueue.then(action,action);
    this.vaultQueue=pending.catch(()=>{});
    return pending;
  }
  private clearBrowser(){
    const pending=this.browserQueue.then(()=>this.browser.clear(),()=>this.browser.clear());
    this.browserQueue=pending.catch(()=>{});
    return pending;
  }

  async restore():Promise<void>{
    if(this.cleanupRequired){await this.logout(false);return;}
    const generation=++this.generation;
    this.publish({phase:'booting',session:null,progress:null,error:null,busy:false});
    try{
      await this.clearBrowser();
      const token=await this.vault.read();
      if(generation!==this.generation)return;
      if(!token){this.publish({phase:'anonymous'});return;}
      this.restoringToken=token;
      const username=await this.api.me(token);
      if(generation!==this.generation)return;
      this.publish({phase:'authenticated',session:{token,username,generation}});
      this.restoringToken=null;
      await this.refresh();
    }catch(error){
      if(generation!==this.generation)return;
      if(this.unauthorized(error)){await this.logout(false,'登录已过期，请重新登录。');return;}
      this.publish({phase:'locked',error:'暂时无法验证或读取本机安全会话。请联网后重试，或退出本机账号。'});
    }
  }

  async authenticate(mode:'login'|'register',username:string,password:string):Promise<void>{
    if(this.state.phase!=='anonymous'||this.state.busy)return;
    const generation=++this.generation;
    let acquired:Session|null=null;
    this.publish({busy:true,error:null,notice:null});
    try{
      acquired=await this.api.authenticate(mode,username,password);
      if(generation!==this.generation){
        await this.api.logout(acquired.token).catch(()=>{});
        return;
      }
      await this.clearBrowser();
      if(generation!==this.generation){
        await this.api.logout(acquired.token).catch(()=>{});
        return;
      }
      const token=acquired.token;
      await this.store(async()=>{
        if(generation===this.generation)await this.vault.write(token);
      });
      if(generation!==this.generation){
        await this.api.logout(acquired.token).catch(()=>{});
        return;
      }
      this.publish({phase:'authenticated',session:{...acquired,generation},progress:null,busy:false});
      await this.refresh();
    }catch(error){
      if(generation!==this.generation)return;
      if(acquired){
        await this.api.logout(acquired.token).catch(()=>{});
        this.cleanupRequired=true;
        await this.logout(false,'无法安全保存会话，请重试登录。');
      }else{
        this.publish({busy:false,error:error instanceof Error?error.message:'登录未成功，请重试。'});
      }
    }
  }

  async refresh():Promise<void>{
    const session=this.state.session;
    if(!session)return;
    const generation=this.generation;
    const run=++this.refreshRun;
    this.publish({refreshing:true,error:null});
    try{
      const progress=await this.api.progress(session.token);
      if(generation===this.generation&&run===this.refreshRun)this.publish({progress,refreshing:false});
    }catch(error){
      if(generation!==this.generation||run!==this.refreshRun)return;
      if(this.unauthorized(error)){await this.logout(false,'登录已过期，请重新登录。');return;}
      this.publish({refreshing:false,error:'学习进度暂未更新，请检查网络后重试。'});
    }
  }

  async changePassword(password:string,newPassword:string):Promise<boolean>{
    const session=this.state.session;
    if(!session||this.state.busy)return false;
    const generation=this.generation;
    this.publish({busy:true,error:null,notice:null});
    try{
      await this.api.password(session.token,password,newPassword);
      if(generation!==this.generation)return false;
      this.publish({busy:false,notice:'密码已更新。本机保持登录，其他设备需要重新登录。'});
      return true;
    }catch(error){
      if(generation!==this.generation)return false;
      if(this.unauthorized(error)){
        try{
          await this.api.me(session.token);
        }catch(verification){
          if(generation!==this.generation)return false;
          if(this.unauthorized(verification)){await this.logout(false,'请重新登录后再修改密码。');return false;}
        }
        if(generation===this.generation)this.publish({busy:false,error:'当前密码未通过验证，请检查后重试。'});
        return false;
      }
      this.publish({busy:false,error:error instanceof Error?error.message:'修改未成功，请重试。'});
      return false;
    }
  }

  async logout(remote=true,notice:string|null=null):Promise<void>{
    const token=this.state.session?.token??this.restoringToken;
    this.restoringToken=null;
    const generation=++this.generation;
    this.cleanupRequired=true;
    this.publish({phase:'clearing',session:null,progress:null,busy:false,refreshing:false,error:null,notice:null});
    const [clearedVault,clearedBrowser,revoked]=await Promise.allSettled([
      this.store(()=>this.vault.clear()),this.clearBrowser(),
      remote&&token?this.api.logout(token):Promise.resolve()
    ]);
    if(generation!==this.generation)return;
    if(clearedVault.status==='rejected'||clearedBrowser.status==='rejected'){
      this.publish({phase:'locked',error:'本机会话尚未清理完成，请点重试。清理完成前无法登录其他账号。'});
      return;
    }
    this.cleanupRequired=false;
    this.publish({
      phase:'anonymous',
      notice:revoked.status==='rejected'?'已退出本机；网络未通，尚未确认服务端撤销。':notice,
    });
  }
}
