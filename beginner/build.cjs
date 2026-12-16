const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');

const root=path.resolve(__dirname,'..');
const fromWrangler=createRequire(require.resolve('wrangler/package.json'));
const esbuild=fromWrangler('esbuild');
const allowed=new Set([
 'beginner/app.mjs','beginner/practice.mjs',
 'static/move-coach.js','static/ladder-drill.js','static/move-tactics.js',
 'cloud/foundation.mjs','cloud/foundation-forks.mjs','cloud/foundation-ladders.mjs',
 'cloud/rules.mjs','cloud/game.mjs','cloud/lesson-goals.mjs','cloud/curriculum.mjs','cloud/study-path.mjs',
 'cloud/free-play.mjs','data/original-extra/curation.json',
]);
const build=esbuild.buildSync({
 absWorkingDir:root,entryPoints:['beginner/app.mjs'],
 bundle:true,write:false,minify:true,platform:'browser',format:'iife',
 target:'safari16',metafile:true,legalComments:'none',
});
for(const input of Object.keys(build.metafile.inputs)){
 if(!allowed.has(input))throw new Error(`入门版包含未审阅的依赖：${input}`);
}
const marker='<script type="module" src="./app.mjs"></script>';
const template=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
if(template.split(marker).length!==2)throw new Error('找不到唯一的入门版脚本入口。');
const script=build.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const license=fs.readFileSync(path.join(root,'LICENSE'),'utf8');
const html=template.replace(marker,()=>`<script type="text/plain" id="software-license">${license}</script>\n<script>${script}</script>`)
 .replace("script-src 'self' 'unsafe-inline'","script-src 'unsafe-inline'");
if(/https?:\/\/|\.huashan\.app|\/api\/|fetch\s*\(|XMLHttpRequest|WebSocket|session_secret|Bearer /i.test(html)){
 throw new Error('入门版出现外部服务或凭据引用。');
}
const output=path.join(root,'.local','beginner');
fs.mkdirSync(output,{recursive:true});
for(const name of ['index.html','一手一懂.html'])fs.writeFileSync(path.join(output,name),html);
process.stdout.write(`已构建 35 道原创题：${path.join(output,'一手一懂.html')}\n`);
