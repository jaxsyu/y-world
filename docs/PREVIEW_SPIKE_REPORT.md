# 预览模式阶段 0：验证结论

本文保留阶段 0 的实测结果和当时的待定问题。Windows 全部为「未测」。第一期的最终打开流程和体积预算见[项目开发说明](./Yworld_项目开发说明.md)，安装与验收结果见[发布核验](./RELEASE_macOS.md)。

## 依赖核对（安装前）

解析对比需要把下列包声明为直接 devDependency。`remark-parse`、`remark-gfm`、`unified` 已经在锁文件里；`remark-rehype`、`rehype-sanitize`、`rehype-stringify` 是新包。体积是 npm `dist.unpackedSize`（包本身，不含传递依赖）。许可证均为 MIT。`npm view` 没有返回 `engines` 字段。本机 Node 为 v26.14.0。这些体积没有异常，因此继续安装，并在 `apps/desktop/package.json` 里写精确版本。

| 包 | 版本 | 许可证 | 解压体积 | Node 要求 |
|---|---|---|---|---|
| remark-parse | 11.0.0 | MIT | 19481 字节 | 未声明 |
| remark-gfm | 4.0.1 | MIT | 21993 字节 | 未声明 |
| remark-rehype | 11.1.2 | MIT | 48301 字节 | 未声明；peer `unified@^11` |
| rehype-sanitize | 6.0.0 | MIT | 20789 字节 | 未声明 |
| rehype-stringify | 10.0.1 | MIT | 20197 字节 | 未声明；peer `unified@^11` |
| unified | 11.0.5 | MIT | 145932 字节 | 未声明；已在锁文件中，测试需要直接 import |

`unified` 不在最初点名的五个包里。不声明它，pnpm 不允许测试直接 import。它已经锁定在 11.0.5，体积约 142 KiB，MIT，所以一并设为精确 devDependency。

测量环境是 Apple M1、macOS 13.7.8（22H730）。启动耗时见 [PREVIEW_BASELINE.md](./PREVIEW_BASELINE.md)。下面各项都在这份系统上完成。Windows 未测。macOS 12 未测。

## 启动与依赖图

源码链路是 `index.html` → `src/main.tsx` → `AppShell` → `EngineHost`。Markdown 引擎在源码里是静态 import。DOCX 和 PDF 引擎在源码里是 `lazy()`。

`vite build` 之后的 `dist/index.html` 仍会预加载这些块：

| 产物 | 字节 |
|---|---|
| 主脚本 | 1622328 |
| `vendor-embedpdf` | 3469504 |
| `vendor-superdoc` | 3401581 |
| 主脚本直接引用的另一块（Milkdown / ProseMirror 相关） | 345696 |
| SuperDoc 样式 | 151660 |
| 主样式 | 116783 |

主脚本的静态 import 包含 `vendor-embedpdf`。`docx-engine` 约 19.1 MB，不在 `index.html` 的预加载列表里。因此源码里的 `lazy()` 没有把 SuperDoc 和 EmbedPDF 挡在首屏下载之外。

预览入口 `preview.html` 的脚本图只有两份文件，合计 3761 字节：预览脚本 2015 字节，Tauri `core` 1746 字节。检查脚本确认其中没有 React、Zustand、Milkdown、CodeMirror、SuperDoc 或 EmbedPDF。没有改用第二套 Vite 配置。

## 命令与权限

现有自定义命令 21 个，都挂在 `invoke_handler` 上：`register_paths`、`pick_open_files`、`read_file_bytes`、`get_file_meta`、`save_file_bytes`、`notify_edit`、`write_recovery_snapshot`、`list_recovery_snapshots`、`read_recovery_snapshot`、`dismiss_recovery_snapshot`、`list_recents`、`forget_recent`、`find_open_session`、`adopt_disk_baseline`、`blank_docx_template`、`take_pending_open_paths`、`close_file_session`、`write_asset_relative`、`resolve_markdown_asset`、`pick_save_path`、`write_bytes_to_path`。

