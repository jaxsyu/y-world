# 首屏不再加载 PDF / DOCX 引擎

分支 `perf/lazy-engine-chunks`，从 `main`（`9d34952`）拉出。只测了 macOS。测量包在临时 cargo 目录里，没有替换 `/Applications/Yworld.app`。

## 从 main 摘了什么

`main` 上没有 `VITE_YWORLD_PERF`、`docs/PREVIEW_BASELINE.md`、`apps/desktop/scripts/check-preview-entry.mjs`。

没有 cherry-pick。`7ab6420` 里埋点和预览窗口混在一起，整笔摘过来会带上预览页。手抄的只有：

- `src/perf.ts`、`src-tauri/src/perf.rs`，以及 `perf_record`
- `main.tsx`、`App.tsx`、`markdown-engine.tsx`、`file-service.ts` 上的阶段打点
- `EngineHost` 上 PDF/DOCX 动态 import 的开始、结束和挂载打点
- `scripts/measure-startup.mjs`（从预览分支的测量脚本改来，没有预览窗口启动器）

没有带入预览窗口、`preview.html`、多入口、`check-preview-entry.mjs`，也没有把 `PREVIEW_BASELINE.md` 抄到这条分支。测量方法按那份文档：同一台机器、`VITE_YWORLD_PERF=1` 的 release `.app`、5 次、min / median / max。`purge` 失败，磁盘冷缓存没有测。

## 这条依赖边不是阶段 0 引入的

同一份块图脚本跑过 `main` 和 `feature/preview-mode` 的 dist。两边的入口静态图都包含 `vendor-embedpdf` 和 `vendor-superdoc`，`index.html` 都链了 SuperDoc 的 CSS。预览分支的 Vite 配置只多了 `manifest` 和第二个入口 `preview.html`。没有停下来。

## 原因

Vite 8 用 Rolldown。`output.manualChunks` 会被收成一组 `codeSplitting`，`includeDependenciesRecursively` 默认是 true。EmbedPDF 和 React、SuperDoc 和 Vue（Milkdown 也用 Vue）被折进引擎块，入口为了 React / Vue 去静态加载整块引擎。应用代码本身没有静态 import `pdf-engine` / `docx-engine`，这两份包装模块本来就是 `lazy()`。

只把递归关掉还不够。引擎包和动态入口共同依赖的模块会落在动态块里，引擎块再回头 import 这个还没初始化完的块。第一次拆包后 DOCX 窗口是空的：工具栏和夹具正文都没有。改前的包能画出工具栏和正文。补上共享包自己的分组之后，同一份 `fixtures/sample.docx` 能画出工具栏和这两行字，`fixtures/sample.pdf` 能画出 “Yworld M0 PDF test” 和 PDF 工具栏。

## 改动

`apps/desktop/vite.config.ts` 用 `codeSplitting` 分组，并且 `includeDependenciesRecursively: false`：

- `vendor-embedpdf`：`@embedpdf/*` 和 `bidi-js`
- `vendor-superdoc`：`superdoc`、`@superdoc/fonts`、两套 `@fontsource/noto-*-sc`
- `vendor-react`：`react`、`react-dom`、`scheduler`
- `vendor-vue`：`vue`、`@vue/*`
- `vendor-yjs`：`yjs`、`lib0`、`y-protocols`
- `vendor-konva`：`konva`、`fflate`

`@superdoc/docx-engine` 不在 `vendor-superdoc` 里，`docx-engine.es` 仍是单独的动态块（约 19.1 MB）。SuperDoc CSS 跟 DOCX 的动态 import 走，不出现在 `index.html`。另外开了 `strictExecutionOrder`。

本地检查：`apps/desktop/scripts/chunk-graph.mjs`，`pnpm --filter @yworld/desktop check:chunks`。`index.html` 或入口静态图里再出现 embedpdf / superdoc / docx-engine / pdf-engine 就退出 1。没有接 CI。

## 块大小

同一台 Apple M1、macOS 13.7.8。字节是未压缩 / gzip。改前是开了 `VITE_YWORLD_PERF=1` 的旧 `manualChunks` 构建。

| | 改前 | 改后（带埋点的 release 构建） |
| --- | ---: | ---: |
| `index.html` 引用合计 | 9,111,164 / 3,024,957 | 2,257,442 / 713,507 |
| 入口静态图 | 8,842,721 / 2,977,527 | 2,140,659 / 690,993 |
| 主脚本 | `index` 1,623,969 / 512,646 | `desktop` 1,442,798 / 460,699，另有 46 字节的 `index` 入口 |
| EmbedPDF | 静态 3,469,504 / 1,250,695 | 动态，不在首屏 |
| SuperDoc JS | 静态 3,401,581 / 1,102,733 | 动态，不在首屏 |
| SuperDoc CSS | 在 `index.html`，151,660 / 24,916 | 只跟 DOCX 动态 import |
| React / Vue | 折在上面的引擎块里 | 首屏独立块 218,235 / 67,418 和 130,074 / 49,577 |

首屏少下载约 6.85 MB（gzip 约 2.31 MB）。Markdown 的 `dist-*.js` 仍在静态图里（347,001 / 111,971）。拆掉引擎之后，它和 1.44 MB 的 `desktop` 块就是剩下的首屏 JS。这次没有改 Markdown 的加载方式。

连续两次 `VITE_YWORLD_PERF=1 pnpm exec vite build` 的块图输出一致，首屏合计 2,257,412 / 713,478。和上面的 release 构建差大约 30 字节，因为只有 Tauri 构建会写入 git 修订号。不带埋点的 `pnpm build` 首屏合计 2,256,942 / 713,277，`check:chunks` 通过。埋点被死代码消除后主脚本大约少 500 字节，这不是构建不稳定。

