# 独立围棋服务

云端使用 Cloudflare Workers 静态资源、Worker API 和 D1。普通账号的 [KataGo 陪练](LOCAL_KATAGO.md)在用户设备上运行。只有授权扩展档案的云端落子与分析才使用 Cloudflare Containers 和后备 VPS。网页与学习数据不依赖 Mac 开机。

## 部署

需要 Node.js、Cloudflare 账户、D1 和账户内的域名。执行 `npm ci` 后使用 `npx wrangler login` 登录。复制并调整仓库 `wrangler.jsonc` 的 account_id、数据库 ID 和域名，不要覆盖其他项目资源。

1. `npx wrangler d1 create go-coach`，把返回的数据库 ID 写入配置。
2. `npm run db:remote` 应用数据库表结构。
3. 设置至少 32 字符的随机 `SESSION_SECRET`，已有站点保留原密钥，以便读取加密配置。`cloud/entry.mjs` 只向公网暴露独立账号服务。不要将 `cloud/worker.mjs` 直接绑定到公开域名。`run_worker_first` 需要覆盖私有视频目录和 API。
4. 仓库的完整部署配置包含授权档案的云端 KataGo，使用 `wrangler.jsonc` 里的 `containers` 和 `ENGINE` 绑定，需要 Workers 付费版，镜像准备见“可复现的计算服务配置”。VPS 后备另设 secrets `ENGINE_URL` 和 `ENGINE_TOKEN`，分别填写 HTTPS 服务地址和 VPS 桥接服务的私有令牌。公共账号的本机推理不依赖这些绑定。
5. `npm run deploy`，若引擎镜像未变可用 `npx wrangler deploy --containers-rollout none`。验证匿名请求学习 API 返回 401，两个独立账号的作答、历史和会话互不影响。

### 已有档案接续

全新部署直接开放注册即可。每次注册使用独立随机空间和档案 ID，不接受外部指定档案。旧站如有 `home` 下的 `parent` 与 `child`，管理员需在开放注册前核对两份档案的归属，并在可信设备运行 `node scripts/prepare-accounts.mjs <账号一> <账号二>`。命令只在已忽略的 `.local/account-setup/` 生成一次初始登录信息与绑定 SQL。保护好该目录，将密码只交给对应本人。

确认目标 DB 后执行 `npx wrangler d1 execute DB --remote --file=.local/account-setup/bind.sql`。该语句只插入账号映射和加盐密码摘要。缺少档案、重名或重复绑定都会失败。核对登录后的题目、历史、积分及双人对局，再停用旧入口。网页使用仅限本站的 HttpOnly Cookie，原生端用安全存储的随机令牌访问同一会话。退出撤销本次会话，改密撤销其他会话。

已有生产站点更新时，从隔离发布目录构建，并记录来源文件清单、SHA-256 和线上版本。旧临时发布目录可能早于主仓库已上线功能，不能仅凭目录名或 Git HEAD 判断它是完整基线；要核对现网静态资源及最近验证记录，并保留横屏布局、异步换题、棋型回看、视频目录和题型兼容。发布前运行该目录的 Cloud 测试及已导入题型回放；发布后回读静态资源，并核对 D1 题库、棋盘、练习记录和 XP 不变。书题原件和题库中间数据不复制进发布树。

可选的「听老师说」使用 Worker secret `MINIMAX_API_KEY` 调用 MiniMax 同步语音接口。配置后家庭档案可用，独立账号如需单独开通，可将服务端分配的档案 ID 写入 secret `TEACHER_VOICE_PROFILES`，多个 ID 用英文逗号分隔。此项只授予语音权限。客户端按会话的 `teacher_voice` 字段启用，点开才按句合成。服务端校验会话和档案，每个档案从同一 IP 每 10 分钟最多请求 120 次。语音服务异常时可重试，文字和棋盘仍可用。

本地云端开发：私有 `.dev.vars` 中设置同名 secrets，运行 `npm run db:local` 和 `npm run dev:cloud`。该文件已被 Git 忽略。实际部署前应在隔离数据上验收，避免向家庭生产库写测试成绩。

## 数据与登录

更新前先检查待执行的 D1 迁移。`0007_practice_cards.sql` 新建专项练习收藏表，不改动原有学习记录。`/api/account/drills` 只读写登录者自己的收藏，按空间和档案隔离，以局面和执棋颜色去重。复习与移除需匹配当前版本，旧设备收到 409 时刷新收藏。收藏限 40 题，不用于积分或等级。漏提识别、题目生成、演示和判题均在客户端完成。只有用户选择收藏才提交单个练习快照，收藏后的复习状态随账号同步。

