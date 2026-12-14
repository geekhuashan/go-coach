# 项目致谢 · Credits

[一手一懂](../README.md) · [English guide](../README.en.md) · [在线练习 / Web](https://go.huashan.app/)

感谢以下作者和维护者。这里列出实际用于围棋教学、计算和内容的工作。下方另列调研过的工具，方便贡献者追溯来源。

Thank you to the authors and maintainers whose work makes these lessons and on-device searches possible. The research notes further down are separate from the projects we use.

## 实际使用 · Used in Go Coach

| 项目与作者 / Project and authors | 用途 / Contribution | 许可与来源 / Terms and source |
| --- | --- | --- |
| [KataGo](https://github.com/lightvector/KataGo/tree/v1.15.3) · David J. Wu (lightvector) and contributors | 围棋搜索与局面分析 / Search and position analysis | [引擎与依赖 / Engine and dependencies](LOCAL_KATAGO.md) |
| [xiaokuihua-engine-go 1.0.0](https://registry.npmjs.org/xiaokuihua-engine-go/1.0.0) · 小葵花下棋 | 浏览器端 WebAssembly 移植与轻量网络 / Browser port and lightweight g170 b10 network | [修改与许可 / Port notices](https://go.huashan.app/katago-v1/LICENSE.md) · [第三方声明 / Third-party notices](https://go.huashan.app/katago-v1/source/THIRD-PARTY-NOTICES.txt) |
| [KataGo HumanSL](https://github.com/lightvector/KataGo) · David J. Wu | 六档真人风格，按棋盘大小和棋风准备模型分片 / Six human-like styles with model parts prepared for each board size and profile | [KataGo Neural Network License](../deploy/cloudflare/human-license.txt) · [构建 / Build](../scripts/build-human.mjs) |
| [Go Game Guru](https://github.com/gogameguru/go-problems/tree/eee12b2e39d59dbe81a8b9eaa7d4f103978d9224) · David Ormerod & An Younggil | 完整版将 SGF 转为可练习的变化，保留英文注释，增加中文操作提示。420 题中启用 417 题。 / 417 of 420 problems converted to playable variations with original English comments and added Chinese prompts. | [CC BY-NC-SA 4.0](../data/gogameguru/UPSTREAM_LICENSE) · [转换记录 / Conversion notes](THIRD_PARTY_DATA.md) |

免登录版的 35 道原创题使用预设变化，不含以上引擎、模型或第三方题库。第三方视频通过原站提供，相关课程链接见[教学视频说明](TEACHING_VIDEOS.md)。

The [35-puzzle demo](https://geekhuashan.github.io/go-coach/) uses original exercises with prepared replies. It bundles none of the engines, networks or third-party collections above. External videos remain with their providers.

## 教学设计致谢 · Teaching ideas

感谢以下三个项目启发本机专项练习。我们独立实现了下列功能，未复制上游代码、教学文本、题库或素材。

These three projects inspired our practice tools. The implementations below were written independently without importing upstream code, lessons, problems or assets.

| 灵感来源 / Inspiration | 本项目实现 / Our implementation |
| --- | --- |
| GoZone · builih | [逐手讲解 / Move feedback](../static/move-coach.js) 用本机规则检查气数和提子，不依赖 Python 服务。 / Local tactical checks without a Python service. |
| Web KaTrain · Sir-Teo and contributors | [错手重练 / Retry a move](../static/practice-room.js) 从漏提局面生成练习，按需收藏。 / Capture exercises from your own positions with opt-in sync. |
| Frank Go · akitaonrails and contributors | [动态征吃 / Ladder challenge](../static/ladder-drill.js) 实现 9 路和 19 路生成、搜索与回放。 / Generated and verified on 9×9 and 19×19 boards with replay. |

## 调研记录 · Projects studied

2026-12-14 核对。感谢这些作者公开介绍自己的工作。以下链接固定到本次查阅的版本。本次调研未引入这些项目的代码、课程、题库或素材。

Reviewed on 14 December 2026. The links point to the revisions we examined. No code, lessons, puzzles or assets from these six projects were imported in this review.

| 项目 / Project | 值得探索 / Ideas to explore | 复用边界 / Reuse notes |
| --- | --- | --- |
| [GoZone · builih](https://github.com/builih/go-zone/blob/72103d00771298ea84176a2e1ee365548361ab6a/rating/rate.py) | 在棋盘标出漏提或只剩一口气的棋块。 / Explain a missed capture or a group left in atari. | [MIT](https://github.com/builih/go-zone/blob/72103d00771298ea84176a2e1ee365548361ab6a/LICENSE) · 可移植判断逻辑，另查课程与模型来源。 / Check lesson and model provenance separately. |
| [Web KaTrain · Sir-Teo](https://github.com/Sir-Teo/web-katrain/blob/00f96b2139561fcf0995159194534cb16d2cbf6d/src/utils/ownGamePuzzles.ts) | 从自己的棋局选出关键手，[换个下法再试](https://github.com/Sir-Teo/web-katrain/blob/00f96b2139561fcf0995159194534cb16d2cbf6d/src/utils/mistakeDrill.ts)。 / Turn a missed opportunity into a replayable puzzle. | [MIT](https://github.com/Sir-Teo/web-katrain/blob/00f96b2139561fcf0995159194534cb16d2cbf6d/LICENSE) · [其他依赖 / Additional notices](https://github.com/Sir-Teo/web-katrain/blob/00f96b2139561fcf0995159194534cb16d2cbf6d/THIRD_PARTY_NOTICES.md) |
| [KaTrain · Sander Land and contributors](https://github.com/sanderland/katrain/blob/b124f2ad6e08e73948c9faaacd07c0c09b5734e3/katrain/core/game.py) | 失误后先给一次重下机会。 / Offer a retry before revealing a better move. | [主体采用 MIT 条款，另有例外 / MIT terms with exceptions](https://github.com/sanderland/katrain/blob/b124f2ad6e08e73948c9faaacd07c0c09b5734e3/LICENSE) · 图标、字体、引擎分开核查。 / Check icons, fonts and binaries separately. |
| [Frank Go · akitaonrails](https://github.com/akitaonrails/frank_go/blob/f54788b9f0a762b85fcb08908e4c0ff0f43de1dc/src/frank/ladderDrill.js) | 生成征吃局面，计算逃跑路线并回放。 / Generate and replay ladder drills. | [MIT](https://github.com/akitaonrails/frank_go/blob/f54788b9f0a762b85fcb08908e4c0ff0f43de1dc/LICENSE.md) · 原实现按 19 路生成。依赖和棋书题库另查。 / Check dependencies and collections separately. The generator targets 19×19. |
| [Kaya · Hadim and contributors](https://github.com/kaya-go/kaya/tree/466314fd656629a1be31cfc9e51dbc7f14ad920b/packages/board-recognition) | 从照片恢复棋盘，允许手动校正。 / Restore a board from a photo and correct it by hand. | [AGPL-3.0](https://github.com/kaya-go/kaya/blob/466314fd656629a1be31cfc9e51dbc7f14ad920b/LICENSE) · 仅作功能参考。 / Reviewed as a product reference only. |
| [SWHub · Soumya Kanti Kundu](https://github.com/SoumyaK4/SWHub/tree/5aace44d72d6c48567e7e0c143a0918522b4b2c5) | 区分做错的题与安排复习的题。 / Separate mistake history from scheduled review. | [专有许可 / Proprietary](https://github.com/SoumyaK4/SWHub/blob/5aace44d72d6c48567e7e0c143a0918522b4b2c5/LICENSE.md) · 仅阅读公开介绍。 / Public feature description only. |

## 新增来源时 · Adding a credit

引入代码或内容时，请记录作者、上游版本、原文件、本项目路径、改动和许可。将相关版权与许可声明随实际分发的文件一同交付。仅参考思路时请说明独立实现的范围。

For each import, record the author, upstream revision and file, local path, changes and license. Ship the required notices with the relevant distribution. For an independent implementation, describe what inspired it and what was written here.
