import {useEffect,useLayoutEffect,useMemo,useReducer,useRef,useState,useSyncExternalStore} from 'react';
import {ActivityIndicator,Alert,AppState,BackHandler,KeyboardAvoidingView,Linking,Platform,Pressable,RefreshControl,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {WebView} from 'react-native-webview';
import {allowedNavigation,boardHttpFailure,boardSource,logoutMessage,validateCredentials} from './src/account';
import type {SessionState} from './src/session';
import {controller,registerBoard} from './src/native-session';
import {androidDownload,checkAndroidRelease,releases,updateMessage} from './src/android-update';
import {boardApplicationName,boardReducer,boardToolbarMessage,initialBoardState} from './src/board-toolbar';
import type {BoardEvent} from './src/board-toolbar';
import {expo} from './app.json';

type Page='home'|'account'|'board';
const palette={ink:'#203831',green:'#195743',paper:'#f7f6ef',card:'#fffef8',line:'#d8dccc',muted:'#566962',danger:'#963e25'};

function Action({title,onPress,secondary=false,disabled=false,testID}:{title:string;onPress:()=>void;secondary?:boolean;disabled?:boolean;testID?:string}){
  return <Pressable accessibilityRole="button" accessibilityLabel={title} testID={testID} disabled={disabled} onPress={onPress}
    style={({pressed})=>[styles.action,secondary&&styles.secondary,(disabled||pressed)&&styles.dim]}>
    <Text style={[styles.actionText,secondary&&styles.secondaryText]}>{title}</Text>
  </Pressable>;
}

function openRelease(url:string){
  void Linking.openURL(url).catch(()=>Alert.alert('无法打开浏览器','请在浏览器中打开 go.huashan.app/android 下载最新版。'));
}

function useAndroidUpdate(){
  const [checking,setChecking]=useState(false);
  async function check(){
    if(checking||Platform.OS!=='android')return;
    setChecking(true);
    try{
      const release=await checkAndroidRelease(expo.android.versionCode);
      if(release.available){
        Alert.alert(`发现新版本 ${release.version}`,`当前版本 ${expo.android.version}。下载后打开 APK，选择「更新」即可保留原应用和数据。`,[
          {text:'稍后',style:'cancel'},{text:'下载更新',onPress:()=>openRelease(androidDownload)}
        ]);
      }else{
        Alert.alert('已是最新版本',`一手一懂 ${expo.android.version}。棋盘内容会在重新进入时更新。`);
      }
    }catch{
      Alert.alert('暂时无法检查更新','请检查网络后重试，或到 GitHub 查看最新版本。',[
        {text:'取消',style:'cancel'},{text:'查看发布页',onPress:()=>openRelease(releases)}
      ]);
    }finally{setChecking(false);}
  }
  return {checking,check};
}

function UpdateOption(){
  const {checking,check}=useAndroidUpdate();
  return <Pressable testID="check-update" accessibilityRole="button" accessibilityLabel="检查更新" disabled={checking}
    onPress={()=>void check()} style={({pressed})=>[styles.updateOption,pressed&&styles.dim]}>
    <Text style={styles.headerLink}>{checking?'正在检查…':'检查更新'}</Text>
    <Text style={styles.footnote}>当前版本 {expo.android.version}　›</Text>
  </Pressable>;
}

function Brand(){
  return <View style={styles.brand}><View style={styles.blackStone}/><View style={styles.whiteStone}/><Text style={styles.brandTitle}>一手一懂</Text></View>;
}

function Message({text,good=false}:{text:string|null;good?:boolean}){
  return text?<Text accessibilityRole="alert" style={[styles.message,good&&styles.good]}>{text}</Text>:null;
}

function Login({state}:{state:SessionState}){
  const [mode,setMode]=useState<'login'|'register'>('login');
  const [username,setUsername]=useState('');
  const [password,setPassword]=useState('');
  const [confirmation,setConfirmation]=useState('');
  const [error,setError]=useState<string|null>(null);
  async function submit(){
    const invalid=validateCredentials(username,password);
    if(invalid){setError(invalid);return;}
    if(mode==='register'&&password!==confirmation){setError('两次输入的密码不一致。');return;}
    setError(null);
    const pending=controller.authenticate(mode,username,password);
    setPassword('');
    setConfirmation('');
    await pending;
  }
  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS==='ios'?'padding':'height'}>
    <ScrollView contentContainerStyle={styles.center} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.form}>
        <Brand/>
        <Text style={styles.kicker}>从下一手，慢慢学会围棋</Text>
        <Text style={styles.heading}>{mode==='login'?'欢迎回来':'创建你的围棋账号'}</Text>
        <Text style={styles.body}>学习进度跟随这个账号，在网站与 App 接着练。</Text>
        <View style={styles.switcher}>
          {(['login','register'] as const).map(item=><Pressable key={item} accessibilityRole="tab" accessibilityState={{selected:mode===item}} disabled={state.busy}
            onPress={()=>{setMode(item);setError(null);setPassword('');setConfirmation('');}}
            style={[styles.tab,mode===item&&styles.selectedTab]}>
            <Text style={[styles.tabText,mode===item&&styles.selectedTabText]}>{item==='login'?'登录':'注册'}</Text>
          </Pressable>)}
        </View>
        <Text style={styles.label}>账号名</Text>
        <TextInput testID="username" accessibilityLabel="账号名" value={username} onChangeText={setUsername}
          editable={!state.busy} autoCapitalize="none" autoCorrect={false} autoComplete="username"
          textContentType="username" maxLength={48} returnKeyType="next" style={styles.input}
          placeholder="2–24 位汉字、英数字、_ 或 -" placeholderTextColor={palette.muted}/>
        <Text style={styles.label}>密码</Text>
        <TextInput testID="password" accessibilityLabel="密码" value={password} onChangeText={setPassword} editable={!state.busy}
          secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={256}
          autoComplete={({login:'current-password',register:'new-password'} as const)[mode]}
          textContentType={mode==='register'?'newPassword':'password'}
          returnKeyType={mode==='register'?'next':'go'} onSubmitEditing={()=>{if(mode==='login')void submit();}}
          style={styles.input} placeholder="10–128 个字符" placeholderTextColor={palette.muted}/>
        {mode==='register'&&<>
          <Text style={styles.label}>再次输入密码</Text>
          <TextInput accessibilityLabel="确认密码" value={confirmation} onChangeText={setConfirmation} editable={!state.busy}
            secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={256} autoComplete="new-password"
            textContentType="newPassword" style={styles.input} returnKeyType="go" onSubmitEditing={()=>void submit()}/>
        </>}
        <Message text={error||state.error}/>
        <Message text={state.notice} good/>
        <Action title={state.busy?'正在连接…':mode==='login'?'登录并继续':'注册并开始学习'} disabled={state.busy} onPress={()=>void submit()} testID="authenticate"/>
        <Text style={styles.footnote}>账号仅用于一手一懂。密码不会保存在 App 中。</Text>
        {Platform.OS==='android'&&<UpdateOption/>}
      </View>
    </ScrollView>
  </KeyboardAvoidingView>;
}