## 启动时间

Rust 毫秒，min / median / max，5 次。空窗口在屏幕外（-4000,-4000）。小 Markdown、PDF、DOCX 在屏幕上，因为屏幕外时 `requestAnimationFrame` 不跑，`first_screen` 等不到。小文件是 `fixtures/sample.md`，332 字节，2 个 ATX 标题。

空窗口，`webview_finished`：

| | 改前 | 改后 |
| --- | --- | --- |
| 冷 | 718 / 801 / 2552 | 719 / 801 / 955 |
| 热 | 715 / 825 / 954 | 716 / 726 / 776 |

小 Markdown，`first_screen`（改前有超时，下面的 n 是实际打到点的次数）：

| | 改前 | 改后 |
| --- | --- | --- |
| 冷 | n=3，1298 / 1393 / 1425（超时 2） | n=5，942 / 952 / 1076 |
| 热 | n=4，1284 / 1341 / 1390（超时 1） | n=5，943 / 960 / 990 |

改后冷启动 `script_start` 的 nav 是 61 / 70 / 77，`file_read_end` 的 nav 是 178 / 185 / 262。改前同口径 nav 大约 225–287 和 306–429。

第一次打开引擎没有改前对照，因为改前它们已经在首屏里，没有 import 打点。改后冷启动 nav：

| | import 结束 | React 提交 `*_mounted` |
| --- | --- | --- |
| PDF | 212 / 228 / 231 | 463 / 481 / 482 |
| DOCX | 241 / 253 / 254 | 464 / 475 / 484 |

`*_mounted` 是模块执行完之后的 React 提交，不是绘制完成，也不是搜索或保存。

## 行为

没有替换 `/Applications/Yworld.app`。操作用的是夹具副本，没有改 `fixtures/` 里的原文件。上午的包是 12:08 那份（入口 `index-EGpLWfA6.js`）。下午补测时那份包已经不在，同一分支又打了一份到仓库的 `target/release`（入口 `index-CnwiNjTa.js`），仍然不在首屏加载两个引擎。

这台机器没有 Microsoft Word。DOCX 保存只用 Pages 和 `textutil` 核对过，没有用 Word 核对。这次改动没有碰保存路径：相对 `main`，`save_file_bytes`、恢复快照的存储，以及 `EngineHost` 里那条 2 秒快照定时都没改。多出来的只有性能打点。

- 冷启动和 `fixtures/sample.md`：埋点打到 `first_screen`，5/5 没有超时。
- PDF：工具栏在。Cmd+F 查找 “M0”，结果 1/1，正文 “Yworld M0 PDF test” 被标出。高亮工具拖过这一行后，文字下面是黄条。点增量保存，状态回到已保存，副本从 593 字节变成 1681 字节，文件里有 Highlight 批注。用 macOS 预览打开同一份副本，黄条还在 “Yworld M0 PDF test” 上。
- DOCX：工具栏在，不是拆包中间那种空白页。在第二段末尾加上 `YWCHK1215`，状态变成未保存；Cmd+S 后回到已保存。`word/document.xml` 里是原来的中文标题，加上 “Paragraph for SuperDoc render/spike. YWCHK1215”。Pages 打开副本，两行都在，第二行末尾是这个标记。`textutil` 读出同样两行。没有用 Microsoft Word 打开。
- 三个文件一起打开：Markdown、PDF、DOCX 三个标签都在。DOCX 标签上是 SuperDoc 工具栏和改过的两行字；PDF 标签上是 PDF 工具栏和已经保存的黄条。切回 Markdown 后，工具栏是 Crepe 的 H / B / I 和 WYSIWYG、Source（CM6），大纲是 “title: Yworld sample” 和 “Hello M0”，标题和粗体还是 Markdown 的样子，没有留下 SuperDoc 的字体下拉、100% 或 Editable。Cmd+W 关掉三个标签后是空窗口。再单独打开这份 Markdown，版式和关掉之前一样。
- 引擎块加载之后再关再开：PDF 和 DOCX 都先打开过。关掉 PDF 再打开，工具栏还在，正文仍是 “Yworld M0 PDF test”。关掉 DOCX 再打开，SuperDoc 工具栏还在，夹具的两行字还在。
- 上午打开 DOCX 前弹出的 “Unsaved snapshots found” 不是测量运行留下的。点放弃时目录已被删空（目录时间 12:33:41）。下午先清空快照目录，再做「高亮 → 增量保存 → 退出 → 再启动」。保存刚结束时目录是 0 个；约 2 秒后出现 1 个新目录。只看了目录名和时间，没有读快照内容。再启动会弹出同一个对话框，条目文件名是 `sample.pdf`。`main`（`9d34952`）的临时 release 包同样复现。这是原有缺陷，不在这次拆包里修。步骤见 [DEVELOPER_LOG.md](./DEVELOPER_LOG.md)。
- Windows：没有测。

## 检查

`pnpm lint`（0 error，`markdown-engine.tsx` 原有的 react-refresh warning）、`pnpm typecheck`、`pnpm test`（20 文件、71 项）、`pnpm build`、`cargo test`（18）、`cargo clippy -- -D warnings` 都通过。

Vite 在带埋点的构建里提示 `perf.ts` 对 `ipc.ts` 的动态 import 无效，因为 `file-service.ts` 已经静态 import 了它。留着，测量包和源码一致。
