const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

const target=process.argv[2];
if(!target)throw new Error('请指定 APK 或 .app 产物路径。');
const forbidden=/(^|\/)(?:password\.txt|keystore\.env|\.env(?:\.[^/]*)?|[^/]*\.(?:p12|p8|pem|key|keystore|jks))$/i;
let files;
if(target.endsWith('.apk')){
  files=execFileSync('unzip',['-Z1',target],{encoding:'utf8'}).trim().split('\n');
}else{
  const walk=directory=>fs.readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
    const file=path.join(directory,entry.name);
    return entry.isDirectory()?walk(file):[path.relative(target,file)];
  });
  files=walk(target);
}
const findings=files.filter(file=>forbidden.test(file)||file.includes('/.private/'));
if(findings.length)throw new Error(`产物包含禁止文件：${findings.join(', ')}`);
if(target.endsWith('.apk')){
  for(const file of files.filter(name=>name.endsWith('.so'))){
    const library=execFileSync('unzip',['-p',target,file],{maxBuffer:128*1024*1024});
    if(library.includes('/Users/')||library.includes('/home/')){
      throw new Error(`原生库包含本机构建路径：${file}`);
    }
  }
}
const bundle=target.endsWith('.apk')
  ?execFileSync('unzip',['-p',target,'assets/index.android.bundle'],{maxBuffer:50*1024*1024})
  :fs.readFileSync(path.join(target,'main.jsbundle'));
const text=bundle.toString('latin1');
for(const prohibited of ['session_secret','service_role','PRIVATE KEY','PASSWORD_SENTINEL','NOT_A_REAL_TOKEN']){
  if(text.includes(prohibited))throw new Error(`生产 JS Bundle 含禁止标识：${prohibited}`);
}
if(!text.includes('go.huashan.app'))throw new Error('产物未包含独立站配置。');
process.stdout.write(`产物审查通过：${files.length} 个文件，无私钥、口令文件或测试凭据。\n`);
