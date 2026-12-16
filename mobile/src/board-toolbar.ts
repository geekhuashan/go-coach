import {allowedBoardUrl} from './account.ts';

export type BoardToolbarMessage='board-toolbar-ready'|'board-toolbar-reset'|'board-home'|'board-account';

export function boardApplicationName(platform:string,androidVersion:string):string{
  return platform==='android'?`GoCoachAndroid/${androidVersion} GoCoachToolbar/1`:'GoCoachToolbar/1';
}

export function boardToolbarMessage(data:string,url:string):BoardToolbarMessage|null{
  if(!allowedBoardUrl(url)||url==='about:blank'||new URL(url).pathname!=='/')return null;
  if(data==='board-toolbar-ready'||data==='board-toolbar-reset'||data==='board-home'||data==='board-account')return data;
  return null;
}

export type BoardState={loading:boolean;failed:boolean;toolbarReady:boolean;attempt:number};
export type BoardEvent=
  | {type:'load-start'|'load-end'|'failed'|'board-toolbar-ready'|'board-toolbar-reset';attempt:number}
  | {type:'retry'};

export const initialBoardState:BoardState={loading:true,failed:false,toolbarReady:false,attempt:0};

export function boardReducer(state:BoardState,event:BoardEvent):BoardState{
  if(event.type==='retry')return {...initialBoardState,attempt:state.attempt+1};
  if(event.attempt!==state.attempt)return state;
  switch(event.type){
    case 'load-start':
      return {...state,loading:true,toolbarReady:false};
    case 'load-end':
      return {...state,loading:false};
    case 'failed':
      return {...state,loading:false,failed:true,toolbarReady:false};
    case 'board-toolbar-ready':
      if(state.failed||state.toolbarReady)return state;
      return {...state,loading:false,toolbarReady:true};
    case 'board-toolbar-reset':
      return {...state,loading:false,toolbarReady:false};
  }
}
