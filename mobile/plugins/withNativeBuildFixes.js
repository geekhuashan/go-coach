const fs=require('node:fs');
const path=require('node:path');
const {withAppBuildGradle,withDangerousMod}=require('expo/config-plugins');

const shim=`::Pod::Executable.singleton_class.class_eval do
  unless method_defined?(:_gocoach_capture_command)
    alias_method :_gocoach_capture_command, :capture_command
    def capture_command(...)
      out, err, status = _gocoach_capture_command(...)
      out = out.dup.force_encoding(::Encoding::UTF_8) if out.is_a?(String)
      err = err.dup.force_encoding(::Encoding::UTF_8) if err.is_a?(String)
      [out, err, status]
    end
  end
  unless method_defined?(:_gocoach_execute_command)
    alias_method :_gocoach_execute_command, :execute_command
    def execute_command(...)
      out = _gocoach_execute_command(...)
      out.is_a?(String) ? out.dup.force_encoding(::Encoding::UTF_8) : out
    end
  end
end

`;

module.exports=function withNativeBuildFixes(config){
  config=withAppBuildGradle(config,mod=>{
    let contents=mod.modResults.contents;
    if(!contents.includes('GOCOACH_KEYSTORE_FILE')){
      const original=contents;
      contents=contents.replace(/signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\}\s*\}/,block=>
        `${block.replace(/\}\s*$/,'')}
        release {
            def storePath = System.getenv('GOCOACH_KEYSTORE_FILE')
            if (storePath) {
                storeFile file(storePath)
                storePassword System.getenv('GOCOACH_KEYSTORE_PASSWORD')
                keyAlias 'gocoach'
                keyPassword System.getenv('GOCOACH_KEYSTORE_PASSWORD')
            }
        }
    }`);
      contents=contents.replace(/signingConfig signingConfigs\.debug/g,'signingConfig signingConfigs.release');
      if(contents===original||!contents.includes("keyAlias 'gocoach'")||!contents.includes('signingConfig signingConfigs.release')){
        throw new Error('Android Release 签名模板变化，请核对 config plugin。');
      }
    }
    mod.modResults.contents=contents;
    return mod;
  });
  return withDangerousMod(config,['ios',async mod=>{
    const file=path.join(mod.modRequest.platformProjectRoot,'Podfile');
    const contents=fs.readFileSync(file,'utf8');
    if(!contents.includes('_gocoach_execute_command'))fs.writeFileSync(file,shim+contents);
    return mod;
  }]);
};