function Account({state}:{state:SessionState}){
  const [password,setPassword]=useState('');
  const [next,setNext]=useState('');
  const [confirmation,setConfirmation]=useState('');
  const [error,setError]=useState<string|null>(null);
  async function change(){
    if(next!==confirmation){setError('两次输入的新密码不一致。');return;}
    setError(null);
    const pending=controller.changePassword(password,next);
    setPassword('');setNext('');setConfirmation('');
    await pending;
  }
  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS==='ios'?'padding':'height'}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Text style={styles.kicker}>账号中心</Text>
      <Text style={styles.heading}>{state.session?.username}</Text>
      <Text style={styles.body}>学习记录归属于当前账号，退出后会清除本机登录状态。</Text>
      {Platform.OS==='android'&&<UpdateOption/>}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>修改密码</Text>
        <Text style={styles.body}>修改成功后本机继续登录，其他设备需要重新登录。</Text>
        <Text style={styles.label}>当前密码</Text>
        <TextInput accessibilityLabel="当前密码" value={password} onChangeText={setPassword} secureTextEntry maxLength={256}
          editable={!state.busy} autoComplete="current-password" textContentType="password" style={styles.input}/>
        <Text style={styles.label}>新密码</Text>
        <TextInput accessibilityLabel="新密码" value={next} onChangeText={setNext} secureTextEntry maxLength={256}
          editable={!state.busy} autoComplete="new-password" textContentType="newPassword" style={styles.input} placeholder="10–128 个字符"/>
        <Text style={styles.label}>确认新密码</Text>
        <TextInput accessibilityLabel="确认新密码" value={confirmation} onChangeText={setConfirmation} secureTextEntry maxLength={256}
          editable={!state.busy} autoComplete="new-password" textContentType="newPassword" style={styles.input}/>
        <Message text={error||state.error}/>
        <Message text={state.notice} good/>
        <Action title={state.busy?'正在修改…':'更新密码'} disabled={state.busy} onPress={()=>void change()}/>
      </View>
      <Action title="退出账号" secondary onPress={()=>void controller.logout()} testID="logout"/>
      {Platform.OS==='ios'&&<Text style={styles.footnote}>一手一懂 · {expo.version}（{expo.ios.buildNumber}）</Text>}
    </ScrollView>
  </KeyboardAvoidingView>;
}

