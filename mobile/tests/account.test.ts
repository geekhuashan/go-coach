import test from 'node:test';
import assert from 'node:assert/strict';
import {AccountApi,AccountError,SERVICE_ORIGIN,allowedBoardUrl,allowedNavigation,boardHttpFailure,boardSource,learningProgress,logoutMessage,validateCredentials} from '../src/account.ts';

test('official video player is confined to an embedded frame',()=>{
  const url='https://player.bilibili.com/player.html?bvid=BV1AJ4m1V7gL&p=2&autoplay=0&danmaku=0';
  const frame={url,isTopFrame:false,hasTargetFrame:true};
  assert.equal(allowedNavigation(frame),true);
  const mobileUrl=url.replace('player.bilibili.com/player','www.bilibili.com/blackboard/webplayer/mbplayer');
  assert.equal(allowedNavigation({...frame,url:mobileUrl}),true);
  assert.equal(allowedNavigation({...frame,url:mobileUrl,isTopFrame:true}),false);
  assert.equal(allowedNavigation({...frame,isTopFrame:true}),false);
  assert.equal(allowedNavigation({...frame,hasTargetFrame:false}),false);
  assert.equal(allowedNavigation({...frame,url:url.replace('.com/','.com.example/')}),false);
  assert.equal(allowedNavigation({url}),false);
  assert.equal(logoutMessage('logout',url),false);
});

test('账号与密码边界遵循独立站契约',()=>{
  for(const username of ['棋手','go_1','go-coach','Ab']){
    assert.equal(validateCredentials(username,'PASSWORD_SENTINEL'),null);
  }
  for(const username of ['a','a b','a@b','😄😄','x'.repeat(25)]){
    assert.match(validateCredentials(username,'PASSWORD_SENTINEL')||'',/账号名/);
  }
  assert.match(validateCredentials('测试','x'.repeat(9))||'',/密码/);
  assert.equal(validateCredentials('测试','x'.repeat(10)),null);
  assert.equal(validateCredentials('测试','x'.repeat(128)),null);
  assert.match(validateCredentials('测试','x'.repeat(129))||'',/密码/);
});

test('登录注册客户端头与 Bearer、改密、退出精确匹配接口，不依赖环境 cookie',async()=>{
  const requests:{url:string;options:RequestInit}[]=[];
  const api=new AccountApi((async(url,options)=>{
    requests.push({url:String(url),options:options||{}});
    if(String(url).endsWith('/login')||String(url).endsWith('/register')){
      return Response.json({token:'NOT_A_REAL_TOKEN',username:'测试账号'});
    }
    if(String(url).endsWith('/me'))return Response.json({username:'测试账号'});
    if(String(url).endsWith('/state'))return Response.json({practice_progress:{total:35,completed:7}});
    return Response.json({ok:true});
  }) as typeof fetch);
  await api.authenticate('register','测试账号','PASSWORD_SENTINEL');
  await api.authenticate('login','测试账号','PASSWORD_SENTINEL');
  assert.equal(await api.me('NOT_A_REAL_TOKEN'),'测试账号');
  assert.equal((await api.progress('NOT_A_REAL_TOKEN')).completed,7);
  await api.password('NOT_A_REAL_TOKEN','PASSWORD_SENTINEL','EXAMPLE_ONLY');
  await api.logout('NOT_A_REAL_TOKEN');
  assert.deepEqual(requests.map(request=>request.url),[
    '/api/account/register','/api/account/login','/api/account/me','/api/state','/api/account/password','/api/account/logout'
  ].map(path=>SERVICE_ORIGIN+path));
  for(const request of requests){
    assert.equal(request.options.credentials,'omit');
    assert.equal(request.options.redirect,'error');
    assert.equal((request.options.headers as Record<string,string>)['X-Go-Client'],'mobile');
  }
  for(const request of requests.slice(2)){
    assert.equal((request.options.headers as Record<string,string>).Authorization,'Bearer NOT_A_REAL_TOKEN');
  }
  assert.deepEqual(JSON.parse(String(requests[0].options.body)),{username:'测试账号',password:'PASSWORD_SENTINEL'});
  assert.deepEqual(JSON.parse(String(requests[4].options.body)),{password:'PASSWORD_SENTINEL',newPassword:'EXAMPLE_ONLY'});
});