网页、iPhone、iPad 和 Android 使用同一账号服务。会话有效期 30 天，数据库只保留令牌摘要。服务端从会话取得档案和空间，共享设备换人需退出后重新登录。旧登录 Cookie、档案选择和来自其他站点的身份声明均无效。练习、成长、笔记和历史按当前档案读取，对局只允许参与者访问。网页接口和媒体不进离线缓存。

普通账号只加载共享的内置题库。在「自由摆棋」可使用轻量陪练、六档真人风格和本机深度分析，网页、iPhone、iPad 与 Android 共用在线棋盘和本机引擎。试摆与分析结果不上传、不保存、不计分，做题进度仍按账号同步。服务端拦截普通账号的云端分析、AI 应手和模型讲解，同时移除容器绑定与 VPS 凭据；所有在线账号均不能调用云端摆棋接口 `/api/sandbox-move`。本机下载或计算失败时保留棋盘并提示重试，不回退云端，详见[本机 KataGo](LOCAL_KATAGO.md)。普通账号的前台定时检查间隔为 60 至 70 秒，切回前台立即检查。并发提交按档案和版本校验，冲突后刷新。

Wrangler 构建时执行 `npm run build:katago`，将校验过的引擎、权重及许可写入 `static/katago-v1/`。仅 `/katago-v1/*` 直接由静态资源服务返回，`static/_headers` 限制该目录的 Worker 联网。其他路径保持账号服务优先，尤其是 `/api/*` 和 `/teaching-videos.json`。引擎二进制或权重变化需同步升级目录名、资源引用、校验值、构建与缓存版本。仅修改兼容的 Worker 适配器时，在 `static/local-katago.js` 更新 Worker 的 `?v=`，同步更新页面脚本版本和 Service Worker 缓存名，保留已校验的模型缓存。发布后核对带版本号的 SIMD 和兼容版脚本摘要。

### 视频与用量