function Header({page,onHome,onAccount}:{page:Page;onHome:()=>void;onAccount:()=>void}){
  return <View style={styles.header}>
    {page==='home'?<Brand/>:<Pressable accessibilityRole="button" onPress={onHome} style={styles.headerButton}><Text style={styles.headerLink}>‹ 学习首页</Text></Pressable>}
    {page!=='account'&&<Pressable accessibilityRole="button" accessibilityLabel="账号中心" onPress={onAccount} style={styles.headerButton}><Text style={styles.headerLink}>账号</Text></Pressable>}
  </View>;
}

function Board({token,onHome,onAccount}:{token:string;onHome:()=>void;onAccount:()=>void}){
  const {checking,check}=useAndroidUpdate();
  const [{loading,failed,toolbarReady,attempt},dispatch]=useReducer(boardReducer,initialBoardState);
  const source=useMemo(()=>boardSource(token),[token]);
  const webview=useRef<WebView<object>>(null);
  const activeAttempt=useRef<number|null>(null);
  function update(type:Exclude<BoardEvent['type'],'retry'>){dispatch({type,attempt});}
  useLayoutEffect(()=>{
    activeAttempt.current=attempt;
    const detach=registerBoard();
    const instance=webview.current;
    return ()=>{activeAttempt.current=null;instance?.stopLoading();detach();};
  },[attempt]);
  return <View style={styles.fill}>
    {!toolbarReady&&<Header page="board" onHome={onHome} onAccount={onAccount}/>}
    <View style={styles.fill}>
      <WebView<object> key={attempt} ref={webview} source={source} style={styles.fill}
        applicationNameForUserAgent={boardApplicationName(Platform.OS,expo.android.version)}
        incognito sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} cacheEnabled={false}
        originWhitelist={['*']} onShouldStartLoadWithRequest={allowedNavigation}
        javaScriptCanOpenWindowsAutomatically={false} setSupportMultipleWindows onOpenWindow={()=>{}}
        allowsInlineMediaPlayback allowsFullscreenVideo
        allowFileAccess={false} allowingReadAccessToURL={undefined} mixedContentMode="never"
        allowsBackForwardNavigationGestures={false} allowsLinkPreview={false}
        geolocationEnabled={false} mediaPlaybackRequiresUserAction
        onMessage={({nativeEvent:{data,url}})=>{
          if(activeAttempt.current!==attempt)return;
          if(logoutMessage(data,url))void controller.logout();
          else if(updateMessage(data,url))void check();
          else{
            const message=boardToolbarMessage(data,url);
            if(message==='board-home')onHome();
            else if(message==='board-account')onAccount();
            else if(message)update(message);
          }
        }}
        onLoadStart={()=>update('load-start')}
        onLoadEnd={()=>update('load-end')}
        onError={()=>update('failed')}
        onHttpError={event=>{
          if(activeAttempt.current!==attempt)return;
          const failure=boardHttpFailure(event.nativeEvent.url,event.nativeEvent.statusCode);
          if(failure){
            update('failed');
            if(failure==='session')void controller.logout(false,'登录已过期，请重新登录。');
          }
        }}
        onContentProcessDidTerminate={()=>update('failed')}
        onRenderProcessGone={()=>update('failed')}
      />
      {loading&&!failed&&<View pointerEvents="none" style={styles.loading}><ActivityIndicator color={palette.green}/><Text style={styles.body}>正在打开棋盘…</Text></View>}
      {failed&&<View style={styles.loading}>
        <Text style={styles.cardTitle}>棋盘连接未成功</Text>
        <Text style={styles.body}>请检查网络后重试，学习记录仍以账号中的进度为准。</Text>
        <Action title="重新连接" onPress={()=>dispatch({type:'retry'})}/>
      </View>}
    </View>
    {checking&&!failed&&<View accessibilityRole="alert" style={styles.updateStatus}><ActivityIndicator color={palette.green}/><Text style={styles.footnote}>正在检查更新…</Text></View>}
  </View>;
}

