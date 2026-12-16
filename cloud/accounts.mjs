import {cookies, digest, equal, hex} from './auth.mjs';
import {lessonState} from './game.mjs';
import {foundationLessons} from './foundation.mjs';
import worker from './worker.mjs';
import {teacherAudio} from './teacher-voice.mjs';
import courses from '../static/teaching-videos.json' with {type:'json'};
import mobile from '../mobile/app.json' with {type:'json'};
import {videoResponse} from './video.mjs';

const encoder = new TextEncoder();
const sessionAge = 30 * 86400;
const cookieName = '__Host-go-account';
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const cookie = token => `${cookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${token ? sessionAge : 0}`;
const reply = (data, status = 200, headers = {}) => Response.json(data, {
  status, headers: {'Cache-Control': 'private, no-store', ...headers}
});
const failure = (error, status = 400) => reply({error}, status);
const unauthorized = () => failure('请重新登录围棋账号。', 401);
const forbidden = () => failure('此账号没有这项权限。', 403);
const validPassword = value => typeof value === 'string' && value.length >= 10 && value.length <= 128 && value.trim().length >= 10;
const validUsername = value => typeof value === 'string' && /^[\p{Script=Han}a-zA-Z0-9_-]{2,24}$/u.test(value);

export async function passwordHash(password, salt) {
  let material = encoder.encode(password);
  for (let round = 0; round < 6; round++) {
    const key = await crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveBits']);
    material = await crypto.subtle.deriveBits({
      name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: encoder.encode(`go-v1:${salt}:${round}`)
    }, key, 256);
  }
  return hex(material);
}

async function throttle(request, env, name, limit) {
  const now = Date.now();
  const client = await digest(`${env.SESSION_SECRET}:${name}:${request.headers.get('CF-Connecting-IP') || 'local'}`);
  const slot = await env.DB.prepare(`INSERT INTO login_attempts(household_id,client_hash,window_start,attempts)
    VALUES('accounts',?,?,1) ON CONFLICT(household_id,client_hash) DO UPDATE SET
    attempts=CASE WHEN window_start<=? THEN 1 ELSE attempts+1 END,
    window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END
    RETURNING attempts`).bind(client, now, now - 600000, now - 600000).first();
  return slot.attempts > limit;
}

async function identify(request, env) {
  const authorization = request.headers.get('Authorization');
  const token = authorization !== null ? /^Bearer ([a-f0-9]{64})$/.exec(authorization)?.[1] : cookies(request)[cookieName];
  if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
  const hash = await digest(token);
  const row = await env.DB.prepare(`SELECT a.username,a.household_id,a.profile_id,s.expires_at
    FROM go_sessions s JOIN go_accounts a ON a.username=s.username
    JOIN profiles p ON p.household_id=a.household_id AND p.id=a.profile_id
    WHERE s.token_hash=? AND s.expires_at>?`).bind(hash, Date.now()).first();
  if (!row) return null;
  const family = row.household_id === (env.HOUSEHOLD_ID || 'home');
  const voice = !!env.MINIMAX_API_KEY && (family || (env.TEACHER_VOICE_PROFILES || '').split(',').includes(row.profile_id));
  return {...row, hash, token, private_library: family, teacher_voice: voice};
}

function info(account) {
  return {authenticated: !!account, cloud: true, accounts: true, ...(account && {
    username: account.username, profile_id: account.profile_id, private_library: account.private_library,
    ...(account.teacher_voice && {teacher_voice: true})
  })};
}

