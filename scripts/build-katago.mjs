import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';

const source = new URL('../node_modules/xiaokuihua-engine-go/', import.meta.url);
const output = new URL('../static/katago-v1/', import.meta.url);
const adapter = readFileSync(new URL('./katago-worker.js', import.meta.url));
const files = new Map();
for (const [name, digest] of Object.entries({
  'katago.js': '960bcf5f4fab1392fb5c0fc4533bfcd1a1463d6206ad3a21afbfd46095819acf',
  'katago.wasm': 'dc92b0dc36bbeb53ee68131811a6a07cecb59e4144d1dc51603190234900dfab',
  'katago-nosimd.js': '29abf55b6fc099cbc49b53584ce5006fa2a831c4900aae371348b954ee7d51de',
  'katago-nosimd.wasm': '0a163b2917e88e286f03c066ba51108bfc26fdce6439f9a9dcbe6f8f73453e94',
  'go-net.data': '1a8e05a4ea3fca20dab79410cbb566c760767fcdd2fa0b701cfe259a84cc8b04',
})) {
  const bytes = readFileSync(new URL(name, source));
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error(`引擎校验失败 ${name}`);
  files.set(name, name.endsWith('.js') ? Buffer.concat([bytes, Buffer.from('\n;\n'), adapter]) : bytes);
}
for (const name of ['LICENSE.md','source/THIRD-PARTY-NOTICES.txt']) {
  files.set(name, readFileSync(new URL(name, source)));
}
mkdirSync(new URL('source/', output), {recursive:true});
for (const name of readdirSync(output, {recursive:true})) {
  if (name !== 'source' && !files.has(name)) throw Error(`公开引擎目录存在额外文件 ${name}`);
}
for (const [name, bytes] of files) writeFileSync(new URL(name, output), bytes);