function SignedIn({state}:{state:SessionState}){
  const [page,setPage]=useState<Page>('home');
  useEffect(()=>{
    const subscription=AppState.addEventListener('change',status=>{if(status==='active')void controller.refresh();});
    return ()=>subscription.remove();
  },[]);
  useEffect(()=>{
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(page==='home')return false;
      setPage('home');void controller.refresh();return true;
    });
    return ()=>subscription.remove();
  },[page]);
  function goHome(){setPage('home');void controller.refresh();}
  function goAccount(){setPage('account');}
  const progress=state.progress;
  return <View style={styles.fill}>
    {page!=='board'&&<Header page={page} onHome={goHome} onAccount={goAccount}/>}
    {page==='board'?<Board token={state.session!.token} onHome={goHome} onAccount={goAccount}/>:page==='account'?<Account state={state}/>:<ScrollView contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={()=>void controller.refresh()} tintColor={palette.green}/>}>
      <Text style={styles.kicker}>你好，{state.session?.username}</Text>
      <Text style={styles.heading}>下一手，也能学懂。</Text>
      <Text style={styles.body}>先观察，再落子。每一小步，都会成为你的进步。</Text>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>我的学习进度</Text>
        {progress?<>
          <View style={styles.stats}><Text style={styles.bigNumber}>{progress.completed}</Text><Text style={styles.body}>{progress.total===null?'题已完成':`/ ${progress.total} 题已完成`}</Text></View>
          {progress.total!==null&&progress.total>0&&<View accessibilityRole="progressbar" accessibilityValue={{min:0,max:progress.total,now:progress.completed}} style={styles.progressTrack}><View style={[styles.progressFill,{width:`${Math.min(100,progress.completed/progress.total*100)}%`}]}/></View>}
          <Text style={styles.label}>{progress.chapter||'当前练习'}</Text>
          <Text style={styles.body}>{progress.currentTitle||'从棋盘上的第一道题开始。'}</Text>
          {progress.attempts!==null&&<Text style={styles.footnote}>累计作答 {progress.attempts} 次{progress.independent!==null?` · 首次独立做对 ${progress.independent} 题`:''}</Text>}
        </>:<Text style={styles.body}>{state.refreshing?'正在读取账号进度…':'联网后可读取你的学习进度。'}</Text>}
        <Message text={state.error}/>
        {!state.refreshing&&<Pressable accessibilityRole="button" onPress={()=>void controller.refresh()} style={styles.headerButton}><Text style={styles.headerLink}>刷新进度</Text></Pressable>}
      </View>
      <Action title={progress?.currentTitle?'接着学习':'开始学习'} onPress={()=>setPage('board')} testID="start-learning"/>
      <Text style={styles.footnote}>网站和 App 共用同一账号、题目与棋盘。返回这里会刷新进度。</Text>
    </ScrollView>}
  </View>;
}

export default function App(){
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot);
  useEffect(()=>{void controller.restore();},[]);
  return <SafeAreaProvider><StatusBar style="dark"/><SafeAreaView style={styles.safe}>
    {state.phase==='authenticated'&&state.session?<SignedIn key={state.session.generation} state={state}/>:
      state.phase==='anonymous'?<Login state={state}/>:
      <View style={styles.center}><View style={styles.form}><Brand/>
        {state.phase==='locked'?<>
          <Message text={state.error}/>
          <Action title="重试" onPress={()=>void controller.restore()}/>
          <Action title="退出本机账号" secondary onPress={()=>void controller.logout()}/>
        </>:<><ActivityIndicator color={palette.green}/><Text style={styles.body}>{state.phase==='clearing'?'正在清除本机会话…':'正在确认登录状态…'}</Text></>}
      </View></View>}
  </SafeAreaView></SafeAreaProvider>;
}