`capabilities/default.json` 只覆盖窗口 `main`。本仓库没有应用级 ACL manifest。预览窗口调用 `save_file_bytes`，文件 id 为 `spike-missing`，返回的是会话里找不到文件（日志 `acl code=command-ran`），不是 `not allowed`。自定义命令目前不受 capability 限制。插件命令仍受 capability 限制。阶段 0 没有添加会拦住现有保存命令的 manifest。

## 窗口、Opened 与 Reopen

Spike 使用叠加配置 `tauri.spike.conf.json`，主窗口 `create: false`。默认 `tauri.conf.json` 没有改。没有替换 `/Applications/Yworld.app`。

无文件冷启动：`ready` 约 149 ms，随后 `no_window_at_ready`。进程仍在，日志里没有 `main_window_created`。再次 `open` 这个包时收到 `reopen has_visible=0`，之后 `main_window_created reason=reopen`。这条策略已写入 [Yworld_项目开发说明.md](./Yworld_项目开发说明.md)。

`open` 把文件当作文档交给这份未安装的包时，进程能起来，但日志里没有 `opened`，也没有打开预览窗口。`open --args` 会把路径放进命令行，预览窗口由命令行路径打开，仍然没有 `Opened` 事件。同一路径在同一次启动里出现两次时，只创建一次预览窗口，第二次日志为 `preview_focus`。

关闭最后一个预览窗口后，日志依次是 `exit_requested` 和 `exit`，进程随后退出。

不存在的路径会在收集命令行参数时被丢掉，不会开窗。存在但无法打开的文件会创建标签 `pe0` 的窗口，并以 `preview_shown reason=error` 显示。失败窗口没有记入按路径索引的窗口表，所以同一次日志里也会出现 `no_window_at_ready`。

## 握手与交接

`preview_ready` 在页面就绪后才交出文件 id。排队逻辑有 `cargo test` 覆盖。WebView 里，预览页先上报 highlight 和 ACL，再读字节，然后 `preview_shown reason=first_frame`。

`open_in_editor` 只收到 `fileId`。一次实测里，`main_window_created reason=handoff` 与 `handoff_requested` 在 1137 ms，`handoff_confirmed` 在 1629 ms。预览进程没有因此退出。`YWORLD_SPIKE_HANDOFF_FAIL=1` 时日志为 `handoff_rejected`，没有主窗口，预览窗口保持显示。

这次交接确认停在主窗口收下 `fileId` 并调用 `editor_ready`。编辑器画完第一帧还不在这个信号里。

## Asset 与自定义协议

