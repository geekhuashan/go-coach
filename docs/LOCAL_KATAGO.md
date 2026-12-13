# 公共账号的本机 KataGo

打开[围棋练习室](https://go.huashan.app/)，用普通账号登录。进入「自由摆棋」，选棋盘大小和自己的颜色，点「开启本机陪练」。你执黑时在棋盘点一个空位，你执白时电脑先走。点已有棋子可数气，点「退一步」可撤回自己和电脑的应手。需要独自摆棋时点「暂停本机陪练」。

## 支持范围

| 入口 | 引擎运行位置 | 验证结果（2026 年 12 月 13 日） |
| --- | --- | --- |
| 桌面及手机网页、PWA | 浏览器的独立 Worker | Chrome 窄屏实测 9 路执黑、19 路执白、断网续下、悔棋、复用模型。WebKit 实测 9 路应手。未单独验收安装到主屏幕的 PWA |
| iPhone、iPad | App 内的 WKWebView | iPhone 和 iPad 模拟器使用 1.0.0 (1) 在线棋盘，黑 D4、白 F6。iPad 横竖屏切换保留棋局。iPhone、iPad 真机未验 |
| Android 手机、平板 | App 内的 Android WebView | Android 15 手机模拟器使用 1.0.0 (1)，黑 D4、白 F6。实体手机和平板未验 |
| 免登录试玩 | 无引擎 | 35 题用预设变化和本地规则，不下载模型 |
| 授权扩展档案 | 原有云端计算 | 本次保留原有入口，公共账号无法使用这些计算接口 |

本机陪练用于试下和看变化，按全盘选点。不会把试摆写入学习档案，不计积分、段位或胜负，不提供云端复盘、局部题判分或人类风格分档。切换题目、重选棋盘大小、退出摆棋或关闭页面会丢弃试摆。正式练习的答题记录继续按账号隔离和同步。

## 设备、流量与成本

| 操作 | 设备开销 | 站点开销 |
| --- | --- | --- |
| 登录、做题、查看进度 | 无需加载棋力模型 | 账号、题库、进度读取和写入使用 Workers 和 D1 |
| 本机首次应手 | 下载一个版本的引擎与一个 b10 模型，合计约 12 MB | 只从同源静态资源服务获取文件，无引擎推理请求 |
| 同一棋盘持续应手 | 用户设备消耗 CPU、内存和电量 | 每手 0 次云端推理。账号的定期同步独立运行 |
| 视频 | 按播放情况使用网络 | 第三方播放器走原站，本站原创媒体另有配额，见[云端部署](CLOUD.md) |

按 SIMD 版本未计传输压缩的文件大小估算，首次加载约 12.35 MB。如果一万人各冷启动一次，累计分发约 123.5 GB。每人重复下载三次，分发量约为三倍。这是文件流量估算，不能据此推断同时在线人数或整站账单。静态目录单独路由，计费规则见 [Cloudflare 静态资源计费](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)。登录、同步、存储、媒体以及授权档案的云端计算仍可能产生费用。

设备需要支持 Web Worker、WebAssembly 和 Web Crypto。支持 SIMD 时使用向量指令，其他设备选兼容版。采用单线程 CPU，无需 GPU 或多线程跨源隔离。每手目标 12 次访问，搜索时间参数 2 秒，首次还要下载文件、编译和初始化。低端设备可能较慢或被系统回收。暂停、退回或切到后台会停止本机陪练。60 秒内没有完成则保留棋盘，允许重试或手动摆棋。

浏览器允许时在 Cache Storage 复用已校验的引擎二进制和模型。App 的非持久会话、清理缓存、存储不足或换设备都会影响复用。已启动的引擎可在当前页面断网续下。首次打开、重新登录和账号校验需要网络。

## 数据与权限

- [棋盘](../static/app.js)按服务端返回的账号权限选择路径。公共账号只走[本机适配器](../static/local-katago.js)。失败不回退 VPS、Cloudflare 容器或其他 AI 服务。
- 适配器只把棋盘大小、初始棋子、手顺和执子颜色传给独立 [Worker](../scripts/katago-worker.js)。本机试摆不上传。Worker 的内容安全策略限制外部请求。缓存只放公共模型和引擎文件，不存账号、棋局、令牌或 API 返回值。
- [账号服务](../cloud/accounts.mjs)独立拒绝公共账号的云端计算请求。修改前端开关无法获得服务端引擎权限。切换账号、结束摆棋或悔棋会取消正在计算的请求并丢弃过期结果。

## 复现与验收

```sh
npm ci --ignore-scripts
npm run build:katago
node --test cloud/tests/local-katago.test.mjs cloud/tests/sandbox-ai.test.mjs cloud/tests/accounts.test.mjs
```

构建使用锁定的 [xiaokuihua-engine-go 1.0.0](https://www.npmjs.com/package/xiaokuihua-engine-go/v/1.0.0)，包含 [KataGo v1.15.3](https://github.com/lightvector/KataGo/tree/v1.15.3) 的 Eigen WebAssembly 移植和 g170e-b10c128-s1141046784-d204142634 网络。发布时由[构建脚本](../scripts/build-katago.mjs)校验 SHA-256，拼接单线程适配器并保留[引擎许可及修改说明](https://go.huashan.app/katago-v1/LICENSE.md)与[第三方声明](https://go.huashan.app/katago-v1/source/THIRD-PARTY-NOTICES.txt)。移植接口源文件在依赖包的 `source/mt/katago-kgapi.cpp`。部署入口见[云端说明](CLOUD.md)。

验收时使用隔离账号，打开网络面板。普通做题不请求 `/katago-v1/`。开启陪练并走到电脑回合，首次只取一个 `.js`、一个 `.wasm` 和 `go-net.data`。应手期间不应出现 `/api/analyze`、`/api/sandbox-move` 或用于 AI 的 `/api/action`。断网再下一手，确认电脑能回答。模拟模型加载失败、退出或换账号，确认不发生云端回退和跨局落子。
