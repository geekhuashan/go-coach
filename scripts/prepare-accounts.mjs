import {mkdirSync, writeFileSync} from 'node:fs';
import {randomBytes, randomUUID} from 'node:crypto';
import {passwordHash} from '../cloud/accounts.mjs';

const [adult, child] = process.argv.slice(2);
const names = [adult, child];
if (names.some(name => !name || !/^[\p{Script=Han}a-zA-Z0-9_-]{2,24}$/u.test(name)) ||
    adult.toLowerCase() === child.toLowerCase()) {
  throw new Error('请指定现有 parent 和 child 对应的两个不同账号名。');
}
const directory = new URL('../.local/account-setup/', import.meta.url);
mkdirSync(directory, {mode: 0o700, recursive: true});
const statements = [];
const entries = [];
for (const [index, profile] of ['parent','child'].entries()) {
  const salt = randomUUID();
  const password = randomBytes(18).toString('base64url');
  const hash = await passwordHash(password, salt);
  entries.push(`账号  ${names[index]}\n初始密码  ${password}`);
  statements.push(`('${names[index]}','home','${profile}','${salt}','${hash}')`);
}
const options = {mode: 0o600, flag:'wx'};
writeFileSync(new URL('登录信息.txt', directory),
  `一手一懂 · 围棋练习室\n\n${entries.join('\n\n')}\n\n登录后可在菜单中修改密码。请分别保管，改密后这里的初始密码失效。\n`, options);
writeFileSync(new URL('bind.sql', directory),
  `INSERT INTO go_accounts(username,household_id,profile_id,salt,password_hash) VALUES\n${statements.join(',\n')};\n`, options);
