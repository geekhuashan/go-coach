const path=require('node:path');
const sharp=require('sharp');

async function render(){
  const assets=path.resolve(__dirname,'../assets');
  const source=path.join(assets,'icon.svg');
  await sharp(source,{density:1152}).resize(1024,1024)
    .flatten({background:'#e4ca96'}).png().toFile(path.join(assets,'icon.png'));
  const foreground=await sharp(source,{density:1152}).resize(684,684).png().toBuffer();
  await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}})
    .composite([{input:foreground,left:170,top:170}]).png()
    .toFile(path.join(assets,'adaptive-foreground.png'));
  console.log('Rendered Go Coach brand icons from assets/icon.svg.');
}

render().catch(error=>{console.error(error.message);process.exitCode=1;});
