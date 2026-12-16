# 一手一懂 · 独立移动 App

应用 ID：`app.huashan.gocoach`。iPhone、iPad 和 Android 共用 Expo / React Native TypeScript 工程，服务固定为 `https://go.huashan.app/`，账号独立于小屋和个人学习站。

原生界面负责登录、注册、账号中心、修改密码、学习进度和开始学习。棋盘复用本仓在线网页。首次以 Bearer 请求 `/app`，服务器换取同源 HttpOnly cookie，并以 303 跳转 `/?native=1`。安装包不包含题库、教材、家庭数据或凭据。

本次原生配置为 iOS / iPadOS 1.0.1（build 2）、Android 1.0.2（versionCode 3）。

## Install

- **Android 7.0+（ARM64）**　用手机[下载最新版 APK](https://github.com/geekhuashan/go-coach/releases/latest/download/go-coach-arm64.apk)，点开 `go-coach-arm64.apk` 安装。已有同签名版本时直接选择更新，保留原应用和数据。若提示签名冲突，请先核对[发布页](https://github.com/geekhuashan/go-coach/releases/latest)的签名指纹，勿直接卸载。
- **iPhone / iPad**　用 Safari 打开[网页版](https://go.huashan.app/)，可从分享菜单添加到主屏幕。需要原生 App 时，按下方构建说明使用 Xcode 自行签名安装。

On Android 7.0+ (ARM64), open the APK to install or update a build signed with the same key. On iPhone or iPad, open [Go Coach](https://go.huashan.app/) in Safari and choose **Share → Add to Home Screen**. Native iOS builds require signing in Xcode. Sign in with the same Go Coach account to sync practice progress across devices.

### Android 更新 · Updates

- **1.0.0 首次升级**　重新进入棋盘，点「菜单 → 检查更新 → 复制下载地址」，用手机浏览器打开 [go.huashan.app/android](https://go.huashan.app/android)。下载后点开 APK，选择「更新」。不要卸载旧版。
- **1.0.1 及以上**　在「账号 → 检查更新」或棋盘「菜单 → 检查更新」查看结果。未登录时也可从登录页底部检查。发现新版后点「下载更新」，在浏览器中下载并确认安装。在线棋盘的样式和题目更新只需重新进入棋盘。

For the first upgrade from 1.0.0, open the [Android download](https://go.huashan.app/android) in your browser. Starting with 1.0.1, choose **账号 → 检查更新** (Account → Check for updates) or **菜单 → 检查更新** on the board. Tap **下载更新** to download the APK, then open it and confirm the update.

## 本机陪练

进入在线棋盘后，打开「菜单 → 专项练习」，选择「征吃挑战」或「错手重练」。自由摆棋和本机练习对局提供逐手战术提示。收藏操作只同步选中的单个练习局面、执子、落点和复习进度，不上传整盘试摆。断网补传仅在当前页面内有效，离开棋盘前请确认同步完成。详见[练习方法](../README.md#从实战中练一手)。

普通账号可在「接着学习 / 开始学习 → 自由摆棋」选择 9 路或 19 路、执黑或执白。默认使用「轻量陪练」，也可选「真人风格」，从轻松、入门、基础、进阶、挑战和高手六档中选择，点「开启真人陪练」。执黑先下一手，执白由电脑先走。换风格或档位前先暂停。点「本机深度分析」可查看最多三个候选点、当前执棋方的胜率、预计目差和推荐变化，电脑应手期间需等待。

iPhone、iPad 的 WKWebView 与 Android WebView 复用网页的 Web Worker 和 WebAssembly，陪练与深度分析仅使用当前设备算力。首次轻量应手或分析下载约 12 MB 的引擎与 b10 模型；真人风格首次下载约 98 MB 模型，另需引擎，停手复核可能再加载 b10，建议使用 Wi-Fi。只选择风格不立即下载。模型不随安装包分发，非持久网页会话可能需要重新下载。设备不支持、下载或计算失败时保留棋盘并提示重试，可悔棋或手动摆棋，所有账号的本机功能均不回退 VPS、容器或其他云端引擎。普通账号的试摆和分析结果不上传、不保存、不计分，做题进度仍按账号同步。登录、同步和模型分发仍需网络服务。详见[运行和验证说明](../docs/LOCAL_KATAGO.md)。

家庭等授权档案可在「自由下棋 → 新开一局 → 和电脑下」保存「仅本机 · 练习」棋局并跨设备续下，整局不计分，本机失败也不回退云端。需计分时须在开局前显式选择独立的「云端 · 计分」。原有云端局沿用原设置，普通账号不因此获得云端权限。进行中的云端计分局和双人局不提供本机深度分析。

App 复用在线棋盘，网页功能更新通过重新进入棋盘获取。模型由网页按需下载。发布后仍需分别验收各端实际入口。轻量陪练的 9 路和 19 路分别测速，按设备实际速度使用节能、标准、增强或高性能档。四档计算量与六档真人棋风独立，不能降低 HumanSL 模型本身的内存占用。测速结果仅保留在当前网页。当前 iOS / iPadOS 包最低 16.4，Android APK 最低 API 24（Android 7.0），仅包含 `arm64-v8a`。安装后仍需系统 WebView 支持所需能力。详见[设备要求与分级规则](../docs/LOCAL_KATAGO.md#自动性能分级)。

## 棋盘顶栏

iOS / iPadOS 1.0.1 和 Android 1.0.2 起，App 在 WebView 的 UA 中附加 `GoCoachToolbar/1`。平板将「学习首页」「账号」与做题工具放在同一行，窄屏按可用宽度排布。网页确认两个按钮均可点按后发送 `board-toolbar-ready`。原生层仅接受同源棋盘根路径发来的顶栏消息。点「学习首页」返回并刷新进度，点「账号」进入账号中心。加载、重连或网页未就绪时由原生顶栏提供导航。

iOS 版本变更时，先运行 `CI=1 EXPO_NO_TELEMETRY=1 npx expo prebuild --platform ios --no-install` 同步生成工程，再按下方流程签名。Android 构建脚本会检查版本并同步工程。

## 运行与构建

在本目录执行：

```sh
npm ci
npm run assets:icons
npm run typecheck
npm test
npm start
```

`npm start` 只启动 Metro，供已准备好的本地原生开发包使用。本项目包含网页会话清理原生模块，不能直接用 Expo Go 运行；下述 Release 包内置 JavaScript，启动时不依赖 Metro。

Android 使用 OpenJDK 21 和 Android SDK，可通过 `JAVA_HOME` 和 `ANDROID_HOME` 指定工具链。iOS 使用完整 Xcode 和 CocoaPods。

```sh
npm run build:android
npm run build:ios
```

- Android：生成 arm64 签名 Release APK，默认输出 `.private/releases/go-coach-<version>-<versionCode>-arm64.apk`；首次生成本 App 独有的持久化 `.private/android-keystore/`。口令通过环境变量传给工具，不打印到日志，不写进工程或 APK。
  发布前更新 `app.json` 的 `expo.android.version` 并递增 `versionCode`。构建脚本同步原生版本，重映射用户目录并检查 APK 版本、签名及包内容。沿用原签名，将 `go-coach-arm64.apk` 和校验值发布到 GitHub Releases 并标为 Latest。先验证下载，再部署同一提交的 Worker。`/api/android-release` 只返回这两个版本字段，`/android` 固定跳转至最新安装包。
- iOS：生成含内置 `main.jsbundle` 的通用 iPhone/iPad Release `.app`，位于 `.private/ios-device/Build/Products/Release-iphoneos/`。当前命令明确禁用签名，不读取 Apple ID、证书或描述文件，不安装设备。该产物完成编译，但签名分发需后续单独操作。
- 可选模拟器 Release 编译：`npm run build:ios -- --simulator`，输出 `.private/ios-simulator/`，同样不安装。
- 构建前由 Expo prebuild 和 config plugin 生成 `ios/`、`android/`，不提交生成工程。iOS UTF-8 补丁兼容中文路径及本机 Ruby / CocoaPods；Android Release 必须使用独立签名配置，不回退到调试证书。
- 原生模块依赖或 plugin 变化后，先运行 `CI=1 EXPO_NO_TELEMETRY=1 npx expo prebuild --no-install`，再重新构建。构建脚本不会自动清理已有工程。

执行 `npm run prepare:ios` 生成工程后，运行 `bash scripts/sign-ios.sh` 使用 Xcode 自动签名并校验真机包。若本机有多个团队，需在环境中指定 `DEVELOPMENT_TEAM`。仅在设置 `IOS_DEVICE_UDID` 时安装到该设备。构建日志和产物在 `.private/`。签名私钥与口令文件应另行安全备份，不能进入公共仓库。

应用图标沿用本仓 `static/favicon.svg` 的木色棋盘与黑白双子品牌，维护副本为 `assets/icon.svg`。`npm run assets:icons` 可重新生成 1024 像素的无透明 iOS 图标与留有安全边距的 Android adaptive 前景；生成 PNG 是应用必需资源，与矢量源一同维护。`expo-splash-screen` 使用同一品牌图作为启动图。图标或启动图配置变化后运行 prebuild 再构建。

## 账号与接口

| 操作 | 请求 | 客户端行为 |
| --- | --- | --- |
| 登录 / 注册 | `POST /api/account/login` 或 `/api/account/register`，JSON `{username,password}`，带 `X-Go-Client: mobile` | 接受 `{token,username}`，令牌存本 App 的 SecureStore |
| 恢复账号 | `GET /api/account/me`，Bearer | 取得 `{username}` 后才进入学习首页，过期清除会话 |
| 学习进度 | `GET /api/state`，Bearer | 显示 `practice_progress`、`lesson`、`learning`，返回首页、切回前台和下拉时刷新 |
| 修改密码 | `POST /api/account/password`，Bearer，JSON `{password,newPassword}` | 保持当前令牌，提示其他设备需重登；当前密码错误时先验证会话，不误退当前账号 |
| 退出 | `POST /api/account/logout`，Bearer | 先卸载棋盘与原生账号页，再清除本机令牌、进度和网页会话 |
| 打开棋盘 | 首次 `GET /app` 带 Bearer | 接受同源 303 到 `/?native=1`；后续依靠 cookie，不向网页 JavaScript 注入令牌 |
| 网页退出 | `window.ReactNativeWebView.postMessage('logout')` | 仅接受来自独立站同源页面的消息，进入相同退出流程；兼容 JSON `{type:"logout"}` |

账号名为 2–24 位汉字、英数字、`_`、`-`，密码为 10–128 个字符。密码只保留在当前表单内存，开始请求后清空；不会写进日志、安全存储、URL 或 bundle。原生 API 使用 Bearer，忽略环境 cookie，并拒绝重定向。WebView 阻止跨源、文件与脚本 URL 导航，不自动打开外部窗口。

WebView 允许独立站全部同源路径，包含 `/?native=1`、脚本、样式、题库及视频。仅 `/app` 和根文档的 401/403 触发过期退出；文档连接失败提供重连，其他资源的 401/403/404/5xx 不触发退出。

`modules/go-coach-browser/` 是本地原生会话清理模块：iOS 清理本 App 的默认 WebKit 数据与原生 HTTP cookie/cache，棋盘使用非持久 WebView；Android 清理 cookie、WebStorage、缓存和历史。清理等待 React 卸载棋盘后才执行。令牌使用设备专属、解锁后可访问的 Keychain / Android Keystore 存储。Android 禁用应用备份。

退出立即从界面和内存丢弃原账号，迟到的进度响应不能覆盖新账号。安全存储或网页会话清理失败时阻止重新登录，提供重试。断网退出仍清除本机；服务端撤销未确认会明确提示。启动时无法验证令牌则停在恢复页，不能打开旧账号的棋盘。

## 验证与边界

`npm test` 使用公开契约及隔离假数据，不接触生产账号。覆盖校验边界、客户端头、Bearer、改密、初次棋盘 URL、同源 303 目标、资源错误不误退出、网页退出消息、恢复过期、断网退出、安全存储失败、旧账号迟到响应、恢复失败后撤销令牌和清理失败后阻止登录。顶栏单测覆盖双端 UA、根路径消息权限、加载与就绪顺序、重复就绪、网页重置、错误后备及重连时丢弃旧实例事件。

Android 构建执行 `apksigner verify`；两端构建均执行 `scripts/audit-package.cjs`，检查产物没有签名私钥、口令文件、私有配置和测试凭据，确认内置生产 JS bundle。`.private/`、生成工程和依赖均由仓库 `.gitignore` 排除。

安装验收使用隔离测试账号。检查登录后打开棋盘、网页和 App 双向续练、切回前台、改密、退出换号及断网恢复。第三方课程仅在点播时嵌入 B 站官方播放器，限制在子框架内。顶层页面只允许围棋服务。验证关闭播放器后不再播放，退出后下一位棋手无法查看上一个人的进度。
