import test from 'node:test';
import assert from 'node:assert/strict';
import {AccountApi} from '../src/account.ts';
import {SessionController} from '../src/session.ts';

function deferred<Value>(){
  let resolve!:(value:Value)=>void;
  let reject!:(reason?:unknown)=>void;
  const promise=new Promise<Value>((success,failure)=>{resolve=success;reject=failure;});
  return {promise,resolve,reject};
}

function fixture(transport?:typeof fetch){
  const state={token:null as string|null,clears:0,reads:0,writeFails:false,clearFails:false,offline:false,unauthorized:false,wrongPassword:false,user:'测试甲'};
  const api=new AccountApi(transport||((async(url)=>{
    if(state.offline)throw new Error('offline');
    if(state.unauthorized)return Response.json({}, {status:401});
    if(String(url).endsWith('/login')||String(url).endsWith('/register')){
      return Response.json({token:'NOT_A_REAL_TOKEN',username:state.user});
    }
    if(String(url).endsWith('/me'))return Response.json({username:state.user});
    if(String(url).endsWith('/password')&&state.wrongPassword)return Response.json({}, {status:401});
    if(String(url).endsWith('/state'))return Response.json({practice_progress:{completed:3,total:35}});
    return Response.json({ok:true});
  }) as typeof fetch));
  const vault={
    read:async()=>{state.reads++;return state.token;},
    write:async(token:string)=>{if(state.writeFails)throw new Error('unavailable');state.token=token;},
    clear:async()=>{if(state.clearFails)throw new Error('unavailable');state.token=null;},
  };
  const browser={clear:async()=>{state.clears++;}};
  return {state,api,vault,browser,controller:new SessionController(api,vault,browser)};
}

test('登录后安全保存，重启先清网页会话并验证 /me，进度归当前账号',async()=>{
  const sample=fixture();
  await sample.controller.restore();
  assert.equal(sample.controller.getSnapshot().phase,'anonymous');
  await sample.controller.authenticate('register','测试甲','PASSWORD_SENTINEL');
  assert.equal(sample.state.token,'NOT_A_REAL_TOKEN');
  assert.equal(sample.controller.getSnapshot().session?.username,'测试甲');
  assert.equal(sample.controller.getSnapshot().progress?.completed,3);
  const restarted=new SessionController(sample.api,sample.vault,sample.browser);
  await restarted.restore();
  assert.equal(restarted.getSnapshot().phase,'authenticated');
  assert.equal(sample.state.clears,3);
});

test('退出立即清空内存和进度，撤销请求未完成时也不再显示已登录页面',async()=>{
  const revoke=deferred<Response>();
  const sample=fixture((async(url)=>{
    if(String(url).endsWith('/logout'))return revoke.promise;
    if(String(url).endsWith('/login'))return Response.json({token:'NOT_A_REAL_TOKEN',username:'测试甲'});
    return Response.json({practice_progress:{completed:3,total:35}});
  }) as typeof fetch);
  await sample.controller.restore();
  await sample.controller.authenticate('login','测试甲','PASSWORD_SENTINEL');
  const pending=sample.controller.logout();
  assert.equal(sample.controller.getSnapshot().phase,'clearing');
  assert.equal(sample.controller.getSnapshot().session,null);
  assert.equal(sample.controller.getSnapshot().progress,null);
  revoke.resolve(Response.json({ok:true}));
  await pending;
  assert.equal(sample.state.token,null);
  assert.equal(sample.controller.getSnapshot().phase,'anonymous');
});

test('断网退出也销毁本地会话，安全存储清理失败则阻止其他账号登录',async()=>{
  const sample=fixture();
  await sample.controller.restore();
  await sample.controller.authenticate('login','测试甲','PASSWORD_SENTINEL');
  sample.state.offline=true;
  await sample.controller.logout();
  assert.equal(sample.state.token,null);
  assert.equal(sample.controller.getSnapshot().phase,'anonymous');
  assert.match(sample.controller.getSnapshot().notice||'',/尚未确认/);
  sample.state.offline=false;
  await sample.controller.authenticate('login','测试甲','PASSWORD_SENTINEL');
  sample.state.clearFails=true;
  await sample.controller.logout();
  assert.equal(sample.controller.getSnapshot().phase,'locked');
  await sample.controller.authenticate('login','测试乙','PASSWORD_SENTINEL');
  assert.equal(sample.controller.getSnapshot().session,null);
  sample.state.clearFails=false;
  await sample.controller.restore();
  assert.equal(sample.controller.getSnapshot().phase,'anonymous');
});