async function authenticate(request, env, data, register) {
  const username = typeof data.username === 'string' ? data.username.trim() : '';
  if (!validUsername(username)) return failure('账号需为 2 至 24 位汉字、字母、数字、下划线或短横线。');
  if (!validPassword(data.password)) return failure('密码需为 10 至 128 个字符。');
  if (await throttle(request, env, register ? 'register' : 'login', register ? 6 : 20)) {
    return failure('尝试次数过多，请 10 分钟后再试。', 429);
  }
  const existing = await env.DB.prepare('SELECT * FROM go_accounts WHERE username=?').bind(username).first();
  const salt = existing?.salt || crypto.randomUUID();
  const hash = await passwordHash(data.password, salt);
  const taken = () => failure('这个账号已被使用，请换一个。', 409);
  if (register && existing) return taken();
  if (!register && (!existing || !equal(existing.password_hash, hash))) return failure('账号或密码不正确。', 401);
  const token = randomToken();
  const tokenHash = await digest(token);
  const statements = [];
  if (register) {
    const household = `account-${crypto.randomUUID()}`;
    const profile = `player-${crypto.randomUUID()}`;
    statements.push(
      env.DB.prepare('INSERT INTO households(id) VALUES(?)').bind(household),
      env.DB.prepare('INSERT INTO profiles(household_id,id,name,state_json) VALUES(?,?,?,?)')
        .bind(household, profile, username, JSON.stringify(lessonState(foundationLessons[0]))),
      env.DB.prepare('INSERT INTO go_accounts(username,household_id,profile_id,salt,password_hash) VALUES(?,?,?,?,?)')
        .bind(username, household, profile, salt, hash)
    );
  }
  statements.push(
    env.DB.prepare('DELETE FROM go_sessions WHERE expires_at<=?').bind(Date.now()),
    env.DB.prepare(`INSERT INTO go_sessions(token_hash,username,expires_at)
      SELECT ?,username,? FROM go_accounts WHERE username=? AND password_hash=?`)
      .bind(tokenHash, Date.now() + sessionAge * 1000, username, hash)
  );
  try {
    const result = await env.DB.batch(statements);
    if (!result.at(-1).meta.changes) return unauthorized();
  } catch (error) {
    if (register && /UNIQUE constraint failed: go_accounts.username/.test(error.message)) return taken();
    throw error;
  }
  const account = await identify(new Request(request.url, {headers: {Authorization: `Bearer ${token}`}}), env);
  if (!account) return unauthorized();
  if (request.headers.get('X-Go-Client') === 'mobile') return reply({...info(account), token});
  return reply(info(account), 200, {'Set-Cookie': cookie(token)});
}

async function changePassword(request, env, account, data) {
  if (!validPassword(data.password) || !validPassword(data.newPassword)) return failure('密码需为 10 至 128 个字符。');
  if (await throttle(request, env, 'password', 10)) return failure('请 10 分钟后再试。', 429);
  const row = await env.DB.prepare('SELECT salt,password_hash FROM go_accounts WHERE username=?').bind(account.username).first();
  if (!equal(await passwordHash(data.password, row.salt), row.password_hash)) return failure('原密码不正确。');
  if (data.password === data.newPassword) return failure('新密码不能和原密码相同。');
  const salt = crypto.randomUUID();
  const hash = await passwordHash(data.newPassword, salt);
  const result = await env.DB.batch([
    env.DB.prepare(`UPDATE go_accounts SET salt=?,password_hash=? WHERE username=? AND password_hash=?
      AND EXISTS(SELECT 1 FROM go_sessions WHERE token_hash=? AND expires_at>?)`)
      .bind(salt, hash, account.username, row.password_hash, account.hash, Date.now()),
    env.DB.prepare(`DELETE FROM go_sessions WHERE username=? AND token_hash<>?
      AND EXISTS(SELECT 1 FROM go_accounts WHERE username=? AND password_hash=?)`)
      .bind(account.username, account.hash, account.username, hash)
  ]);
  return result[0].meta.changes ? reply(info(account)) : unauthorized();
}

async function practiceCards(env, account, data) {
  const owner = [account.household_id, account.profile_id];
  const scope = 'household_id=? AND profile_id=?';
  if (data) {
    if (data.expected_profile_id !== account.profile_id) return forbidden();
    const {action, position, color, played, answer, revision, correct} = data;
    if (action === 'save') {
      if (typeof position !== 'string' || ![81,361].includes(position.length) ||
          /[^012]/.test(position) || ![1,2].includes(color) || played === answer ||
          ![played,answer].every(index => Number.isInteger(index) && position[index] === '0'))
        return failure('请重新选择练习局面。');
      const result = await env.DB.prepare(`INSERT OR IGNORE INTO practice_cards
        (household_id,profile_id,position,color,played,answer,revision,due)
        SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM practice_cards WHERE ${scope}) < 40`)
        .bind(...owner, position, color, played, answer, crypto.randomUUID(), Date.now(), ...owner).run();
      if (!result.meta.changes && !await env.DB.prepare(`SELECT 1 FROM practice_cards WHERE ${scope} AND position=? AND color=?`)
        .bind(...owner, position, color).first()) return failure('已收藏 40 题，移除旧题后再收藏。', 422);
    } else {
      if (typeof revision !== 'string' || revision.length !== 36) return failure('请刷新练习。');
      let statement;
      if (action === 'remove') {
        statement = env.DB.prepare(`DELETE FROM practice_cards WHERE ${scope} AND revision=?`).bind(...owner, revision);
      } else if (action === 'review' && typeof correct === 'boolean') {
        statement = env.DB.prepare(`UPDATE practice_cards SET
          due=? + CASE WHEN ?=0 THEN 600000 WHEN stage=0 THEN 86400000 WHEN stage=1 THEN 259200000 ELSE 604800000 END,
          stage=CASE WHEN ?=0 THEN 0 ELSE min(stage+1,3) END,revision=?
          WHERE ${scope} AND revision=?`).bind(Date.now(), +correct, +correct, crypto.randomUUID(), ...owner, revision);
      } else return failure('请选择有效的复习操作。');
      if (!(await statement.run()).meta.changes) return failure('收藏已变化，请刷新。', 409);
    }
  }
  const {results} = await env.DB.prepare(`SELECT position,color,played,answer,revision,due,stage
    FROM practice_cards WHERE ${scope} ORDER BY due LIMIT 40`).bind(...owner).all();
  return reply({cards: results, now: Date.now()});
}

