import test from 'node:test';
import assert from 'node:assert/strict';
import {SERVICE_ORIGIN} from '../src/account.ts';
import {boardApplicationName,boardReducer,boardToolbarMessage,initialBoardState} from '../src/board-toolbar.ts';

test('iOS 和 Android 都追加顶栏协议 UA，Android 保留应用版本标记',()=>{
  assert.equal(boardApplicationName('ios','1.2.3'),'GoCoachToolbar/1');
  assert.equal(boardApplicationName('android','1.2.3'),'GoCoachAndroid/1.2.3 GoCoachToolbar/1');
});

test('顶栏与导航只接受可信根棋盘的固定字符串消息',()=>{
  const messages=['board-toolbar-ready','board-toolbar-reset','board-home','board-account'];
  for(const message of messages){
    for(const url of [SERVICE_ORIGIN,`${SERVICE_ORIGIN}/`,`${SERVICE_ORIGIN}/?native=1#practice`]){
      assert.equal(boardToolbarMessage(message,url),message);
    }
    for(const url of [
      'about:blank','invalid','javascript:alert(1)','file:///app.html',
      'http://go.huashan.app/','https://go.huashan.app.example/',
      'https://example.invalid/','https://go.huashan.app:8443/',
      `${SERVICE_ORIGIN}/app`,`${SERVICE_ORIGIN}/api/state`,`${SERVICE_ORIGIN}/account`,
      `${SERVICE_ORIGIN}/app.js`,`${SERVICE_ORIGIN}/%2f`,
      'https://player.bilibili.com/player.html?bvid=BV1AJ4m1V7gL&p=2&autoplay=0&danmaku=0'
    ]){
      assert.equal(boardToolbarMessage(message,url),null,`${message} from ${url}`);
    }
    assert.equal(boardToolbarMessage(JSON.stringify({type:message}),SERVICE_ORIGIN),null);
    assert.equal(boardToolbarMessage(`${message} `,SERVICE_ORIGIN),null);
  }
  for(const message of ['logout','check-android-update','board-toolbar-ready-v2','', '{}']){
    assert.equal(boardToolbarMessage(message,SERVICE_ORIGIN),null);
  }
});

test('旧网页加载完成继续显示原生头，可信就绪才同时收起原生头和加载遮罩',()=>{
  const loaded=boardReducer(initialBoardState,{type:'load-end',attempt:0});
  assert.equal(loaded.toolbarReady,false);
  assert.equal(loaded.loading,false);
  const ready=boardReducer(initialBoardState,{type:'board-toolbar-ready',attempt:0});
  assert.equal(ready.toolbarReady,true);
  assert.equal(ready.loading,false);
  assert.equal(ready.failed,false);
  assert.equal(boardReducer(ready,{type:'board-toolbar-ready',attempt:0}),ready);
  assert.equal(boardReducer(ready,{type:'load-end',attempt:0}).toolbarReady,true);
});

test('网页重置和新文档加载恢复原生头，每次加载都重新等待棋盘就绪',()=>{
  const ready=boardReducer(initialBoardState,{type:'board-toolbar-ready',attempt:0});
  const reset=boardReducer(ready,{type:'board-toolbar-reset',attempt:0});
  assert.equal(reset.toolbarReady,false);
  assert.equal(reset.loading,false);
  const loading=boardReducer(ready,{type:'load-start',attempt:0});
  assert.equal(loading.toolbarReady,false);
  assert.equal(loading.loading,true);
  assert.equal(boardReducer(loading,{type:'load-end',attempt:0}).toolbarReady,false);
  assert.equal(boardReducer(loading,{type:'board-toolbar-ready',attempt:0}).toolbarReady,true);
});

test('加载失败或进程终止后保留原生后备和重试，迟到的就绪消息不能隐藏它们',()=>{
  const ready=boardReducer(initialBoardState,{type:'board-toolbar-ready',attempt:0});
  const failed=boardReducer(ready,{type:'failed',attempt:0});
  assert.equal(failed.toolbarReady,false);
  assert.equal(failed.loading,false);
  assert.equal(failed.failed,true);
  assert.equal(boardReducer(failed,{type:'board-toolbar-ready',attempt:0}),failed);
  const loaded=boardReducer(failed,{type:'load-end',attempt:0});
  assert.equal(loaded.failed,true);
  assert.equal(loaded.toolbarReady,false);
});

test('重连重新握手，上一 WebView 的迟到加载、错误和顶栏事件不影响新实例',()=>{
  const failed=boardReducer(initialBoardState,{type:'failed',attempt:0});
  const retry=boardReducer(failed,{type:'retry'});
  assert.deepEqual(retry,{loading:true,failed:false,toolbarReady:false,attempt:1});
  for(const type of ['load-start','load-end','failed','board-toolbar-ready','board-toolbar-reset'] as const){
    assert.equal(boardReducer(retry,{type,attempt:0}),retry);
  }
  const ready=boardReducer(retry,{type:'board-toolbar-ready',attempt:1});
  assert.equal(ready.toolbarReady,true);
  assert.equal(ready.loading,false);
  assert.equal(boardReducer(ready,{type:'board-toolbar-reset',attempt:0}),ready);
  assert.deepEqual(initialBoardState,{loading:true,failed:false,toolbarReady:false,attempt:0});
});
