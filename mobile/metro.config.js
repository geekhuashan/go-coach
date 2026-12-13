const {getDefaultConfig}=require('expo/metro-config');
const path=require('node:path');

const config=getDefaultConfig(__dirname);
config.resolver.nodeModulesPaths=[path.resolve(__dirname,'node_modules')];
config.watchFolders=[path.resolve(__dirname,'modules')];
module.exports=config;
