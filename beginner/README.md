# 原创围棋入门互动版

[打开一手一懂](https://geekhuashan.github.io/go-coach/)，从数气与提子开始，再练连接、分断、双打吃、制造双打吃、征吃和制造征吃。每关 5 题。多手题由你执黑，白棋自动应手。点「提示下一步」看当前局面的落点和理由。

全部 35 题来自仓库公开的 `cloud/foundation*.mjs` 原创题，没有书题、第三方题库、视频、家庭档案或服务接口。复用 `cloud/game.mjs`、`cloud/rules.mjs` 等纯逻辑；不需要家庭密码、Python 棋局服务、Cloudflare、KataGo 或 API Key。走出示范分支时保留棋盘并提示重练，暂不判对错，也不会调用在线复核。

## 启动和单文件下载版

在仓库根目录执行（Node.js 22 或更高版本，沿用仓库锁定依赖）：

```sh
npm ci
npm run build:beginner
```

双击 `.local/beginner/一手一懂.html` 就能离线练习，不需要启动服务器。也可以直接分享这个文件。`main` 更新后，GitHub Actions 在干净环境中构建，只发布同一份入门 HTML 的网页和离线版。编译产物不提交到仓库。

浏览器本地预览（另需 Python 3）：

```sh
npm run dev:beginner
```

打开 <http://127.0.0.1:8770/>。此命令先构建，再只提供 `.local/beginner/` 的静态文件，不启动已有棋局服务。也可用任意静态服务器提供这个产物目录。GitHub 源码页本身不运行 HTML；克隆或下载仓库后用上述命令即可。维护入口是 `beginner/index.html`、`app.mjs`、`practice.mjs` 和 `build.cjs`，不是编译产物。开发时也可在仓库根用纯静态服务器打开 `/beginner/`，但单文件产物对浏览器的兼容性更好。

只在当前浏览器保存做对题号和当前题号，键名为 `beginner-go-local-v1`；重新打开会从当前题的初始棋盘开始。重练和跳题保留已完成题号。提示后做对也算完成，不提供独立作答评分或等级。不同浏览器、文件路径和静态站点的存储可能互不相通，浏览器禁止存储时会明确提示，本次仍可练习。

## 验证

```sh
npm run test:beginner
npm run build:beginner
python3 beginner/tests/browser.py
```

浏览器测试需要该 Python 环境安装 Playwright，并有 Chrome。本机可直接使用：

```sh
~/.local/share/uv/tools/playwright/bin/python beginner/tests/browser.py
```

逻辑测试覆盖全部 35 题、单手题的所有合法落点、全部收录多手分支的自动白棋与最终提子、逐步提示、未收录落点、完成记录和异常存储输入。浏览器测试用独立临时上下文，不读取日常浏览器资料：离线打开单 HTML，逐题完成 35 题，检查错误重试、看气、提示更新、刷新续题和完成数，再检查桌面、320/390 像素手机和手机横屏；同时拦查脚本错误和非本地请求。截图写入 `.local/beginner/`。

构建按公开源码白名单核对依赖，并拒绝包含外部 URL、网络请求或凭据标识的产物。修改共享纯逻辑后应重新运行上述验证。
