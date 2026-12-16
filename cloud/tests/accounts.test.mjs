import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import accounts, {passwordHash} from '../accounts.mjs';
import {lessonState} from '../game.mjs';
import {foundationLessons} from '../foundation.mjs';
import {makeSession} from '../auth.mjs';

class Database {
  db = new DatabaseSync(':memory:');
  constructor() {
    const dir = new URL('../migrations/', import.meta.url);
    for (const file of readdirSync(dir).filter(name => name.endsWith('.sql')).sort()) {
      this.db.exec(readFileSync(new URL(file, dir), 'utf8'));
    }
  }
  prepare(sql) {
    const query = this.db.prepare(sql);
    const statement = (...args) => ({
      first: async () => query.get(...args) ?? null,
      all: async () => ({results: query.all(...args)}),
      run: () => ({meta: query.run(...args)})
    });
    return {...statement(), bind: statement};
  }
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const results = statements.map(statement => statement.run());
      this.db.exec('COMMIT');
      return results;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

function setup(context) {
  const env = {DB: new Database(), SESSION_SECRET: crypto.randomUUID(), HOUSEHOLD_ID: 'private'};
  context.after(() => env.DB.db.close());
  const send = async (path, headers = {}, data) => {
    const request = new Request('https://go.example'+path, {
      method: data ? 'POST' : 'GET', body: JSON.stringify(data),
      headers: {'Content-Type':'application/json', ...headers}
    });
    const response = await accounts.fetch(request, env);
    return {status: response.status, headers: response.headers, body: response.body && await response.json()};
  };
  return {env, send};
}

const mobile = {'X-Go-Client': 'mobile'};
test('Android release metadata and fixed download redirect work without an account',async()=>{
  const {version,versionCode}=JSON.parse(readFileSync(new URL('../../mobile/app.json',import.meta.url),'utf8')).expo.android;
  const metadata=await accounts.fetch(new Request('https://go.example/api/android-release'),{});
  assert.deepEqual(await metadata.json(),{version,versionCode});
  assert.match(metadata.headers.get('Cache-Control'),/no-store/);
  const download=await accounts.fetch(new Request('https://go.example/android?url=https://invalid.example'),{});
  assert.equal(download.status,302);
  assert.equal(download.headers.get('Location'),'https://github.com/geekhuashan/go-coach/releases/latest/download/go-coach-arm64.apk');
  assert.equal(download.headers.get('Set-Cookie'),null);
});
const web = response => ({Cookie: response.headers.get('Set-Cookie').split(';')[0]});
const bearer = response => ({Authorization: `Bearer ${response.body.token}`});

test('practice snapshots require opt-in and isolate owners, retries and stale device writes', async context => {
  const {send, env} = setup(context);
  const path = '/api/account/drills';
  assert.equal((await send(path)).status, 401);
  const credentials = {username:'Practice_1', password:crypto.randomUUID()};
  const first = await send('/api/account/register', {}, credentials);
  const phone = await send('/api/account/login', mobile, credentials);
  const other = await send('/api/account/register', {}, {...credentials, username:'Practice_2'});
  const payload = {expected_profile_id:first.body.profile_id, action:'save', position:'102'+'0'.repeat(78), color:1, played:4, answer:1};
  for (const invalid of [{position:'01'}, {played:0}, {answer:4}, {color:3}, {answer:81}, {position:'x'.repeat(81)}])
    assert.equal((await send(path, web(first), {...payload,...invalid})).status, 400);
  assert.equal((await send(path, web(other), payload)).status, 403);
  const saved = await send(path, web(first), payload);
  assert.equal(saved.status, 200);
  assert.match(saved.headers.get('Cache-Control'), /no-store/);
  const card = saved.body.cards[0];
  assert.deepEqual((await send(path, bearer(phone), payload)).body.cards, [card]);
  assert.deepEqual((await send(path, web(other))).body.cards, []);
  const review = {expected_profile_id:first.body.profile_id, revision:card.revision, action:'review', correct:true};
  assert.equal((await send(path, web(other), {...review,expected_profile_id:other.body.profile_id})).status, 409);
  const next = await send(path, bearer(phone), review);
  assert.equal(next.body.cards[0].stage, 1);
  assert.ok(next.body.cards[0].due > Date.now()+86000000);
  assert.equal((await send(path, web(first), review)).status, 409);
  const failed = await send(path, web(first), {...review,revision:next.body.cards[0].revision,correct:false});
  assert.equal(failed.body.cards[0].stage, 0);
  assert.ok(failed.body.cards[0].due <= Date.now()+600000);
  const removed = await send(path, bearer(phone), {...review,action:'remove',revision:failed.body.cards[0].revision});
  assert.deepEqual(removed.body.cards, []);
  assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS total FROM practice_cards').get().total, 0);
});

test('anonymous requests, other sites and old family cookies cannot authorize a learner', async context => {
  const {env, send} = setup(context);
  const legacy = {Cookie: `go_profile=parent; go_session=${await makeSession(env)}`, 'X-Go-Authenticated':'true'};
  assert.equal((await send('/api/session', legacy)).body.authenticated, false);
  for (const path of ['/api/state','/api/history','/api/videos/example','/teaching-videos.json','/api/sgf','/api/profiles']) {
    assert.equal((await send(path, legacy)).status, 401);
  }
  assert.equal((await send('/api/account/register', {Origin:'https://other.example'}, {})).status, 403);
  assert.equal((await send('/api/account/register', {}, {username:'short', password:'short'})).status, 400);
  assert.equal((await send('/api/login', {}, {})).status, 401);
});

test('new learners own separate answers and notes across mobile, web, stale tabs and logout', async context => {
  const {env, send} = setup(context);
  env.ENGINE={idFromName(){assert.fail('a public account cannot start a container');}};
  env.ENGINE_URL='https://example.invalid';
  env.ENGINE_TOKEN=crypto.randomUUID();
  const credentials = {username:'Stone_1',password:crypto.randomUUID()};
  const first = await send('/api/account/register', {}, {...credentials, profile_id:'parent', household_id:'private'});
  assert.equal(first.status, 200);
  assert.match(first.headers.get('Set-Cookie'), /Secure; HttpOnly; SameSite=Strict/);
  assert.equal(first.body.token, undefined);
  assert.equal(first.body.private_library, false);
  assert.equal((await send('/api/account/register', {}, {...credentials, username:'stone_1'})).status, 409);
  const other = await send('/api/account/register', mobile, {...credentials, username:'初学者2'});
  assert.equal(other.headers.get('Set-Cookie'), null);
  assert.notEqual(other.body.profile_id, first.body.profile_id);
  const phone = await send('/api/account/login', mobile, credentials);
  const state = (await send('/api/state', web(first))).body;
  assert.equal(state.profile.id, first.body.profile_id);
  assert.equal(state.profiles.length, 1);
  assert.equal(state.engine.available, false);
  assert.equal(state.engine.vps_configured, false);
  assert.equal(state.engine.cloudflare_configured, false);
  for(const type of ['new','review_move','ai_move','lesson_playout']){
    assert.equal((await send('/api/action',web(first),{type,expected_profile_id:state.profile.id,revision:state.revision})).status,403);
  }
  const action = {expected_profile_id:state.profile.id,revision:state.revision,type:'submit_answer',answer:'4'};
  const answer = await send('/api/action', web(first), action);
  assert.equal(answer.status, 200);
  assert.equal(answer.body.recent_attempts.length, 1);
  assert.equal((await send('/api/action', bearer(phone), action)).status, 409);
  const note = await send('/api/action', bearer(phone), {...action, revision:answer.body.revision, type:'feedback', text:'own note'});
  assert.equal(note.status, 200);
  assert.equal((await send('/api/history', web(first))).body.notes[0].text, 'own note');
  assert.equal((await send('/api/history', bearer(other))).body.notes.length, 0);
  assert.equal((await send('/api/state', bearer(other))).body.recent_attempts.length, 0);
  assert.equal((await send('/api/action', bearer(other), action)).status, 403);
  assert.equal((await send('/api/state', {...bearer(other), 'X-Go-Profile':state.profile.id})).status, 401);
  for (const path of ['/api/llm/explain','/api/llm/settings','/api/analyze','/api/sandbox-move','/api/migrate','/api/lessons/import']) {
    assert.equal((await send(path, web(first), {})).status, 403);
  }
  assert.equal((await send('/teaching-videos.json', web(first))).status, 403);
  const handoff = await send('/app', bearer(phone));
  assert.equal(handoff.status, 303);
  assert.equal(handoff.headers.get('Location'), '/?native=1');
  assert.equal((await send('/api/account/me', web(handoff))).body.username, credentials.username);
  const newPassword = crypto.randomUUID();
  assert.equal((await send('/api/account/password', web(first), {...credentials, newPassword})).status, 200);
  assert.equal((await send('/api/state', bearer(phone))).status, 401);
  assert.equal((await send('/api/state', web(handoff))).status, 401);
  assert.equal((await send('/api/account/login', mobile, credentials)).status, 401);
  assert.equal((await send('/api/account/login', mobile, {...credentials,password:newPassword})).status, 200);
  assert.equal((await send('/api/account/logout', web(first), {})).status, 200);
  assert.equal((await send('/api/account/me', web(first))).status, 401);
  assert.equal((await send('/api/account/me', bearer(other))).status, 200);
  env.DB.db.exec('UPDATE go_sessions SET expires_at=0');
  assert.equal((await send('/api/account/me', bearer(other))).status, 401);
});

test('shared courses separate original media, official embeds and private files with atomic quotas', async context => {
  const {env,send}=setup(context);
  const calls=[];
  env.VIDEOS={
    head:async()=>({size:1024*1024,etag:'video'}),
    get:async key=>{calls.push(key);return {body:new Uint8Array(1)};}
  };
  const login=async username=>web(await send('/api/account/register',{}, {username,password:crypto.randomUUID()}));
  const first=await login('reader1'),second=await login('reader2');
  const original='/api/videos/smother-v1.mp4';
  const play=(headers,method='GET')=>accounts.fetch(new Request('https://go.example'+original,{method,headers}),env);
  assert.equal((await send('/api/video-courses')).status,401);
  const {body}=await send('/api/video-courses',first);
  assert.equal(body.filter(video=>video.original).length,2);
  assert.equal(body.filter(video=>video.embedded).length,305);
  assert.ok(body.every(video=>video.original||!video.playback_url&&video.url.startsWith('https://www.bilibili.com/video/')));
  assert.equal((await send('/api/videos/andy-smother-hd.mp4',first)).status,403);
  assert.equal((await play({})).status,401);
  env.VIDEO_ACCOUNT_MIB='1';
  env.VIDEO_TOTAL_MIB='2';
  assert.equal((await play(first,'HEAD')).status,200);
  assert.equal((await play({...first,Range:'bytes=0-0'})).status,206);
  assert.equal((await play(first)).status,429);
  assert.equal((await play({...first,Range:'bytes=1-'})).status,206);
  assert.deepEqual((await Promise.all([play(second),play(second)])).map(response=>response.status).sort(),[200,429]);
  assert.equal((await play(await login('reader3'))).status,429);
  assert.equal(calls.length,3);
  assert.equal(env.DB.db.prepare("SELECT bytes FROM go_video_usage WHERE scope='total'").get().bytes,2097152);
  assert.equal((await send('/api/state',first)).status,200);
  env.DB.db.exec("UPDATE go_video_usage SET day='2000-01-01'");
  assert.equal((await play(second)).status,200);
  env.VIDEO_TOTAL_MIB='0';
  assert.equal((await play(first)).status,429);
});

test('existing accounts stay bound to the original profile, including sync and match access', async context => {
  const {env, send} = setup(context);
  const database = env.DB.db;
  const password = crypto.randomUUID();
  database.exec("INSERT INTO households(id) VALUES('private')");
  const headers = {};
  for (const [index, id] of ['parent','child'].entries()) {
    const salt = crypto.randomUUID();
    const username = `player${index}`;
    database.prepare("INSERT INTO profiles(household_id,id,name,state_json) VALUES('private',?,?,?)")
      .run(id,id,JSON.stringify(lessonState(foundationLessons[index])));
    database.prepare("INSERT INTO go_accounts(username,household_id,profile_id,salt,password_hash) VALUES(?,'private',?,?,?)")
      .run(username,id,salt,await passwordHash(password,salt));
    headers[id] = web(await send('/api/account/login', {}, {username,password}));
  }
  const spoof = {Cookie: `${headers.child.Cookie}; go_profile=parent`};
  const state = (await send('/api/state', spoof)).body;
  assert.equal(state.lesson.id, foundationLessons[1].id);
  assert.deepEqual(state.profiles,[{id:'child',name:'player1'}]);
  assert.equal(state.match_players.length, 2);
  assert.equal((await send('/api/sync', spoof)).body.profile_id,'child');
  assert.equal((await send('/api/profiles', spoof)).body.length,1);
  for (const type of ['switch_profile','add_profile']) {
    assert.equal((await send('/api/action',spoof,{type,profile_id:'parent',expected_profile_id:'child',revision:0})).status,403);
  }
  const match = await send('/api/action', headers.parent, {type:'new',match_mode:'human_ai',expected_profile_id:'parent',revision:0});
  assert.equal(match.status,200);
  const matchId = match.body.match.id;
  assert.equal((await send('/api/sgf?match_id='+matchId,spoof)).status,404);
  assert.equal((await send('/api/match-patterns?match_id='+matchId,spoof)).status,404);
  assert.equal((await send('/api/state',spoof)).body.recent_matches.length,0);
});

test('voice is granted by the server, scoped to the signed-in profile and sends only narration', async context => {
  const {env, send} = setup(context);
  const path = '/api/account/teacher-voice';
  const login = await send('/api/account/register', {}, {username:'learner', password:crypto.randomUUID()});
  const profile = login.body.profile_id;
  const headers = {...web(login), 'X-Go-Profile':profile, 'Content-Type':'application/json'};
  env.MINIMAX_API_KEY = 'test-only';
  const data = {text:'黑棋下A2，白棋下 B1。再看 T19 和 J10。', question:'private', teacher_voice:true};
  assert.equal((await send(path, {}, data)).status, 401);
  assert.equal((await send(path, headers, data)).status, 403);
  env.TEACHER_VOICE_PROFILES = profile;
  const session = (await send('/api/session', headers)).body;
  assert.equal(session.teacher_voice, true);
  assert.equal(session.private_library, false);
  assert.equal((await send(path, web(login), data)).status, 403);
  assert.equal((await send(path, {...headers,'X-Go-Profile':'other'}, data)).status, 401);
  assert.equal((await send(path, headers, {text:'<#20#>'})).status, 400);
  const mock = context.mock.method(globalThis, 'fetch', async () => Response.json({
    base_resp:{status_code:0},data:{audio:'fffb'.repeat(100)}
  }));
  const response = await accounts.fetch(new Request('https://go.example'+path, {
    method:'POST', headers, body:JSON.stringify(data)
  }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'audio/mpeg');
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  assert.equal((await response.arrayBuffer()).byteLength, 200);
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, 'https://api.minimaxi.com/v1/t2a_v2');
  assert.equal(options.redirect, 'manual');
  assert.equal(JSON.parse(options.body).audio_setting.bitrate,128000);
  assert.equal(JSON.parse(options.body).text,'黑棋下A 二，白棋下 B 一。再看 T 十九 和 J 十。');
  assert.doesNotMatch(options.body, /private|learner|test-only/);
  mock.mock.mockImplementation(async () => Response.json({base_resp:{status_code:1001}}));
  assert.equal((await send(path, headers, data)).status,503);
  env.HOUSEHOLD_ID = env.DB.db.prepare('SELECT household_id FROM go_accounts WHERE username=?').get('learner').household_id;
  delete env.TEACHER_VOICE_PROFILES;
  assert.equal((await send('/api/session', headers)).body.teacher_voice, true);
});