窗口 `pa` 对一个临时文件调用 `allow_file`。窗口 `pa` 和 `pb` 请求同一个 asset URL，两边都是 `status-200`。授权是应用级的。这条约束现由 [AGENTS.md](../AGENTS.md#预览模式) 维护。编辑器现有的 `resolve_markdown_asset` 没有改。

自定义协议 `ywasset` 使用 Tauri 已有的 `register_uri_scheme_protocol`。第一次两边都是 `fetch-failed`：响应没有 `Access-Control-Allow-Origin`，页面上的 `fetch` 读不到状态码。补上 `*` 之后重测：`pa` 为 `status-200`，`pb` 为 `status-403`。隔离要靠按窗口核对的协议，不能靠 `allow_file`。

## 解析差异

固定片段覆盖标题、链接、图片、代码块、HTML、表格和脚注。编辑器侧与 `markdown-compat` 相同，并加上引擎实际使用的 `looseImage`。候选管线是 `remark-parse@11`、`remark-gfm@4`、`remark-rehype@11.1.2`，以及再加上 `rehype-sanitize@6` 和 `rehype-stringify@10.0.1`。Vitest 一项通过。两条管线的结构不相等。

| 项目 | 编辑器 | remark-rehype | 再经 rehype-sanitize |
|---|---|---|---|
| 标题 | `h1:标题一` | 另有 `h2:Footnotes` | 与 remark 相同 |
| 链接 | 正文链接 | 另有脚注跳转和返回链接 | 与 remark 相同 |
| 图片 | `./a.png` 和未转义空格的 `./我的 图片.png`，另有空的图片节点 | 只有 `./a.png` | 与 remark 相同 |
| 代码与表格 | 与片段一致 | 与编辑器一致 | 与编辑器一致 |
| `<script>` | 页面上能看见源码，没有 script 元素 | 正文里没有 `alert(1)` | 与 remark 相同 |
| `<span style>` | 能看见「红字」，源码片段也在 | 能看见「红字」，没有 span | 与 remark 相同 |
| 脚注正文 | 可见 | 可见 | 可见 |

`remark-rehype` 在消毒之前就已经丢掉 script 正文。未转义空格的图片来自编辑器自己的 remark 插件。

## Custom Highlight

系统 WebKit 版本为 18615（`18615.3.12.11.2`）。Spike 的 WKWebView 里 `CSS.highlights` 或 `Highlight` 不存在，日志为 `highlight code=api-absent`。macOS 12 未测。查找不能把这个 API 当成唯一实现。

2026-12-15 同一台机器升到 macOS 15.8.4 后，用当前预览分支的调试包又跑了一次 spike。WebKit 为 605.1.15。窗口 `pa` 和 `pb` 都是 `highlight ok=1 code=webkit-605.1.15`，`CSS.highlights` 可以构造。查找设计仍用 DOM 包裹，不改成这个 API。

同一次里 `allow_file` 的 asset URL 和 `ywasset` 在两个窗口都是 `fetch-failed`，没有 HTTP 状态码。13.7 上补上 `Access-Control-Allow-Origin` 之后是 asset 两边 `status-200`，`ywasset` 为 `pa` `status-200`、`pb` `status-403`。这次看不到 403。协议代码没有改。

## 对设计方案的修订

- 无文件冷启动按上面的 Reopen 策略，不先选一个等待毫秒数。
- 预览窗口读取本地图片时，使用核对窗口和会话的自定义协议。`allow_file` 会让别的窗口读到同一 URL。
- 预览解析器与当前编辑器结构有上表这些差异。脚注会多出标题和链接，未转义空格图片和未知 HTML 的保留方式也不同。
- 查找先做 DOM 包裹。Custom Highlight 在这台 macOS 13.7 的 WKWebView 里不可用。
- 首屏下载已经包含 EmbedPDF 和 SuperDoc 的预加载块。预览入口本身可以保持在约 4 KB，不把这些库打进去。
- 阶段 0 的显示超时是 3 秒，只用于 spike 防止窗口一直不出现。它不是产品性能指标。

## 阶段 1 草案

阶段 1 不在这次实现。

涉及文件：

- 保留 `preview.html` 和 `src/preview/`，把现在的探测页换成只读渲染。
- Rust 增加打开队列、预览会话和按窗口授权的资源协议。默认 `tauri.conf.json` 仍自动创建主窗口，直到产品切换到测到的冷启动策略。
- 查找使用 DOM 包裹。
- 保存、指纹和冲突判定保持不动。

步骤：先接命令行和拖放的只读打开；再按无文件冷启动策略处理主窗口；资源走自定义协议；交接仍只传 `fileId`，并等到编辑器画出内容再视为完成。

测试：握手和聚焦继续用 `cargo test`。解析差异保持现有 Vitest。窗口、Reopen、资源拒绝和交接在 spike 或后续预览窗口里复测。Windows 仍需单独测。

## 需要决定的问题

1. Finder 的 `Opened` 在这份未安装的包上没有出现。要观察到它，需要登记或替换已安装的 `Yworld.app`。阶段 0 没有做这件事。
2. 查找是否在阶段 1 就只做 DOM 包裹。这台机器的 WKWebView 没有 Custom Highlight，macOS 12 也还没测。
3. 是否添加应用级 ACL manifest。加上之后，现有保存等自定义命令会开始受 capability 限制。
4. 预览入口现在是 3761 字节。要不要把这个数收成持续构建要守住的上限，由你定。阶段 0 不另写一个目标数字。