const styles=StyleSheet.create({
  fill:{flex:1},
  safe:{flex:1,backgroundColor:palette.paper},
  center:{flexGrow:1,justifyContent:'center',alignItems:'center',padding:24},
  content:{flexGrow:1,width:'100%',maxWidth:720,alignSelf:'center',padding:24,gap:16,paddingBottom:40},
  form:{width:'100%',maxWidth:460,gap:14},
  brand:{flexDirection:'row',alignItems:'center',gap:5,minHeight:44},
  blackStone:{width:23,height:23,borderRadius:12,backgroundColor:palette.ink,zIndex:1},
  whiteStone:{width:23,height:23,borderRadius:12,backgroundColor:'white',borderWidth:1,borderColor:palette.line,marginLeft:-13,marginTop:7,marginRight:8},
  brandTitle:{fontSize:25,fontWeight:'700',color:palette.ink,letterSpacing:2},
  kicker:{fontSize:14,fontWeight:'600',color:palette.muted,lineHeight:23},
  heading:{fontSize:30,fontWeight:'700',color:palette.ink,lineHeight:40},
  body:{fontSize:16,lineHeight:26,color:palette.muted},
  label:{fontSize:15,fontWeight:'600',color:palette.ink,lineHeight:24},
  input:{minHeight:50,borderWidth:1,borderColor:palette.line,borderRadius:12,paddingHorizontal:14,paddingVertical:12,color:palette.ink,backgroundColor:palette.card,fontSize:16},
  switcher:{flexDirection:'row',backgroundColor:'#eceee2',padding:4,borderRadius:14},
  tab:{flex:1,minHeight:44,justifyContent:'center',alignItems:'center',borderRadius:10},
  selectedTab:{backgroundColor:palette.green},
  tabText:{fontSize:16,fontWeight:'600',color:palette.green},
  selectedTabText:{color:'white'},
  action:{minHeight:50,backgroundColor:palette.green,borderRadius:13,paddingHorizontal:20,paddingVertical:13,justifyContent:'center',alignItems:'center'},
  secondary:{backgroundColor:palette.card,borderColor:palette.line,borderWidth:1},
  actionText:{fontSize:17,fontWeight:'600',color:'white'},
  secondaryText:{color:palette.ink},
  dim:{opacity:0.55},
  message:{fontSize:15,lineHeight:24,color:palette.danger,backgroundColor:'#f8eee5',padding:12,borderRadius:10},
  good:{color:palette.green,backgroundColor:'#eaf0e5'},
  footnote:{fontSize:13,lineHeight:22,color:palette.muted,textAlign:'center'},
  header:{minHeight:62,flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:20,borderBottomWidth:1,borderBottomColor:palette.line},
  headerButton:{minHeight:44,justifyContent:'center',paddingHorizontal:4},
  headerLink:{fontSize:16,color:palette.green,fontWeight:'600'},
  updateOption:{minHeight:54,flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:8,paddingHorizontal:16,paddingVertical:10,backgroundColor:palette.card,borderColor:palette.line,borderWidth:1,borderRadius:14},
  updateStatus:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,padding:8,backgroundColor:palette.paper},
  card:{borderRadius:18,borderWidth:1,borderColor:palette.line,backgroundColor:palette.card,padding:20,gap:14},
  cardTitle:{fontSize:20,fontWeight:'600',color:palette.ink},
  stats:{flexDirection:'row',alignItems:'baseline',gap:10},
  bigNumber:{fontSize:48,color:palette.green,fontWeight:'700'},
  progressTrack:{height:7,borderRadius:4,backgroundColor:'#e4e9df',overflow:'hidden'},
  progressFill:{height:7,backgroundColor:palette.green},
  loading:{position:'absolute',inset:0,backgroundColor:palette.paper,justifyContent:'center',alignItems:'center',padding:30,gap:16},
});