test('旧账号的迟到进度不会覆盖退出后的新账号',async()=>{
  const progress=deferred<Response>();
  let calls=0;
  let username='测试甲';
  const sample=fixture((async(url)=>{
    if(String(url).endsWith('/login'))return Response.json({token:'NOT_A_REAL_TOKEN',username});
    if(String(url).endsWith('/state')){
      calls++;
      if(calls===2)return progress.promise;
      return Response.json({practice_progress:{completed:calls,total:35}});
    }
    return Response.json({});
  }) as typeof fetch);
  await sample.controller.restore();
  await sample.controller.authenticate('login','测试甲','PASSWORD_SENTINEL');
  const pending=sample.controller.refresh();
  await sample.controller.logout();
  username='测试乙';
  await sample.controller.authenticate('login','测试乙','PASSWORD_SENTINEL');
  progress.resolve(Response.json({practice_progress:{completed:34,total:35}}));
  await pending;
  assert.equal(sample.controller.getSnapshot().session?.username,'测试乙');
  assert.equal(sample.controller.getSnapshot().progress?.completed,3);
});

test('过期令牌清除，断网恢复不冒充登录成功且保留安全令牌供重试',async()=>{
  const expired=fixture();
  expired.state.token='NOT_A_REAL_TOKEN';
  expired.state.unauthorized=true;
  await expired.controller.restore();
  assert.equal(expired.controller.getSnapshot().phase,'anonymous');
  assert.equal(expired.state.token,null);
  const offline=fixture();
  offline.state.token='NOT_A_REAL_TOKEN';
  offline.state.offline=true;
  await offline.controller.restore();
  assert.equal(offline.controller.getSnapshot().phase,'locked');
  assert.equal(offline.controller.getSnapshot().session,null);
  assert.equal(offline.state.token,'NOT_A_REAL_TOKEN');
  offline.state.offline=false;
  await offline.controller.restore();
  assert.equal(offline.controller.getSnapshot().phase,'authenticated');
});

test('改密保留当前令牌；旧密码不正确但会话仍有效时不退出',async()=>{
  const sample=fixture();
  await sample.controller.restore();
  await sample.controller.authenticate('login','测试甲','PASSWORD_SENTINEL');
  const previous=sample.controller.getSnapshot().session;
  assert.equal(await sample.controller.changePassword('PASSWORD_SENTINEL','EXAMPLE_ONLY'),true);
  assert.equal(sample.controller.getSnapshot().session,previous);
  assert.equal(sample.state.token,'NOT_A_REAL_TOKEN');
  assert.match(sample.controller.getSnapshot().notice||'',/其他设备/);
  sample.state.wrongPassword=true;
  assert.equal(await sample.controller.changePassword('PASSWORD_SENTINEL','EXAMPLE_ONLY'),false);
  assert.equal(sample.controller.getSnapshot().phase,'authenticated');
  assert.equal(sample.controller.getSnapshot().session,previous);
  assert.match(sample.controller.getSnapshot().error||'',/当前密码/);
});

test('不能安全保存令牌时不进入已登录页面，服务端令牌会被撤销',async()=>{
  const sample=fixture();
  sample.state.writeFails=true;
  await sample.controller.restore();
  await sample.controller.authenticate('login','测试甲','PASSWORD_SENTINEL');
  assert.equal(sample.controller.getSnapshot().phase,'anonymous');
  assert.equal(sample.controller.getSnapshot().session,null);
  assert.equal(sample.state.token,null);
});

test('恢复验证暂时失败后退出，仍会撤销已读取的令牌并销毁本地会话',async()=>{
  let revoked=false;
  const sample=fixture((async(url,options)=>{
    if(String(url).endsWith('/me'))throw new Error('offline');
    if(String(url).endsWith('/logout')){
      revoked=(options?.headers as Record<string,string>).Authorization==='Bearer NOT_A_REAL_TOKEN';
    }
    return Response.json({ok:true});
  }) as typeof fetch);
  sample.state.token='NOT_A_REAL_TOKEN';
  await sample.controller.restore();
  assert.equal(sample.controller.getSnapshot().phase,'locked');
  await sample.controller.logout();
  assert.equal(revoked,true);
  assert.equal(sample.state.token,null);
  assert.equal(sample.controller.getSnapshot().phase,'anonymous');
});