async function accountAction(request, env, path, account) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) return failure('请发送 JSON。', 415);
  if (+request.headers.get('Content-Length') > 4096) return failure('请求过大。', 413);
  const text = await request.text();
  if (text.length > 4096) return failure('请求过大。', 413);
  let data;
  try { data = JSON.parse(text || '{}'); } catch { return failure('请求内容有误。'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return failure('请求内容有误。');
  if (path === '/api/account/register' || path === '/api/account/login') {
    return authenticate(request, env, data, path.endsWith('/register'));
  }
  if (path === '/api/account/logout') {
    if (account) await env.DB.prepare('DELETE FROM go_sessions WHERE token_hash=?').bind(account.hash).run();
    return reply(info(null), 200, {'Set-Cookie': cookie('')});
  }
  if (!account) return unauthorized();
  if (path === '/api/account/teacher-voice') {
    if (!account.teacher_voice || request.headers.get('X-Go-Profile') !== account.profile_id) return forbidden();
    if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 360 ||
        /[<>@]|https?:|[a-zA-Z0-9_-]{20}/i.test(data.text)) return failure('请使用棋盘上的短句。');
    if (await throttle(request, env, 'voice:' + account.profile_id, 120)) return failure('请稍后再听。', 429);
    return teacherAudio(env.MINIMAX_API_KEY, data.text);
  }
  if (path === '/api/account/drills') return practiceCards(env, account, data);
  if (path === '/api/account/password') return changePassword(request, env, account, data);
  return forbidden();
}

const reads = new Set(['/api/state','/api/history','/api/sync','/api/lessons','/api/sgf','/api/match-patterns','/api/profiles','/api/llm/settings']);
const privateWrites = new Set(['/api/analyze','/api/llm/explain']);
const originals = new Set(['/api/videos/smother-v1.mp4','/api/videos/make-smother-v1.mp4']);
const sharedCourses = courses.flatMap(video => {
  if (video.original && originals.has(video.playback_url)) return [video];
  if (!/^https:\/\/www\.bilibili\.com\/video\/BV[\da-zA-Z]{10}\/?(?:\?p=[1-9]\d*)?$/.test(video.url)) return [];
  const {id, title, author, url, duration_seconds, skills, concepts, teacher, focus, book, problems, preview, supplement} = video;
  return [{id, title, author, url, duration_seconds, skills, concepts, teacher, focus, book, problems, preview, supplement, embedded:true}];
});

async function reserveVideo(env, profile, bytes) {
  const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
  const accountLimit = Number(env.VIDEO_ACCOUNT_MIB ?? 64) * 1048576;
  const siteLimit = Number(env.VIDEO_TOTAL_MIB ?? 32768) * 1048576;
  if (![accountLimit, siteLimit].every(limit => Number.isSafeInteger(limit) && limit > 0 && limit >= bytes)) return false;
  const result = await env.DB.prepare(`WITH limits(scope, max_bytes, max_requests) AS (
      VALUES ('total', ?, 200000), (?, ?, 400)
    ), next AS MATERIALIZED (
      SELECT limits.scope, COALESCE(usage.bytes, 0) + ? AS amount, COALESCE(usage.requests, 0) + 1 AS calls,
             max_bytes, max_requests FROM limits
      LEFT JOIN go_video_usage usage ON usage.scope=limits.scope AND usage.day=?
    )
    INSERT INTO go_video_usage(scope, day, bytes, requests)
    SELECT scope, ?, amount, calls FROM next
    WHERE NOT EXISTS (SELECT 1 FROM next WHERE amount>max_bytes OR calls>max_requests)
    ON CONFLICT(scope) DO UPDATE SET day=excluded.day, bytes=excluded.bytes, requests=excluded.requests`)
    .bind(siteLimit, profile, accountLimit, bytes, day, day).run();
  return result.meta.changes === 2;
}

