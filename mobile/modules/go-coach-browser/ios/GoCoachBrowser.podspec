Pod::Spec.new do |spec|
  spec.name = 'GoCoachBrowser'
  spec.version = '1.0.0'
  spec.summary = 'Local browser session cleanup for the Go Coach mobile client'
  spec.description = spec.summary
  spec.author = 'Go Coach contributors'
  spec.homepage = 'https://github.com/geekhuashan/go-coach'
  spec.license = { :type => 'UNLICENSED' }
  spec.platforms = { :ios => '16.4' }
  spec.source = { :git => '' }
  spec.static_framework = true
  spec.dependency 'ExpoModulesCore'
  spec.source_files = '**/*.{h,m,mm,swift}'
  spec.swift_version = '5.9'
end
