# Go Coach · 一手一懂

**[Practice at go.huashan.app](https://go.huashan.app/)** · [Try 35 puzzles without signing in](https://geekhuashan.github.io/go-coach/) · [中文介绍](README.md) · [Credits](docs/CREDITS.md)

**[Download the Android APK](https://github.com/geekhuashan/go-coach/releases/latest/download/go-coach-arm64.apk)** (Android 7.0+, ARM64) · [Release notes and checksums](https://github.com/geekhuashan/go-coach/releases/latest) · [iPhone and iPad guide](mobile/README.md#install)

**Learn Go, one move at a time.** Tap a stone to see its liberties, play a move, then see how White responds. Go Coach grew out of learning Go together at home. The interface and lessons are in Chinese. This guide walks you through your first puzzle in English.

## White saved the stones on the left. Where would you play?

Open the [demo](https://geekhuashan.github.io/go-coach/), choose **4 双打吃** (double atari), and play Black at **D9** in the first puzzle. White replies at **B9**. Look at the white stone on **E9**. How many empty points touch it horizontally or vertically?

[![Double atari after White plays B9. Black to move on a 9×9 board.](docs/double-atari.png)](https://geekhuashan.github.io/go-coach/)

<details>
<summary>Show the next move and why it works</summary>

Play **F9** to capture E9. The top edge cuts off one direction, and Black already occupies D9 and E8. F9 is the last liberty.

The trick was the first move. D9 took a liberty shared by two white stones, leaving each with just one. White could only save one side. That is a double atari.

</details>

Use **提示下一步** for a hint about the current position, **重练** to reset the puzzle, and **下一题** to move on.

## Choose a way to practice

- **[Browser demo](https://geekhuashan.github.io/go-coach/)** · Seven sets of five original puzzles cover liberties, captures, connections, cuts, double atari and ladders. White follows prepared variations. Progress stays in this browser, separate from your account.
- **[Web app](https://go.huashan.app/)** · Choose **注册** to create an account or **登录** to sign in. Puzzle progress, mistakes and milestones sync across devices. Each player has a separate account.
- **On-device play** · Open **自由摆棋** (practice board), pick 9×9 or 19×19 and choose a color. Start with **轻量陪练** for a reply tuned to your device, choose **真人风格** for one of six HumanSL playing styles, or tap **本机深度分析** to compare up to three candidate moves.

The browser and [iOS, iPadOS and Android clients](mobile/) run these searches on your device. If the engine fails, play pauses without falling back to a cloud engine. The practice board and its analysis stay in the current session. Sign-in, progress sync and model downloads need a connection. Allow about 12 MB for the lightweight engine and model, plus about 98 MB if you choose HumanSL. See [device requirements and measurements](docs/LOCAL_KATAGO.md).

## Practice a tactic

Choose **带我一步步下** to play along with the teacher or **看答案演示** to watch the solution. When the order of two moves matters, **对比两种走法** shows how the opponent can respond to each opening. In a three-move puzzle with a single reference line, reaching the same position in reverse order can also complete the exercise. A solution found during guided exploration counts as assisted practice.

Open **更多工具** to count liberties, replay your moves or try alternatives on a separate board.

**自由提问** checks simple liberty questions locally. For other questions, public accounts can enter a personal OpenRouter key and explicitly confirm the request. Your device sends the question, board and side to move directly to OpenRouter at your expense. The app clears the key after sending or closing the dialog and never falls back to the site's private model.

After signing in, open **菜单 → 专项练习 → 征吃挑战** (ladder challenge). Can Black catch the marked stone by chasing it across the board? Choose **能征吃** (yes) or **不能征吃** (no). Step through the moves or select **自动演示** to watch the line. Your device generates and checks each 9×9 or 19×19 position without a model download.

On the practice board, the coach describes liberties, captures, escapes and atari. When it finds a missed capture worth revisiting, open **菜单 → 专项练习 → 错手重练** (retry a move). Find the marked group's last liberty without changing your game. These are local tactics, not a judgment about the best move on the whole board.

The page keeps up to 12 temporary positions. Choose **收藏到账号** to sync a single board snapshot, the player color, the two moves and review progress across devices. You can save up to 40 cards. Correct first attempts schedule reviews after 1, 3 and then 7 days. A miss or an answer after a hint schedules a retry in 10 minutes. Keep the page open until pending changes sync.

## Share an offline copy

With Node.js 22 or later, run these commands from the repository root.

```sh
npm ci
npm run test:beginner
npm run build:beginner
```

Open `.local/beginner/一手一懂.html` in a browser or share that single file. It contains all 35 puzzles, works offline and needs no AI downloads. With Python 3 installed, `npm run dev:beginner` also serves a [local preview](http://127.0.0.1:8770/).

For the separate local application, use Python 3.10 or later, run `python3 start.py` and open [the local board](http://127.0.0.1:8769/?v=3). See the [account service deployment guide](docs/CLOUD.md) for hosted setups.

## Contribute and reuse

[Report a confusing move](https://github.com/geekhuashan/go-coach/issues/new) with the set, puzzle number and sequence you tried. Please leave out account details and private records.

Original software and its documentation use the [MIT license](LICENSE). The full application also includes 417 playable Go Game Guru problems under [CC BY-NC-SA 4.0](docs/THIRD_PARTY_DATA.md). Exclude that material and its derivatives from commercial builds unless separately authorized. Engines, networks and videos have separate terms. See [credits and upstream licenses](docs/CREDITS.md).