const assets = /^\/(?:index\.html|[a-z-]+\.(?:css|js|svg|webmanifest)|icons\/[a-z0-9-]+\.png)?$/;
async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const get = request.method === 'GET';
  const post = request.method === 'POST';
  if ((get || request.method === 'HEAD') && path === '/android') {
    return new Response(null, {status:302,headers:{
      Location:'https://github.com/geekhuashan/go-coach/releases/latest/download/go-coach-arm64.apk',
      'Cache-Control':'no-store','Referrer-Policy':'no-referrer'
    }});
  }
  if ((get || request.method === 'HEAD') && assets.test(path)) {
    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    headers.set('Content-Security-Policy', "default-src 'self'; connect-src 'self' https://openrouter.ai/api/v1/chat/completions; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src https://player.bilibili.com/player.html https://www.bilibili.com/blackboard/webplayer/mbplayer.html; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    return new Response(asset.body, {status: asset.status, headers});
  }
  if (request.headers.has('Origin') && request.headers.get('Origin') !== url.origin) return forbidden();
  if (post && request.headers.has('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site') !== 'same-origin') return forbidden();
  if (get && path === '/api/health') return reply({ok: true, accounts: true});
  if (get && path === '/api/android-release') {
    const {version,versionCode} = mobile.expo.android;
    return reply({version,versionCode});
  }
  const account = await identify(request, env);
  const expected = request.headers.get('X-Go-Profile');
  if (expected && account?.profile_id !== expected) return unauthorized();
  if (get && path === '/api/session') return reply(info(account));
  if (post && path.startsWith('/api/account/')) return accountAction(request, env, path, account);
  if (!account) return unauthorized();
  if (get && /^\/human-v1\/(?:manifest\.json|license\.txt|body-[0-4]\.data|rank-(?:9|19)-[1-6]\.data)$/.test(path)) {
    const asset = await env.ASSETS.fetch(new Request(url.origin+path));
    if (!asset.ok) return failure('未配置本机真人模型。',404);
    return new Response(asset.body,{headers:{
      'Content-Type':path.endsWith('.json')?'application/json':path.endsWith('.txt')?'text/plain; charset=utf-8':'application/octet-stream',
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
    }});
  }
  if (get && path === '/api/account/me') return reply(info(account));
  if (get && path === '/api/account/drills') return practiceCards(env, account);
  if (get && path === '/api/video-courses') return reply(sharedCourses);
  if (!account.private_library && (get || request.method === 'HEAD') && originals.has(path)) {
    return videoResponse(request, env, bytes => reserveVideo(env, account.profile_id, bytes));
  }
  if (get && path === '/app' && request.headers.has('Authorization')) {
    return new Response(null, {status: 303, headers: {
      'Set-Cookie': cookie(account.token), Location: '/?native=1', 'Cache-Control': 'private, no-store'
    }});
  }
  if (get && path === '/teaching-videos.json' && account.private_library) {
    const asset = await env.ASSETS.fetch(request);
    return new Response(asset.body, {status: asset.status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'private, no-store'}});
  }
  const video = (get || request.method === 'HEAD') && path.startsWith('/api/videos/');
  if (!(get && reads.has(path)) && !(post && path === '/api/action') &&
      !(account.private_library && (video || post && privateWrites.has(path)))) return forbidden();
  const gameEnv = {...env, HOUSEHOLD_ID: account.household_id, ACCOUNT: {
    id: account.profile_id, name: account.username, privateLibrary: account.private_library
  }};
  if (!account.private_library) Object.assign(gameEnv, {ENGINE: null, ENGINE_URL: '', ENGINE_TOKEN: '', VIDEOS: null});
  return worker.fetch(request, gameEnv);
}

export default {
  async fetch(request, env) {
    try { return await route(request, env); }
    catch { return failure('围棋服务暂时不可用，请稍后再试。', 503); }
  }
};