test('无效格式、服务错误和断网不会泄露服务器原文或错误会话',async()=>{
  const invalid=new AccountApi((async()=>Response.json({username:'测试账号'})) as typeof fetch);
  await assert.rejects(()=>invalid.authenticate('login','测试账号','PASSWORD_SENTINEL'),/缺少会话/);
  const denied=new AccountApi((async()=>Response.json({error:'PRIVATE_RESPONSE_SENTINEL'},{status:401})) as typeof fetch);
  await assert.rejects(()=>denied.me('NOT_A_REAL_TOKEN'),(error:unknown)=>error instanceof AccountError&&error.status===401&&!error.message.includes('PRIVATE_RESPONSE_SENTINEL'));
  await denied.logout('NOT_A_REAL_TOKEN');
  const offline=new AccountApi((async()=>{throw new Error('PRIVATE_RESPONSE_SENTINEL');}) as typeof fetch);
  await assert.rejects(()=>offline.me('NOT_A_REAL_TOKEN'),/连接未成功/);
});

test('初次 /app 认证后只允许同源跳转，包括 303 的目标，消息必须来自同源页面',()=>{
  const source=boardSource('NOT_A_REAL_TOKEN');
  assert.equal(source.uri,`${SERVICE_ORIGIN}/app`);
  assert.equal(source.headers.Authorization,'Bearer NOT_A_REAL_TOKEN');
  assert.ok(!source.uri.includes('NOT_A_REAL_TOKEN'));
  assert.equal(allowedBoardUrl(`${SERVICE_ORIGIN}/?native=1`),true);
  for(const url of ['http://go.huashan.app/','https://go.huashan.app.evil.invalid/','javascript:alert(1)','file:///tmp/page.html','https://example.invalid/']){
    assert.equal(allowedBoardUrl(url),false);
    assert.equal(logoutMessage('logout',url),false);
  }
  assert.equal(logoutMessage('logout',`${SERVICE_ORIGIN}/?native=1`),true);
  assert.equal(logoutMessage('{"type":"logout"}',SERVICE_ORIGIN),true);
  assert.equal(logoutMessage('logout','about:blank'),false);
  assert.equal(logoutMessage('{"type":"progress"}',SERVICE_ORIGIN),false);
  assert.equal(logoutMessage('{',SERVICE_ORIGIN),false);
});

test('进度直接读取当前账号权威状态，缺字段不虚构总题数',()=>{
  assert.deepEqual(learningProgress({
    lesson:{title:'一手提一串'},practice_progress:{completed:5,total:35,chapter:'数气与提子'},
    learning:{attempts_count:9,independent_correct:4}
  }),{completed:5,total:35,currentTitle:'一手提一串',chapter:'数气与提子',attempts:9,independent:4});
  assert.equal(learningProgress({completed_lesson_ids:['a','a','b']}).completed,2);
  assert.equal(learningProgress({}).total,null);
  assert.equal(learningProgress({practice_progress:{total:-1}}).total,null);
});

test('主文档鉴权失败才退出；视频、题库及子资源出错不会误退出',()=>{
  assert.equal(boardHttpFailure(`${SERVICE_ORIGIN}/app`,401),'session');
  assert.equal(boardHttpFailure(`${SERVICE_ORIGIN}/?native=1`,403),'session');
  assert.equal(boardHttpFailure(`${SERVICE_ORIGIN}/?native=1`,503),'document');
  for(const path of ['/api/state','/api/lessons','/api/video/one','/video/test.mp4','/app.js','/style.css']){
    assert.equal(allowedBoardUrl(SERVICE_ORIGIN+path),true);
    for(const status of [401,403,404,503])assert.equal(boardHttpFailure(SERVICE_ORIGIN+path,status),null);
  }
});
