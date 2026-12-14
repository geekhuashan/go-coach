import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {constants, crc32, deflateRawSync, gunzipSync} from 'node:zlib';

const source = new URL('../.local/cloudflare-engine/human.bin.gz', import.meta.url);
const output = new URL('../static/human-v1/', import.meta.url);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function rankFeatures(size, kyu) {
  const row = new Float32Array(192);
  row[0] = row[1] = row[79] = row[153] = 1;
  for (const offset of [6,40]) row.fill(1,offset,offset+9+kyu);
  row[74] = 0.5;
  row[82] = 0.4*(Math.log(1260)-6.5);
  row[83] = 0.3*(Math.log(31)-3);
  row[84] = 0.5*(Math.log(7)-1.5);
  row[85] = 0.25*(Math.log(2)-1.5);
  row[86] = Math.log(size/19);
  const days = Date.UTC(2020,2,1)/86400000;
  for (let index=0;index<32;index++) {
    const angle = 2*Math.PI*days/(7*80000**(index/31));
    row[87+2*index] = Math.cos(angle);
    row[88+2*index] = Math.sin(angle);
  }
  return row;
}

function encode(model, features) {
  function weights(layer) {
    const start = model.indexOf(`\nmodel.sgf_metadata_encoder.${layer}\n`);
    if (start<0) throw Error(`缺少 ${layer}`);
    return model.indexOf('@BIN@',start)+5;
  }
  for (const layer of [1,2,3]) {
    const matrix = weights('mul'+layer);
    const bias = layer<3 ? weights('bias'+layer) : null;
    const result = new Float32Array(384);
    for (let column=0;column<384;column++) {
      let value = bias ? model.readFloatLE(bias+column*4) : 0;
      for (let row=0;row<features.length;row++) {
        value += features[row]*model.readFloatLE(matrix+4*(row*384+column));
      }
      result[column] = bias ? value*Math.tanh(Math.log1p(Math.exp(value))) : value;
    }
    features = result;
  }
  return features;
}

function build() {
  const input = readFileSync(source);
  if (digest(input)!=='637746e44f0efe00ad1245a50aa9bbf0716efe364c43965ead97bd6835d84ab5') throw Error('HumanSL 权重校验失败');
  const model = gunzipSync(input);
  const featureOffset = model.indexOf('@BIN@')+5+4*22*384*4;
  const header = model.subarray(0,model.indexOf('model.sgf_metadata_encoder\n'));
  const body = model.subarray(model.indexOf('nested_bottleneck_block\n'));
  const trunk = deflateRawSync(body);
  const license = readFileSync(new URL('../deploy/cloudflare/human-license.txt',import.meta.url));
  const manifest = {license:license.toString(),parts:[],heads:{}};
  mkdirSync(output,{recursive:true});
  function save(name,bytes) {
    writeFileSync(new URL(name,output),bytes);
    return {name,sha256:digest(bytes),bytes:bytes.length};
  }
  const chunk = 20*1024*1024;
  for (let offset=0;offset<trunk.length;offset+=chunk) {
    manifest.parts.push(save(`body-${offset/chunk}.data`,trunk.subarray(offset,offset+chunk)));
  }
  for (const size of [9,19]) {
    for (const [index,kyu] of [20,17,14,10,6,2].entries()) {
      const key = `${size}-${index+1}`;
      const prefix = Buffer.from(header);
      prefix[model.indexOf('\n1\n0\n0\n')+1] = '0'.charCodeAt(0);
      const shift = encode(model,rankFeatures(size,kyu));
      for (const [column,delta] of shift.entries()) {
        const offset = featureOffset+4*column;
        prefix.writeFloatLE(prefix.readFloatLE(offset)+delta,offset);
      }
      const start = Buffer.concat([Buffer.from('1f8b08000000000000ff','hex'),
        deflateRawSync(prefix,{finishFlush:constants.Z_SYNC_FLUSH})]);
      manifest.heads[key] = {...save(`rank-${key}.data`,start),
        crc:crc32(body,crc32(prefix)),length:prefix.length+body.length};
    }
  }
  save('license.txt',license);
  save('manifest.json',JSON.stringify(manifest));
}

if (existsSync(output)) {
  for (const entry of readdirSync(output,{withFileTypes:true})) {
    if (!entry.isFile() || !/^(?:manifest\.json|license\.txt|body-[0-4]\.data|rank-(?:9|19)-[1-6]\.data)$/.test(entry.name))
      throw Error(`真人模型目录存在额外文件 ${entry.name}`);
    if (!existsSync(source)) throw Error('缺少原始 HumanSL 权重，不能继续发布旧模型分片。');
  }
}
if (existsSync(source)) build();
else console.log('未提供可选 HumanSL 权重，跳过真人模型构建。');
