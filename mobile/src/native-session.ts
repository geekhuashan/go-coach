import * as SecureStore from 'expo-secure-store';
import {requireNativeModule} from 'expo-modules-core';
import {AccountApi} from './account';
import {SessionController} from './session';

const tokenKey='gocoach.account.token.v1';
const options={keychainService:'app.huashan.gocoach.session',keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
const browser=requireNativeModule<{clearSession:()=>Promise<void>}>('GoCoachBrowser');
let boards=0;
const waiting=new Set<()=>void>();

export function registerBoard(){
  boards++;
  return ()=>{
    boards--;
    if(boards===0){waiting.forEach(resolve=>resolve());waiting.clear();}
  };
}

async function clearBrowser(){
  if(boards>0)await new Promise<void>(resolve=>waiting.add(resolve));
  await browser.clearSession();
}

export const controller=new SessionController(new AccountApi(),{
  read:()=>SecureStore.getItemAsync(tokenKey,options),
  write:token=>SecureStore.setItemAsync(tokenKey,token,options),
  clear:()=>SecureStore.deleteItemAsync(tokenKey,options),
},{clear:clearBrowser});
