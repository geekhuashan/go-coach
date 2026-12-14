import {SERVICE_ORIGIN,allowedBoardUrl} from './account.ts';

export const releases='https://github.com/geekhuashan/go-coach/releases/latest';
export const androidDownload=`${releases}/download/go-coach-arm64.apk`;

export function updateMessage(data:string,url:string){
  return data==='check-android-update'&&allowedBoardUrl(url)&&url!=='about:blank'&&new URL(url).pathname==='/';
}

export async function checkAndroidRelease(installedCode:number,request=fetch){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),10000);
  try{
    const response=await request(`${SERVICE_ORIGIN}/api/android-release`,{credentials:'omit',signal:controller.signal});
    if(!response.ok)throw new Error('版本服务暂不可用');
    const {version,versionCode}=await response.json();
    if(typeof version!=='string'||!/^\d+\.\d+\.\d+$/.test(version)||!Number.isSafeInteger(versionCode)||versionCode<1){
      throw new Error('版本信息无效');
    }
    return {version,available:versionCode>installedCode};
  }finally{
    clearTimeout(timeout);
  }
}