普通账号的 `/api/video-courses` 保留第三方课程出处，点击后嵌入[哔哩哔哩官方播放器](https://player.bilibili.com/)，不分发第三方 MP4。原站可能限制播放。旧档案可访问完整目录与已有私有视频。所有直读媒体都要登录，不公开 R2 桶。

普通账号仅可从本站播放两条指定的原创动画。`0006_video_usage.sql` 为每个观看者和总量各保留一行计数。按北京时间自然日计算，`VIDEO_ACCOUNT_MIB` 默认 64，`VIDEO_TOTAL_MIB` 默认 32768，任一为 0 即暂停普通账号的本站视频。每天每人 400 次、合计 200000 次有效媒体请求。HEAD 计次数，GET 在读取媒体前按整段或 Range 长度预留字节，中断不退款。两级额度同时更新，超额返回 429，答题和外链课程仍可用。

上述限额只覆盖普通账号的原创媒体，不限制模型分发。轻量陪练或深度分析首次约 12 MB；真人风格模型首次约 98 MB，另计引擎与可能用于停手复核的 b10。选择风格不立即下载，轮到电脑或主动分析时才按需加载，缓存失效或 App 非持久会话可能重复下载。注册、登录、同步、数据库、私有课程、模型分发和家庭云端引擎仍分别消耗资源，设备推理不等于整站零费用。面向大规模访客可分享免登录静态入门版。放大注册范围前用隔离库测试登录、答题、同步的峰值延迟和错误率，并核对实际账单与可用预算。

D1 按学习者、对局、作答、掌握证据、想法和讲解分别保存。原始书题照片仍在 Mac，上传的是人工核对并经过规则验证的题目结构。原始个人资料、模型 API Key 不进入静态文件。

数据库位置决定每步棋的等待：一次落子或应手要串行查询 D1 十余次，Worker 与数据库跨洋时每次多一两百毫秒。2026-10-19 起生产库为美西 `go-coach-wnam`，与家庭网关 Worker 的就近部署位置、学习服务 D1、R2 和两条 KataGo 隧道（均接入洛杉矶）同区；原亚太库 `go-coach` 在新库承接真实写入、确认稳定后，于同日按所有者决定删除；迁移前的整库导出只留在本地私密备份。迁移用整库导出导入，超过 D1 单句 100KB 的对局行改用参数写入，新旧两库导出逐字节一致；证据在 `.local/d1-wnam-migration-20261019/`。新建库时用 `--location wnam`，迁移脚本按绑定名 `DB` 调用。

云端 LLM 密钥通过 `SESSION_SECRET` 派生的 AES-GCM 密钥加密保存；会话密钥变更会使旧 LLM 密钥无法解密，应先安排重新配置。不要把单纯的会话密钥轮换当成无状态操作。

## Mac 整理题目与迁移学习档案

`python3 scripts/publish_lesson.py --help` 查看题目校验和发布参数。默认只校验；确认题目后使用 `--reviewed` 发布，密码由私有文件读取。`--dry-run` 不联网。

`python3 scripts/import_local_progress.py --help` 查看本地档案迁移参数。默认 dry-run；`--apply` 才写入。迁移保留本地原文件，剔除模型密钥与照片等非学习数据，拒绝覆盖已经使用的云端家庭库。迁移完成后要回读角色与记录数量。

## 所有账号的本机引擎

普通账号进入「自由摆棋」，默认 b10 轻量陪练；切换到「真人风格」后手选六档之一并开启陪练，换档前先暂停。点「本机深度分析」以 b10 查看最多三个候选和推荐变化，电脑应手期间需等待。两项功能只在设备的 Worker 中计算，失败停留当前棋盘，不发送云端求解请求。六档真人棋风与轻量模型的四档自动性能分级互相独立。

家庭等授权档案新建「仅本机 · 练习」时网页发送 `local_first: true`。玩家落子先保存，再由设备提交 `ai_move`、`local_match_id`、`local_style: "human"`、`local_move` 和当前 `revision`。服务端校验账号、棋局、版本、轮次和合法性；桥接入口拒绝此类棋局的云端推理，`reply:true` 也不会触发云端合并应手，数子不请求云端判死。失败保留棋局并提示重试或悔棋。客户端提供落点的棋局全程不计分，旧云端局和云端计分局拒绝客户端代下。家庭要计分需在开局前显式选择独立的「云端 · 计分」，本机失败不会自动切换。参见[使用和设备要求](LOCAL_KATAGO.md)。

使用 Node.js 22 或更新版本。将下文指定 SHA-256 的官方 HumanSL 文件放在 `.local/cloudflare-engine/human.bin.gz`，执行 `npm run build:katago`。[构建脚本](../scripts/build-human.mjs)复用下文模型许可，将 9 路、19 路各六档的元数据编码结果预先加到首层卷积的棋盘掩码通道，生成十二份小文件和五个共用主体分片。`static/human-v1/` 不进 Git。全新环境缺少原始模型时跳过可选构建。原始文件被移走但旧分片仍在时会停止构建，避免发布过期模型。

`/human-v1/` 必须经过账号服务，不能加入公开静态例外。匿名请求应为 401，所有已登录账号均可读取已部署的模型清单、许可和白名单分片，响应为 `private, no-store`。清单内含许可和分片摘要，客户端仍可按摘要在 Cache Storage 复用通用分片。客户端校验 SHA-256 后在内存拼装模型，在 Worker 内按单次策略分布抽样，停手由 b10 复核。和云端使用同一组棋力档位，因对称平均和随机抽样方式不同，不保证逐手相同。模型下载权限不授予云端计算权限。

## KataGo 云端服务

以下云端通道仅供授权档案显式选择的云端计分局、原有云端局及正式题目的复核和续弈等既有功能使用。在线账号的摆棋、本机真人陪练和本机深度分析均不以这些通道作后备。独立 Python 本地版的摆棋继续使用自己的引擎配置，不经公共账号服务。

KataGo 主力跑在 Cloudflare Containers：`cloud/engine-container.mjs` 的 Durable Object `KataGoContainer`（绑定 `ENGINE`）按需启动一个容器（2 vCPU、6 GiB 内存，b10 分析模型和 HumanSL 陪练模型，与 VPS 使用相同文件）。容器没有公网端口、不能主动连外网，只有这个 Durable Object 能访问；桥接令牌由它第一次启动时随机生成、存在自己的存储里，启动容器时作为环境变量传进去，不需要另设 secret。最后一次请求后闲置 10 分钟自动停机，CPU 按实际用量计费（需要 Workers 付费版）。RackNerd VPS 上的 b10 通道（`ENGINE_URL`、`ENGINE_TOKEN`）作后备。

- 实战 `/move` 和显式 `/review` 先问 Cloudflare。容器休眠或模型尚未载入时立即回答“预热中”，后台唤醒并尝试 VPS。本档人机应手的 Cloudflare 预算为 10 秒，VPS 为 12 秒；若刚遇到容器预热且 VPS 也失败，再对已唤醒的 Cloudflare 尝试一次，预算 15 秒。网页落子与应手等待为 48 秒，覆盖这些有界尝试和网络往返。普通练习应手仍使用 Cloudflare 8 秒、VPS 6 秒，显式复核为 Cloudflare 10 秒、VPS 8 秒。配置由 `ENGINE_CONTAINER_TIMEOUT_MS`、`ENGINE_FALLBACK_TIMEOUT_MS` 调整，并受各路径上限约束。成对比较的 128 visits／每点 3 秒预算、最少 24 visits 证据门槛保持，结果注明实际后端。模型意见不计对错或通关。
- `/analyze` 允许等 Cloudflare 冷启动，最多 15 秒；失败或正忙再试 VPS，最多 15 秒。
- 人机匹配对局的每一手均从 HumanSL 的本档真人落子概率中抽取，Cloudflare 与 VPS 使用同一档位。某通道缺少 HumanSL 或返回无效分布时，该通道明确失败，再尝试后备通道。两端均失败时保存玩家已下的一手并提示重试。
- 自由对局数子通过同一接口传入 `scoring: true`，只发送当前盘面、大小、轮次和版本。KataGo 分别试黑先和白先。整块每颗子在两次预测中归对手的强度均达到 0.95 才标死，归己方均达到 0.8 才直接按活棋显示，其余标问号。归属预测只用来建议死活，最终按棋盘和核对后的死子重新计算面积。更新这一接口时需同步部署容器镜像与后备桥接程序。

两条通道都忙或超时时明确失败，不无限排队；引擎自身最多等待计算锁 2 秒，单次普通查询最多等待 8 秒，HumanSL 查询最多等待 10 秒，触发终局确认时另给 5 秒。下一次请求仍先试 Cloudflare，不形成永久降级。页面标记实际使用的后端；两端都只计算棋盘，最终落子仍由云端 revision 校验后写入一次。

桥接进程 `engine_bridge.py` 的 `/health`、`/warm`、`/analyze`、`/move`、`/review` 都要 Bearer Token，网络调用不传学习者姓名或家庭密码。VPS 上它只监听回环地址，由 Cloudflare Tunnel 转发；容器里用 `--host 0.0.0.0 --token-env GO_COACH_ENGINE_TOKEN`。

```sh
python3 engine_bridge.py --port 8874 --token-file /absolute/private/engine-token
```

引擎路径通过 `GO_COACH_KATAGO`、`GO_COACH_MODEL` 指定，HumanSL 模型通过 `GO_COACH_HUMAN_MODEL` 指定，默认寻找常规模型所在目录的 `human.bin.gz`。只开放带鉴权的桥接入口；不要把本地 Python 完整学习接口直接暴露到公网。CPU 服务器需根据实测选择模型与并发限制，不应把能启动等同于落子速度合适。

## 手机与平板

在 HTTPS 页面登录后，可通过浏览器的“添加到主屏幕”安装。触屏点击先预览，再确认落子；棋局或角色变化会取消旧预览。PWA 仅缓存公开静态资源，离线时不能提交对局或练习记录，也不会排队重放旧动作。 带 `?v=` 版本号的静态文件经家庭网关允许浏览器私有缓存一年；改动 static 下被引用的文件必须同时升级引用处的 `?v=`，再运行 `npm run assets:versions` 更新 `cloud/tests/asset-versions.json`。Cloud 测试会拦下内容变了却没升版本的改动，更新命令也不会替它改记录。

棋盘状态读取约 10–12 秒超时，普通棋盘动作 15 秒，云端落子与 AI 应手 48 秒（覆盖匹配应手的两通道尝试、冷启动重试及网络往返），显式复核 30 秒。云端局网页落子带 `reply:true`：若下一手轮到电脑，Worker 在同一次请求里请求实战 `/move`，两手一起提交，revision 只加 1，省掉一次网页往返；等待期间先半透明显示学习者的棋子。引擎失败时仍保存学习者这一手并返回 `ai_error`，网页显示重试按钮，不自动重发。不带该字段的旧页面仍按落子、`ai_move` 两次请求。本机练习局不合并云端应手，公共自由摆棋不提交棋步。暂时断线、响应不完整或 5xx 后，网页会主动读取最新 revision；第一次仍失败时约 2 秒后再同步一次。Safari 从后台或锁屏恢复时立即同步，不再等待下一轮定时请求。单次失败显示“网络波动，正在重连”，连续失败或系统明确离线才显示连接中断。保存棋谱的棋步始终通过 revision/CAS 落库；响应丢失后先对账，不离线排队，不盲目重放。

## 等级口径

练习等级按独立完成的不同题目积累经验；重复刷同一道题、用过提示的完成不应增加独立掌握证据。对局胜率只使用已明确记录结果的对局，未定胜负单列；双人结果需双方确认，认输需要明确操作。实力分是站内暂定评分，按棋盘尺寸区分，不宣称对应正式段位，也不根据未校准的 KataGo 胜率推算段位。

第三方题库许可和未激活题目的原因见 [第三方数据说明](THIRD_PARTY_DATA.md)。

## 可复现的计算服务配置

Cloudflare 容器镜像由 `deploy/cloudflare/Dockerfile` 构建，构建目录是仓库根；`Dockerfile.dockerignore` 只放进桥接代码、`deploy/cloudflare/analysis.cfg` 和 `.local/cloudflare-engine/` 里的 KataGo 与模型（这些大文件不进 Git），并携带 `deploy/cloudflare/human-license.txt`。部署前把官方 AppImage 解包出的 `squashfs-root/`、b10 模型 `model-b10.bin.gz` 和 HumanSL 模型 `human.bin.gz` 放进 `.local/cloudflare-engine/`，按下文核对 SHA-256，启动本机 Docker（OrbStack），再 `npx wrangler deploy`：wrangler 会构建 linux/amd64 镜像并推到 Cloudflare 的镜像仓库。用隔离目录发布时，这个目录也要一起复制过去。首次部署后容器要几分钟才能就绪，期间由 VPS 应手。更新人机匹配协议时，两端桥接代码和模型均需先准备完整，再更新 Worker。镜像内的 `GO_COACH_HUMAN_MODEL` 指向 `/app/human.bin.gz`，VPS 的对应环境变量指向本地 HumanSL 文件；传输后在两端重新核对摘要。

`deploy/go-coach-engine.service` 和 `deploy/go-coach-tunnel.service` 用 systemd 运行 VPS 后备通道。Linux 官方 Eigen AVX2 二进制是 AppImage，先用 `--appimage-extract` 解包，再运行 `squashfs-root/AppRun`，使非特权服务不依赖 FUSE 挂载。VPS 服务启用 systemd 开机启动，双模型服务的 `MemoryMax` 为 `896M`；服务重启验证与整机重启验证应分开记录。

fnOS 深度通道已于 2026-11-07 停用：Worker 不再读取 `ENGINE_PRIMARY_*`，这两个 secret 已于 2026-11-08 删除，fnOS 上的两个容器已停止，`compose-fnos.yaml` 和对应配置从仓库删除（见 Git 历史）。

## 当前计算模型的来源

- HumanSL 陪练模型为官方 `b18c384nbt-humanv0.bin.gz`，部署为 `human.bin.gz`，SHA-256 `637746e44f0efe00ad1245a50aa9bbf0716efe364c43965ead97bd6835d84ab5`。分别从官方 [GitHub v1.15.0 发布](https://github.com/lightvector/KataGo/releases/tag/v1.15.0) 和 [KataGo 额外网络页](https://katagotraining.org/extra_networks/) 下载后，两个文件摘要一致。该旧 GitHub 资产没有公开 digest 字段，此处记录的是双官方来源下载的一致性校验。模型遵循 [KataGo Neural Network License](https://katagotraining.org/network_license/)，允许使用、修改和分发，分发需保留版权和授权文字，副本在 `deploy/cloudflare/human-license.txt`。
- Cloudflare 主力与 VPS 后备通道（同一文件）：`g170e-b10c128-s1141046784-d204142634.bin.gz`，SHA-256 `1a8e05a4ea3fca20dab79410cbb566c760767fcdd2fa0b701cfe259a84cc8b04`，取自 [Pachi 保存的 KataGo 模型发布](https://github.com/pasky/pachi/releases/tag/katago_models)。该哈希用于校验本次下载与传输一致，不冒称发布方签名。
- 两端使用 [KataGo v1.18.1 官方 Eigen AVX2 发布](https://github.com/lightvector/KataGo/releases/tag/v1.18.1)，压缩包 SHA-256 `33e79780dbe3bf6ee859e16f64952cdfc90f7210c8f71ad978ffcba85ad20d79`，已比对 GitHub 资产摘要。

原 fnOS 通道用的 b18（`kata1-b18c384nbt-s9996604416-d4316597426.bin.gz`）在 Cloudflare 2 vCPU 上实测 3 秒只搜 10–13 步，复核每点 9–14 步，低于 24 步证据门槛，所以 Cloudflare 也用 b10。两端继续使用相同 b10 进行分析，并使用相同 HumanSL 模型和档位产生陪练落点。性能测试与有限盘数抽查只能验证运行和初步趋势，段级仍需真实对局校准。


## 六档 HumanSL 陪练

普通账号在自由摆棋中可手选下表六档，不要求达到对应对战分。授权档案的正式人机局按各棋盘尺寸的对战分在开局确定档位，进行中的棋局保留已选对手。本机练习局不计分，显式选择的云端计分局按既有门槛匹配。

| 档位 | 玩家对战分 | 对手名称 | HumanSL 配置 |
| --- | --- | --- | --- |
| 1 | 100–479 | 轻松陪练 | `rank_20k` |
| 2 | 480–539 | 入门陪练 | `rank_17k` |
| 3 | 540–649 | 基础对手 | `rank_14k` |
| 4 | 650–799 | 进阶对手 | `rank_10k` |
| 5 | 800–999 | 挑战对手 | `rank_6k` |
| 6 | 1000–1200 | 高手陪练 | `rank_2k` |

以下参数描述云端匹配引擎，本机实现见上文。云端引擎用常规 b10 和 `-human-model human.bin.gz` 一起启动。每次匹配应手携带服务端保存的 `opponent_level` 与 `opponent_seed`，查询启用 `includePolicy`，设置本档 `humanSLProfile`、`ignorePreRootHistory=false` 和 8 个对称平均。按返回的 `humanPolicy` 全温度抽样，跳过禁着点，并由服务端规则再次验证落点。种子结合本局、棋盘与棋谱，让重试保持同一抽样规则。模型输出的微小浮点差异仍可能影响极少数临界选择。

平常以 1 visit 取得本档概率和 8 个对称平均。玩家刚停手，或 HumanSL／常规模型的原始概率首选为 `pass` 时，再由常规 b10 以最多 64 visits、3 秒预算确认是否停手。只有确认搜索的首选为 `pass` 时才停手，其余落子均使用 HumanSL 分布并排除 `pass`。这沿用官方以常规模型核对停手的思路，同时减少每步等待。讲解分析、数子、练习题应手和走法复核继续使用各自的原有分析参数。配置依据见 [官方 Human SL 指南](https://github.com/lightvector/KataGo/blob/master/docs/Analysis_Engine.md#human-sl-analysis-guide)。

HumanSL 含有不同尺寸的真人棋谱，9 路可以运行，小棋盘尤其强手训练数据较少。此处的 `rank_*` 是模型模仿档位，站内分数、称号和档位的对应仍属于产品匹配配置。最低模型档为 20k，初学者仍可能需要根据真实对局反馈继续校准匹配。棋盘适用范围依据见 [维护者对 9/13 路的说明](https://github.com/lightvector/KataGo/issues/1020)。


## 题库版本与轻量同步

`0003_catalog_sync.sql`新增派生题库摘要/版本和讲解版本，原lessons及成绩行不重写。触发器覆盖题目INSERT/UPDATE/DELETE、同长度改题、跨家庭迁移及讲解/辅助记录变化。无变化的GET /api/sync只读版本，返回家族revision、实际profile、题库与讲解版本；旧schema回退完整读取，缺表不伪装无变化。完整题目按ID加载，活动棋盘仍使用保存时的题目快照。

先执行并核验增量迁移，再发布新版；若回滚应用，保留新增派生表/触发器即可，不恢复覆盖用户成绩。通过d1 execute --file手动执行迁移后，应仅在实际成功并回读后登记d1_migrations，避免未来重复回填。

AI讲解POST必须明确trigger=manual；旧缓存页面的自动请求在读取棋盘/调用模型前拒绝。前端后台仅轻同步，失败退避；未确认的写操作先对账，不自动重发。私有API仍不缓存到Service Worker。
