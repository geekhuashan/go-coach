import test from 'node:test';
import assert from 'node:assert/strict';
import {checkAndroidRelease,updateMessage} from '../src/android-update.ts';

test('Android 检查更新按安装版本号判断，不携带登录信息或采用远端下载地址',async()=>{
  const request:typeof fetch=async(url,options)=>{
    assert.equal(url,'https://go.huashan.app/api/android-release');
    assert.equal(options?.credentials,'omit');
    assert.equal(options?.headers,undefined);
    return Response.json({version:'1.0.1',versionCode:2,url:'https://invalid.example'});
  };
  assert.deepEqual(await checkAndroidRelease(1,request),{version:'1.0.1',available:true});
  assert.equal((await checkAndroidRelease(2,request)).available,false);
  assert.equal((await checkAndroidRelease(3,request)).available,false);
});

test('网络错误、无效版本不显示已是最新',async()=>{
  await assert.rejects(checkAndroidRelease(1,async()=>new Response(null,{status:503})));
  await assert.rejects(checkAndroidRelease(1,async()=>Response.json({version:'1.0.1',versionCode:'2'})));
  await assert.rejects(checkAndroidRelease(1,async()=>Response.json({version:'invalid',versionCode:2})));
  await assert.rejects(checkAndroidRelease(1,async()=>{throw new Error('offline');}));
});

test('仅允许棋盘主页发出固定的检查更新消息',()=>{
  const message='check-android-update';
  assert.equal(updateMessage(message,'https://go.huashan.app/?native=1'),true);
  for(const url of ['about:blank','https://go.huashan.app.example/','https://go.huashan.app/app','invalid']){
    assert.equal(updateMessage(message,url),false);
  }
  assert.equal(updateMessage('https://example.com','https://go.huashan.app/'),false);
});
