# Developer log

Chronological notes for humans and agents. **Todo** sections track open work; move items to dated entries when done.

---

## 2026-12-16 — 统一开发规范与构建目录

- 低风险文档变更。将两份 Cursor 规则合并至根目录 [AGENTS.md](../AGENTS.md)，原文件保留为常驻引用入口。同步更新项目开发说明和预览文档。未修改应用、依赖或构建配置。
- 此前分阶段指定不同的 `CARGO_TARGET_DIR`，仅 17 个临时调试目录就占约 63 GB。今后日常构建复用工作区 `target/`，按任务隔离测试包、配置和样本，验收后按清单清理。独立构建须记录原因，并在任务结束时回收。
- 从根目录、`apps/desktop`、`apps/desktop/src-tauri` 分别执行 `cargo metadata --locked --offline --no-deps --format-version 1`，三处均返回根目录 `target/`。未触发编译。两份规则的引用路径已静态核对，未启动 Cursor 验证自动加载。
- `pnpm lint`（保留 1 条既有 Fast Refresh 警告）、`pnpm typecheck`、`pnpm test`（258 项）与 `git diff --check` 通过。仅修改文档和规则，未运行打包、Rust 测试或 Clippy。

## 2026-12-16 — PR #1 审查与主窗口打开文件回归

- 复用当前预览所持文件的交接流程，主窗口打开同一路径时等待可写会话。拒绝、取消或超时不会返回只读 ID。若在恢复快照时遇到预览占用，提示关闭预览后重试。未扩大预览权限，未改保存和冲突规则。
- 主窗口开始监听前，所有待编辑文件进入同一队列。取走队列的同时切换到实时事件，窗口销毁后重新排队。新增 3 项 Rust 回归，覆盖 Markdown 和 PDF 交接后保存、拒绝和恢复分支、多文件排队与窗口重建。
- 独立 arm64 debug 包使用单独标识、空文件关联和临时前端验收脚本。第一次脚本查询了旧标签组件，修正选择器后复测。冷启动同时打开两份合成 DOCX 和一份 Markdown，两份 DOCX 均出现在主窗口，Markdown 进入预览。从主窗口最近文件选中 Markdown，确认交接后关闭预览、共 3 个标签。输入并触发 ⌘S，状态从 dirty 变为已保存，回读确认新增文字，两份 DOCX 的 SHA-256 均未变化。未替换正式安装。
- 桌面端 `pnpm typecheck`、`pnpm lint`、`pnpm test`（258 项）、`pnpm build:vite`、`pnpm check:chunks` 均通过，保留既有 Fast Refresh 警告。预览静态入口 gzip 69,840 B。`cargo test --offline --locked` 通过 77 项，另以 `system_catalog_roundtrip -- --ignored` 单独通过 2 项 macOS 查询测试。`cargo clippy --offline --locked --all-targets -- -D warnings` 通过。此次未在真实 GUI 重测 PDF 批注、Windows 或 Intel Mac。

## 2026-12-16 — 预览模式第一期完成 macOS 验收

用户确认第一期完结。版本 `0.2.3-beta`，最低 macOS 15.0。验收环境为 Apple M1、macOS 15.8.4 arm64。已在本机安装，Developer ID 签名与公证继续暂缓。见[发布核验](./RELEASE_macOS.md)和[原生性能对照](./PREVIEW_RELEASE_BASELINE.md)。

- `75e57a7` 同步桌面与 Tauri 版本，设定最低系统版本。最终安装包已核对应用标识、架构、系统版本、临时签名和四类文件关联。早期 DMG 不包含最终 Dock 改动。
- `2cddff3` 让 Markdown 预览复用编辑器的可折叠大纲，保留原有编号，单击标题跳转。PDF 缩略图独立维护样式。导航测试等待按需 PDF 模块加载完毕，并断言二进制读取使用目标会话。
- `7d7497a` 接入 macOS 默认应用、Dock 菜单和最近文稿。首次启动先询问系统关联，再按文档类型询问打开方式。系统设置、标签同步和 Dock 动作命令仅主窗口可用。新增原生桥接使用系统 AppKit 和 UniformTypeIdentifiers。
- Dock「打开…」优先复用会话，新 Markdown 和 PDF 进入预览。修复无文档窗口时面板挂到隐藏辅助窗口、取消或关掉预览后无法唤起编辑器的问题。两条路径均用合成样本实测。最近文稿由系统显示，首次升级带入最多 10 项。正式应用退出后两次实测均为 10 项。
- 早期测试期间，三种扩展名的系统关联记录曾指向临时包，原因未确定。经授权恢复并复核原应用路径，临时标识残留为 0。此后测试包禁止申请关联，首次默认不勾选。关联写入和拒绝分支使用模拟接口验证。清空最近文稿的实机测试被自动审批拦截，改用内存模拟验证单条移除与清空后不重新导入。
- 提交前复核通过。桌面端 `pnpm typecheck`、`pnpm lint`、`pnpm test`（258 项）、`pnpm build:vite`、`pnpm check:chunks` 均通过，保留一条既有 Markdown Fast Refresh 警告。`cargo test --offline --locked` 通过 74 项，2 项忽略。`cargo clippy --offline --locked --all-targets -- -D warnings` 通过。预览静态入口 gzip 69,840 B，保留原预算。
- 继续搁置 PDF 表单外观缺失和过期两项问题。正式分发前仍需从最终提交重建镜像，完成隔离账户中的默认应用、安装和升级验证。Windows 未验收。

## 2026-12-16 — macOS 日常试用通过，独立内测包完成发布前检查

用户确认基于 `ac98fc2` 的 Yworld Daily 日常试用未发现问题。发布前检查使用同一提交单独构建的 Yworld RC，保留四种文件关联声明。未修改产品代码、版本号、正式安装、系统默认应用或日常试用包。未发布。

- Apple M1、macOS 15.8.4 arm64。pnpm typecheck、lint、test、Tauri release 构建、两份入口依赖检查、check:chunks、cargo test、严格 Clippy 通过。前端 254 项，Rust 常规 68 项，另跑两项 macOS 系统目录测试通过。保留既有 Markdown lint 警告。
- 通过本地临时签名、DMG 制作与安装副本校验。实测访达「打开方式」选择 PDF、首次询问去重、偏好跨重启、多文件、已有会话聚焦、编辑与批注交接、关闭窗口、无窗口重新激活、损坏文件重试和外部应用失效回退。已退出并注销独立测试包，四类默认应用和六份样本未变。
- 同步中英文 README、开发说明中的预览流程和[发布核验记录](./RELEASE_macOS.md)。本机同账户隔离副本未覆盖全新用户、默认双击、正式升级、Developer ID 签名或公证。系统版本声明与实测边界仍需发布前确认。

## 2026-12-16 — Dock 图标大小与圆角通过验收，完成原生性能对照

用户确认图标大小和圆角通过验收，授权本地提交。高风险，涉及原有应用包写入路径。见[发布说明 §6](./RELEASE_macOS.md#6-应用图标macos-dock)和[原生性能对照](./PREVIEW_RELEASE_BASELINE.md)。

- macOS release 将运行时图标初始化限制为每进程一次。macOS 14 起使用包内 ICNS 显示退出后的图标。针对 12 月 9 日记录的 Ventura 13 方角问题，仅在可写、无包签名目录且无自定义图标的标准应用包上尝试兼容写入。保留已有图标，升级时完整替换旧包。
- 以系统「终端」为参照，PNG 和 ICNS 的 1024 像素画布内主体宽高各 824 像素。刷新脚本只更新 macOS 资源。校验脚本检查 10 个 ICNS 规格、圆角与 PNG 一致性，已验证可拦截两份旧资源。
- Apple M1、8 GiB、macOS 15.8.4 arm64。独立 release 包优化前后各 48 次启动、96 次打开。图标处理间隔中位数从 438 降至 62.5 ms，16 组冷首屏中位数缩短 300–427 ms，热首屏差值中位数为零。复测前后应用包和 17 份样本一致。只读副本启停前后本地签名严格校验通过。首次用系统接口提取 1024 像素图标时个别结果仅含半透明轮廓，后续读取正常。未在 Ventura 13 实机复测，未测单窗口关闭后的内存回落。
- pnpm typecheck、lint、test、build:vite、check:chunks、Tauri release 打包与 git diff --check 通过。前端 254 项通过，保留既有 Markdown lint 警告。cargo test --lib 68 项通过、2 项忽略，开发与 release 严格 Clippy 通过。

## 2026-12-16 — PDF 批注保存、连续手写与撤销状态通过 macOS 验收

用户确认独立调试包验收通过，授权本地提交。高风险。沿用 Rust 代次、指纹、备份、原子保存和冲突检查，未改权限、依赖或 Rust 代码。

- 主窗口接入引擎已确认的变更，工具栏、⌘S 和关闭保存使用当前文档的增量导出。恢复快照与另存副本读取实时字节。按文档启用历史，支持 ⌘Z、⇧⌘Z 与工具栏。手写逐笔提交，移动批注需切回选择工具。
- 按操作与逆操作标识跟踪打开时或最近一次成功写入的版本。撤销或重做回保存点会恢复 clean，用原有基线匹配机制清除旧快照。撤销后分支编辑、保存失败、写入期间继续编辑分别验证。既有窗口策略会卸载后台 clean PDF，切回重读且历史清空，dirty 标签保留。
- Apple M1、macOS 15.8.4 arm64，调试包内嵌生产前端。pnpm typecheck、lint、test、build:vite、check:chunks、相关格式及差异检查通过，41 文件 254 项测试，lint 保留既有 Markdown 警告。cargo test --lib 66 项通过、2 项忽略，严格 Clippy 通过。Chrome 离线模拟 IPC 验证批注编辑、切换、保存点、失败及冲突另存，重新解析输出核对笔迹与批注。临时 Rust 文件服务副本验证备份、过期代次、恢复基线清理及冲突保护。验收后 19 份合成样本 SHA-256 一致。未测 Windows 或最低支持系统。

## 2026-12-16 — PDF 预览批注与表单外观通过 macOS 验收

用户已确认独立调试包验收通过。中风险。按确认增加 EmbedPDF 的 `doc.annotate.read`，沿用 `doc.forms.read`。页面与缩略图都以屏幕模式绘制两层，不挂载表单控件或批注编辑器，不改 Tauri 权限。提示移至底部，窄窗仍可见。验收后 17 份合成样本 SHA-256 一致，原生日志包含主窗口交接后关闭预览。

- EmbedPDF 3.6.0 与 MuPDF 对照，标准外观的高亮、下划线、手写、便签图标、已填文本、复选框和单选框均可见，正向及旋转页未见重复绘制、隐藏或仅打印项泄露。Chrome 159 离线生产构建和无窗口 WKWebView 模拟 IPC 回归通过，普通及复杂 Markdown 均未请求 PDF 资源。
- **便签正文**　后续验收通过。按页读取可见便签，点击图标查看纯文本，可切换同页多条。沿用已有读取范围，过滤隐藏项并遵循复制限制。离线 Chrome 验证四种旋转、缩放、键盘操作和受限样本。
- **保留限制**　按用户要求暂缓以下两项。缺少外观时，无论是否设置 NeedAppearances，样本文本可恢复，复选框及单选框仍漏显。旧外观可与实际字段值不符，两个阅读器均显示旧文本。后续可评估字段状态和外观差异提示，避免直接覆盖作者保存的外观或泄露隐藏值。当前保留核对提示与其他应用入口。
- Apple M1、macOS 15.8.4 arm64。pnpm lint、typecheck、test、build:vite、check:chunks、相关格式、双图与差异检查通过，39 个文件 227 项测试。cargo test 常规 66 项及另跑的 2 项 macOS 系统测试通过，严格 Clippy 通过。保留既有警告。静态 JS 取样一次，4 文件 218,555 B，gzip 69,669 B。未测 release 原生性能、macOS 12 或 Windows。

## 2026-12-16 — 预览阶段 3D 通过 macOS 验收，首期可用性评估

用户确认 3D 清单全部通过。风险档为中。本轮验收覆盖 Apple M1、macOS 15.8.4 arm64 的独立调试包，内嵌 Vite 生产构建。按用户确认，只补预览端密码和签名提示，主窗口另行处理。未改依赖、Tauri 权限、文件写入、打开偏好或交接协议。

- 密码仅用于当前阅读器解锁，支持错密重试和取消，等待输入不计入加载超时。需要密码的 PDF 仅预览。独立引擎增加只读范围 `doc.forms.read` 以查询签名字段，区分已签、空栏和状态未知，不验证签名有效性。
- 验收后复查 13 个合成样本的 SHA-256 全部一致。原生日志记录了密码提示、渲染、损坏回退、批注交接后关闭预览、已有编辑标签聚焦，以及重启后两个文件分别进入主窗口和预览窗口。离线 Chrome 159 和无窗口 WKWebView 模拟 IPC 验证密码重试、签名与空栏、120 页查找，普通及复杂 Markdown 未请求 PDF 资源。
- 3D 打包时 pnpm typecheck、lint、test、build:vite、check:chunks、相关格式和差异检查通过，39 个文件 224 项前端测试通过。cargo test 常规 66 项及另跑的 2 项 macOS 系统应用测试通过，严格 Clippy 通过。保留既有 Fast Refresh、Vite 及测试环境警告。验收后只复核结果、日志、样本及差异，未重跑整套测试。
- 静态入口构建取样 1 次，JS 218,555 B，gzip 69,671 B，距上限分别余 1,445 B、329 B。与 3A 同机、同两页 PDF、同 Chrome 159 离线模拟 IPC，各 3 组中位数。新进程首次导航和同页再次导航至画布完成后两帧，从 317.5 / 279.9 ms 变为 319.2 / 263.6 ms。单、双页签渲染进程 RSS 合计从约 352 / 640 MiB 增至 382 / 700 MiB，含共享内存重复计数。另测 120 页样本 3 组，观察到 9 个 Worker 全部关闭。上述结果不代表原生启动或内存达标。

**评估**　按已确认的 macOS 首期范围，阶段一至三的核心阅读流程已通过验收，可进入日常试用。Markdown 的复杂公式与 HTML 混排边界见[解析差异表](./PREVIEW_PARSE_DIFF.md)。PDF 限 64 MiB，不显示批注或表单层，不实时刷新。窄窗口会隐藏图层提示，审阅文件时容易漏看信息。主窗口未补密码和签名提示，系统偏好为直接批注时也会遇到这一限制。

**发布前仍需验证**　用正式安装的 release 构建验证文件关联、原生冷暖启动及多窗口内存，加入大体积和图像密集型 PDF，覆盖最低支持的 macOS 版本。阶段 0 未给出原生 PDF 数值目标。Windows 外部应用发现与选择仍为空实现，未见单实例参数转发，未做 Windows 验收。入口检查已接入 Vite 构建，仓库内未见独立 CI 工作流。设计范围见[合并版方案](./Yworld_预览模式设计方案_合并版.md)。

## 2026-12-16 — 预览阶段 3C 的 PDF 选字、查找与缩略图通过 macOS 验收

风险档为中。独立阅读器增加选字、查找、复制三项只读能力。核对文件自身复制权限，未知或禁止时不提取选区文字。未改 Tauri 权限、依赖、交接和写入逻辑。

- 支持跨页拖选、双击选词、中文查找、命中定位及按需缩略图。按页查找，最多显示 1000 项，不做 OCR。缩放、旋转和虚拟页面重建后恢复高亮，切换文档取消旧任务。
- 用户确认 Yworld 3C 独立调试包验收通过。复查 9 个样本的 SHA-256 全部一致，原生日志包含渲染与交接关闭。离线 Chrome 159 与无窗口 WKWebView 模拟 IPC 验证 120 页中文查找、旋转、选区、缩略图及远处跳页，两者的普通与复杂 Markdown 均未请求 PDF 资源。
- pnpm lint、typecheck、test、build:vite、check:chunks、相关格式和差异检查通过，39 个文件 214 项测试，保留既有 Fast Refresh 警告。Apple M1、macOS 15.8.4 arm64，调试包内 Vite 生产构建取样 1 次，静态 JS 218,507 B，gzip 69,655 B。未重跑 Rust 单测和 Clippy，未测原生性能、release、macOS 12 或 Windows。

## 2026-12-16 — 预览阶段 3B 的 PDF 连续阅读通过 macOS 验收

风险档为中。只改预览入口、阅读视图、独立阅读器和测试。沿用 3A 权限、构建隔离和交接。

- 混合尺寸与旋转页面按阅读区布局，支持连续滚动、跳页和 50% 至 250% 缩放。只保留视口和相邻页画布，切换时取消过期任务，限时释放 Worker。单页光栅目标上限为 400 万像素、长边 3072 像素，高倍缩放可能降低清晰度。批注和表单层暂不显示。
- 用户确认 Yworld 3B 独立调试包验收通过。复查全部 8 个样本的 SHA-256 一致。原生日志记录了渲染、错误、加密和交接关闭。离线 Chrome 159 模拟 IPC 验证 120 页混排、滚动、跳转、缩放、深色、多窗口、失败重试及清理。无窗口 WKWebView 跳到第 58 页并放大成功。两者的普通和复杂 Markdown 均未请求 PDF 资源。
- pnpm lint、typecheck、test、build:vite、check:chunks、相关格式及差异检查通过，38 个文件 200 项测试，保留既有 Fast Refresh 警告。Apple M1、macOS 15.8.4 arm64，调试包内 Vite 生产构建取样 1 次，静态 JS 218,432 B，gzip 69,633 B。未重跑 Rust 单测和 Clippy，未测原生性能、release、macOS 12 或 Windows。

## 2026-12-16 — 预览阶段 3A 的 PDF 首页和独立构建通过 macOS 验收

风险档为高。用户批准独立构建、通用引擎只读使用和现有读取命令加固。没有新增依赖、命令或权限，未改 CSP、打开路由、保存、恢复和交接基线。

- 只在 PDF 分支加载独立编译的 EmbedPDF 3.6.0，检查两份构建的模块、资源及动态导入。通用 Worker 内含编辑能力，预览只授予 `doc.open` 和 `doc.render`，不装配动作解释器、编辑插件和写回功能。3A 只绘制首页，跳过批注和表单。修复了 WASM 启动失败后 Worker 未退出的问题。
- `read_file_bytes` 复核预览窗口、当前已投递的只读会话、实际目标和交接状态。PDF 限 64 MiB，核对打开时的大小、摘要后返回二进制。主窗口继续接收 JSON 数组。
- 用户确认独立调试包 Yworld 3A 的 6 项验收通过。复查 7 个合成样本的 SHA-256 全部一致。原生日志记录了二进制响应、首页完成、损坏与加密提示和主窗口交接后关闭预览。无窗口 WKWebView 和离线 Chrome 的模拟 IPC 测试均确认普通、复杂 Markdown 未请求 PDF 资源。
- Vitest 36 个文件共 190 项，Rust 常规 66 项通过，2 项系统应用发现测试未重跑。严格 Clippy、lint、类型检查、构建、入口隔离、分块、相关格式及差异检查通过，保留已有 Fast Refresh 警告。
- Apple M1、macOS 15.8.4 arm64，调试包内 Vite 生产构建取样 1 次，静态 JS 218,318 B，gzip 69,587 B。Chrome 159 模拟 IPC，20,319 字节两页 PDF，3 组新进程首次导航及同页再次导航至画布完成后两帧，中位数分别为 317.5 和 279.9 ms。单页、双页渲染进程 RSS 合计中位数约 352、640 MiB，含共享内存重复计数。未测原生性能对照、release、macOS 12 或 Windows。

## 2026-12-16 — 预览阶段 2F 的 Markdown 实时刷新、位置恢复和编辑交接通过 macOS 验收

风险档为高，分支 `feature/preview-mode`。用户批准新增异步命令 `preview_refresh` 及预览专用权限 `allow-preview-refresh`，另行批准将保存基线修正限定于 Markdown 交接。未增加依赖，未改 PDF 交接、指纹算法、写入、冲突判定或恢复快照。

- 当前只读会话约每秒串行检查一次元数据，合并连续保存并定期复核内容。Rust 校验归属、路径、文件类型和版本。前端准备新内容并确认版本后再替换，删除、移动或编码无效时保留上次内容并重试。切页、交接和关闭时清理旧任务及过期图片授权。
- 以标题和偏移恢复阅读位置，标题消失时回退到前一个仍存在的标题或阅读进度。延迟加载图片和图表后继续校正，保留缩放、大纲、Front Matter 和查找状态。Markdown 交接固定同一份内容与指纹，编辑器成功接收后才采用该基线，取消或失败不更新。后续外部修改仍触发冲突保护。
- 用户确认独立调试包 `Yworld 2F.app` 的 9 项验收均通过，覆盖普通保存、原子替换、连续保存、异常恢复、标题删除、切页、多窗口、首次保存与真实冲突。验收后复核 A、B、图片及冲突样本 D 的 SHA-256 均一致，保存样本 C 同时保留新版和追加内容。
- 常规 Rust 测试 64 项及另行运行的 2 项 macOS 系统测试通过。Vitest 34 个文件共 175 项通过。严格 Clippy、修改文件格式检查、`pnpm lint`、`pnpm typecheck`、Vite 构建、入口隔离、`check:chunks` 和 `git diff --check` 通过，保留 1 条既有 Fast Refresh 警告。离线 Chrome 模拟 IPC 验证延迟排版、过期响应、交接取消和多文档隔离。
- Apple M1、macOS 15.8.4 arm64，调试包内 Vite 生产构建取样 1 次。静态 JS 共 4 个文件，原始 218,034 字节，gzip 69,514 字节，限额分别为 220,000 和 70,000 字节。按需刷新模块另计 1,958 / 1,144 字节。
- 阶段对照使用 Chrome 159 离线模拟 IPC，1C（`a668ad1`）与 2F 均用当前依赖构建。冷为新进程页面导航，热为同进程再次导航，计至请求显示后两帧，每种样本 3 组取中位数。冷 / 热耗时（毫秒）从 1C 到 2F 分别为小型 75 / 63 → 84 / 65、常规 92 / 85 → 94 / 82、大型 340 / 385 → 346 / 383、复杂 98 / 86 → 114 / 107。四页渲染进程 RSS 合计单次取样增加约 39.5 MiB，包含共享内存重复计数。对照后补充了大纲跳转的滚动内边距判定。未测原生冷、热启动和多窗口内存、release 包、macOS 12 或 Windows。

## 2026-12-16 — 预览阶段 2E 的外部应用偏好和打开路由通过 macOS 验收

风险档为高，分支 `feature/preview-mode`。经用户确认，扩展现有偏好和首次询问命令。未新增命令、权限或依赖，未修改系统默认应用或文档保存逻辑。

- Markdown 和 PDF 分别记忆预览、直接编辑或批注、指定外部应用。兼容 v1 的偏好和已询问记录，下一次成功写入时保存为 v2。Rust 按应用标识和安装位置摘要复核目标，排除 Yworld。指定应用失效时保留选择，回到预览并提示。系统打开优先聚焦已有会话，保留主窗口打开、预览拖放及 2D 临时打开的行为。
- 用户确认独立调试包 `Yworld 2E.app` 的 9 项验收均通过，覆盖首次询问、取消与选择、已有预览、预览拖放、独立设置及递归防护、即时生效、未保存编辑保护、临时打开、重启和多文件分流。验收后再次核对 3 份合成样本 SHA-256，均通过。
- `cargo test --offline --locked` 常规 59 项通过，另行运行 2 项 macOS 系统测试均通过。严格 Clippy、修改文件格式检查、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build:vite`、`pnpm check:chunks` 和 `git diff --check` 通过。Vitest 33 个文件共 170 项通过，保留 1 条既有 Fast Refresh 警告。离线 Chrome 模拟 IPC 验证首次询问、设置中英文界面、过期响应、打开与保存失败、回退提示。
- Apple M1、macOS 15.8.4 arm64，调试包内 Vite 生产构建取样 1 次，冷、热启动计时不适用。入口隔离通过，静态 JS 共 3 个文件，原始 217,714 字节，gzip 69,383 字节。应用失效用缺失标识、安装摘要失配及模拟失败验证，未实际卸载应用。Windows、macOS 12、release 构建和正式安装关联未测。

## 2026-12-16 — 预览阶段 2D 的外部应用发现和临时打开通过 macOS 验收

风险档为高，分支 `feature/preview-mode`。经用户批准，预览窗口仅新增 `preview_list_apps`、`preview_open_with`、`preview_choose_app` 三项专用命令及对应权限。未增加通用 Opener、选择器或写权限，未改依赖、偏好、系统关联与文件保存。

- macOS 下拉菜单按需查询当前 Markdown 或 PDF 的默认和兼容应用，可手动选择其他应用或在访达中显示文件。临时打开保留预览。Rust 复核已交付的只读会话、窗口、真实文件及应用身份，排除 Yworld，启动前再次确认当前文件。取消选择不启动应用。
- 用户确认独立调试包 `Yworld 2D.app` 的 8 项验收均通过，覆盖中文空格路径、默认及指定应用、取消、递归拦截、链接和切页、访达、PDF、编辑与批注交接、偏好和文件校验。3 份临时样本 SHA-256 核对通过。
- `cargo test --offline --locked` 常规 53 项通过，另行运行 2 项 macOS 系统测试均通过。并行打包时 rustdoc 曾缺少中间库，串行复跑通过。Clippy 严格检查、修改文件格式检查、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build:vite`、`pnpm check:chunks` 和 `git diff --check` 通过。Vitest 32 个文件共 166 项通过，保留 1 条既有 Fast Refresh 警告。离线 Chrome 模拟 IPC 验证过期响应、重复点击、启动失败和长列表。另用不存在的应用验证 Opener 失败返回。
- Apple M1、macOS 15.8.4 arm64，调试包内 Vite 生产构建取样 1 次，冷、热启动不适用。入口隔离通过，静态 JS 共 3 个文件，原始 217,301 字节，gzip 69,198 字节。按需加载的菜单 JS 为 1,001 / 618 字节。Windows、macOS 12、release 构建和正式安装环境的文件关联未测。

## 2026-12-16 — 预览阶段 2C 的数学排版和代码高亮通过 macOS 验收

风险档为中，分支 `feature/preview-mode`。经用户确认，桌面端直接声明 Crepe 使用的 `katex@0.19.1`，新增 `highlight.js@11.11.1`。未升级其他依赖，未改编辑器、Rust、权限或保存机制。

- 预览按需排版行内、块级、多行公式和 LaTeX 围栏，保留原文复制。禁用需要信任的公式命令，错误只影响当前公式。代码按标注加载 13 种语法，未知语言和超长代码保留纯文本。查找可跨高亮节点，跳过公式内部的重复文字。边界见[解析差异表](./PREVIEW_PARSE_DIFF.md)。
- `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build:vite`、`pnpm check:chunks` 和 `git diff --check` 通过。Vitest 31 个文件共 161 项通过。保留 1 条既有 Fast Refresh 警告。happy-dom 外网样本 DNS 失败及既有 KaTeX 文档模式提示未影响断言。未重跑 Rust 测试和 Clippy。
- Apple M1、macOS 15.8.4 arm64，独立调试包 `Yworld 2C.app` 内 Vite 生产构建取样 1 次，冷、热启动不适用。入口隔离通过。静态 JS 共 3 个文件，原始 216,484 字节，gzip 68,896 字节。入口 CSS 为 6,524 / 2,360 字节。公式 JS 为 260,718 / 78,556 字节，CSS 为 29,985 / 8,053 字节，外置字体合计 1,072,948 字节。高亮核心及加载模块为 22,566 / 8,767 字节，CSS 为 691 / 329 字节，13 个语法块合计 57,242 / 24,948 字节。
- 离线 Chrome 以模拟 IPC 检查 5 个临时样本。普通页未请求专用资源，公式页加载 3 个 WOFF2 文件共 47,920 字节，混合页仅加载 TypeScript 语法。延迟公式模块并切页后旧任务未覆盖新页。
- 用户确认 macOS 8 项验收均通过，覆盖普通文本、公式排版、原文复制、高亮与查找、深浅外观、错误隔离、混合内容与编辑交接、文件校验。5 份样本 SHA-256 核对通过。Windows、macOS 12 和 release 构建未测。

## 2026-12-16 — 预览阶段 2B 的 Mermaid 与编辑器图表通过 macOS 验收

风险档为中，分支 `feature/preview-mode`。沿用现有 Mermaid，未改 Rust、权限、保存机制和依赖。

- 预览按可见区域加载图表，检查输入与 SVG 后用静态图片显示。支持看图、源码、复制、平移缩放、复位、全屏与系统外观切换。遇到语法错误、外部资源或不支持的配置时保留源码，其他图可继续显示。详见[解析差异表](./PREVIEW_PARSE_DIFF.md)。
- 用户确认独立调试包 `Yworld 2B.app` 的 9 项验收均通过，覆盖普通文档、三类图表、源码与查找、缩放与平移、全屏、外观、异常降级、多图切页、交接与只读。4 份临时样本 SHA-256 核对通过。离线浏览器用模拟 IPC 检查了按需加载及上述预览交互。
- Apple M1、macOS 15.8.4 arm64，Tauri 调试包内 Vite 生产构建取样 1 次，冷、热启动不适用。预览静态 JS 共 3 个文件，原始 215,280 字节，gzip 68,455 字节。预览 CSS 为 6,429 / 2,334 字节。按需加载的图表面板 JS 为 7,007 / 3,564 字节，CSS 为 1,455 / 636 字节。另有 69 个图表相关可达 JS 块合计 2,654,975 / 794,381 字节，实际加载取决于图表类型。

**交接到主窗口后的补充修复**

- 编辑器默认用 SVG 文字显示节点，图表等比居中适配。点击画布后才监听滚轮缩放，移出、点别处、按 Esc 或窗口失焦后恢复文档滚动。
- 两端使用 Mermaid 的同一套默认和深色主题。编辑器切换外观时按顺序重绘，保留各图的缩放、平移与布局。深色模式下收起源码时合并工具栏，点击百分比可以复位，选择并排会展开源码。
- 离线 Chrome 对照了流程图、时序图和类图的 15 个元素，编辑和预览两端的深色填充与描边一致。用真实 Markdown 编辑器组件验证了快速切换主题、中文标签、悬停滚动、选中缩放、退出选中、拖动、重置、并排、全屏、窄窗口及操作后读取原文一致。
- 用户确认独立调试包 `Yworld 2B Dark.app` 的 5 项复测均通过，覆盖编辑交接、深色外观、滚动与主题切换、布局与全屏、原文校验。5 份临时样本 SHA-256 核对通过。
- `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build:vite`、`pnpm check:chunks` 和 `git diff --check` 通过。预览验收版 152 项测试通过，补充修复后 30 个文件共 155 项通过。ESLint 保留 1 条既有 Fast Refresh 警告。未重跑 Rust 测试和 Clippy。Windows、macOS 12、release 构建未测。

## 2026-12-16 — 预览阶段 2A 的 Markdown 解析与按需渲染基础通过 macOS 验收

风险档为中，分支 `feature/preview-mode`。未新增依赖，未改编辑器行为、Rust、权限或保存机制。

- 预览支持跨空段落的双美元公式和正文中的行内公式，区分转义美元、价格与代码。分段的 `div`、`details` 经白名单校验后保留内部 Markdown。可配对的危险容器整体显示源码，内部链接和图片不激活。后续标题沿用原有大纲序号。
- 复制使用解析时保留的源码。切页或销毁时取消旧任务、断开媒体观察并清理查找标记。用测试渲染器验证等待、失败、乱序完成和节点失效。2A 仍显示源码，尚未接入 Mermaid、KaTeX 和语法高亮。
- Vite 构建核对预览可达块的模块归属，入口脚本递归检查静态和动态依赖，按文件去重并分列体积。原有分块配置和预算不变。

**检查与验收**

- `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build:vite`、`pnpm check:chunks` 和 `git diff --check` 通过。Vitest 28 个文件共 128 项通过，原有 3 份预览快照未改。ESLint 保留 1 条 React Fast Refresh 警告。既有 happy-dom 外网样本 DNS 失败及 KaTeX 文档模式提示未影响断言。生产前端用模拟 IPC 完成 7 份 Markdown 样本的冒烟测试。
- Apple M1、macOS 15.8.4 arm64，`pnpm build --debug --bundles app` 生成独立调试包 `Yworld 2A.app`，标识为 `app.yworld.preview2a`。最终包内 Vite 生产构建取样 1 次，冷、热启动不适用。入口隔离检查通过。静态 JS 共 3 个文件，原始 215,015 字节，gzip 68,354 字节。动态 spike 块为 2,099 / 1,090 字节，预览 CSS 为 6,429 / 2,334 字节。
- 用户确认 8 项手工验收全部通过，覆盖启动与大纲、公式与复制、HTML 与未闭合输入、查找与切页、1,000 处匹配上限、常规阅读、缩放与外观、编辑交接与只读校验。

复杂公式跨列表或缩进代码、多层 HTML 共用闭合节点等边界仍见[解析差异表](./PREVIEW_PARSE_DIFF.md)。本阶段未重跑 Rust 测试和 Clippy。Windows、macOS 12 和 release 构建未测。

---

## 2026-12-16 — 预览阶段 1C 的会话校验与编辑交接通过 macOS 验收

风险档为高，分支 `feature/preview-mode`。未新增依赖或命令，未调整 capability、ACL、插件权限、保存和恢复逻辑。

- `open_in_editor` 和预览窗口的 `reveal_in_finder` 复用只读文档校验。Rust 按窗口当前已投递的文件校验归属，拒绝跨窗口、过期或伪造的 ID。
- 交接期间，主窗口用本次请求独有的只读 ID 加载文件。Rust 按顺序投递请求，确认成功后在同一把锁下替换会话 ID 并允许编辑，再关闭对应预览。加载失败或 15 秒超时会撤销临时 ID，清理临时标签，保留原预览供重试。迟到确认无法影响下一次交接。
- 主窗口在目标标签激活、Markdown 编辑器初始化完成或 PDF 文档就绪后才确认。链接指向已有编辑标签时直接聚焦，保留未保存内容。PDF 验收仅覆盖交接到主窗口的批注引擎。

**检查与验收**

- `pnpm typecheck`、`pnpm lint` 和 `pnpm test` 通过。Vitest 25 个文件共 97 项通过。ESLint 保留 1 条已有的 Markdown 引擎 React Fast Refresh 警告。
- `cargo test --offline --locked` 48 项通过，覆盖会话归属、写入拒绝、失败重试、迟到确认与多窗口排队。`cargo clippy --offline --locked --all-targets -- -D warnings` 通过。
- Apple M1、macOS 15.8.4 arm64，`pnpm build --debug --bundles app` 使用独立标识 `app.yworld.preview1c.handoff` 打包成功。Vite 生产构建测量 1 次，冷启动与热启动不适用。预览入口隔离检查通过，静态 JS 210,138 字节，gzip 66,758 字节，均在原预算内。动态 spike 块单列为 2,099 字节，gzip 1,090 字节。
- 用户确认 `Yworld 1C.app` 的 8 项人工验收全部通过，覆盖冷启动、已有主窗口、读取失败恢复、超时重试与迟到确认、连续点击、两个预览分别交接、聚焦未保存标签和 PDF 进入批注。超时场景使用仅调试构建支持的 `YWORLD_PREVIEW_DELAY_ACK_ONCE=1`，将首次确认延迟 20 秒。

按设计方案 §9，本轮 macOS 阶段一验收完成。Windows、macOS 12 和 release 构建未测。[解析差异表](./PREVIEW_PARSE_DIFF.md) 中的公式与 HTML 边界仍待修。

---

## 2026-12-16 — 阶段 1B 的 macOS 人工验收通过

用户确认 8 项手工验收全部通过。首轮通过第 2、3、5、6、8 项，第 1、4、7 项使用独立调试包 `Yworld 1B Retest.app` 复测通过。

- 第 1 项。首次从系统打开 Markdown 时显示询问条，选择「稍后再说」后再次打开不再询问。
- 第 4 项。切换 macOS 系统深浅外观后，预览窗口随之切换。
- 第 7 项。链接指向主窗口已打开的同一文件时，能重复聚焦已有标签，原预览保留在链接所在页面。

验收范围为 macOS 15.8.4 arm64 调试包。Windows、macOS 12 和 release 构建未测。[解析差异表](./PREVIEW_PARSE_DIFF.md) 中的待修边界仍保留。

---

## 2026-12-15 — 预览阶段 1B：Markdown 阅读、链接与打开偏好

风险档为高，分支 `feature/preview-mode`。沿用 1A 窗口、文件服务、拖放、显示定时器、交接和 ywasset 协议。未改保存、原子写、指纹、冲突判定、恢复或既有命令和插件的授权。未安装或替换 `/Applications/Yworld.app`。

- 已确认编辑器样本的 3 个空图片均为 ProseMirror-separator，正文只有 2 张。抽取空格图片和 HTML 合并转换，复用 Front Matter 与 HTML 白名单。用户确认两端一起修正 HTML 等块内标题误计，保留 ATX 标题原文与源码行首。原有 75 项测试和新增大纲回归在抽取后通过。
- 六个已批准的包原版本提升到 dependencies，未引入 slug 依赖。独立 TS 入口实现消毒前保留源码、标题和脚注、折叠卡片、侧栏、查找、缩放、主题、图片放大和源码复制。解析快照与边界见 [PREVIEW_PARSE_DIFF](./PREVIEW_PARSE_DIFF.md)。
- 新增预览专用 `preview_navigate`、`preview_external`、`preview_image`、`preview_prompt`，主窗口专用 `get_open_preferences`。预览不获通用路径或偏好写命令。历史只存于 Rust，先校验输入，再复查解引用后的文件类型。换文档或关窗时撤销图片令牌并释放旧只读会话。编辑器收到重复聚焦事件时选中已有标签。首次系统打开按 Markdown 和 PDF 分别领取询问条，写入失败保留旧偏好。设置写入沿用 `set_open_preference`。
- 未接入 PDF 渲染、图表、数学排版、代码高亮、实时刷新、外部应用选择或多标签。图片仅对支持的栅格格式发放本地授权，单张上限 32 MiB。HTML 音视频不授权本地路径。

**检查与证据**

- Node 26.14.0，pnpm 12.26.0，macOS 15.8.4 arm64。沙箱内 pnpm 曾切换依赖缓存导致自动安装失败，已用 `pnpm install --frozen-lockfile --offline` 从原本机缓存恢复，624 个包复用、下载 0。开发目录的 `tsc --noEmit`、`eslint .`、`vitest run` 通过。24 个测试文件共 86 项，含 3 个产品快照。ESLint 有原有的 markdown-engine React Fast Refresh 警告。happy-dom 的既有 iframe 外网样本 DNS 失败与 KaTeX quirks 提示未造成断言失败，未据此认定实际网络加载可用。
- `cargo test --offline` 的 43 项通过，含导航分支、符号链接改扩展名、外链协议、跨会话拒绝、两类询问与持久化失败测试。`cargo clippy --all-targets --offline -- -D warnings` 首次指出旧图片单测的 7 处多余借用，修正测试调用后通过。
- Apple M1、macOS 15.8.4，Vite 8.4.1 production 静态构建，调试 app 中嵌入同一前端，n=1，冷/热启动不适用。构建输出 `preview_entry_files=3`、`preview_entry_bytes=209806`、`preview_entry_gzip=66656`、`preview_entry_isolated=yes`。上限 220,000 和 70,000 字节，分别余 10,194 和 3,344 字节，容纳小修复、共享块与压缩变化。动态 spike 2,099 / 1,090，CSS 6,173 / 2,285 字节，均分列。Vite 仍提示主应用大块和配置的 __dirname。
- 在 apps/desktop 运行 `CARGO_TARGET_DIR=/tmp/yworld-1b-cargo CARGO_NET_OFFLINE=true pnpm exec tauri build --debug --bundles app --config '{"identifier":"app.yworld.preview1b"}'` 成功。临时包 `/tmp/yworld-1b-cargo/debug/bundle/macos/Yworld.app`，已核对 Info.plist 和 arm64 可执行文件。样本复制至 `/tmp/yworld-1b-check`。原有 `fixtures/sample.md` 的用户修改保留。

**首轮人工验收与复测包**

- 首轮通过第 2、3、5、6、8 项。第 4 项的复测说明已明确在 macOS 系统设置中切换外观。
- 第 1 步未看到 Markdown 询问条。原测试包已存在偏好记录，无法据此判断首次是否可见。旧版会在隐藏阶段记录已问。现等到 `preview_show` 完成后的可见帧再领取，增强询问条对比度。已补前端时序断言。
- 第 7 步在预览中跳转。测试包最近记录的编辑目标在项目 fixtures，临时样本的链接指向另一份同名文件。保留按规范路径匹配，补充同名不同文件的 Rust 回归和聚焦后保持当前预览的前端断言。复测样本改用唯一文件名。
- 复测包 `Yworld 1B Retest.app` 使用独立标识 `app.yworld.preview1b.retest`，打包时确认无偏好文件。Vitest 86 项、Rust 44 项、类型检查、全目标 Clippy、入口隔离与体积检查通过。Lint 仍有 1 条原有警告。静态 JS 210,011 字节，gzip 66,732 字节。复测结果见 2026-12-16 的验收记录。

---

## 2026-12-15 — 预览窗口关掉后再打开同一文件

风险档：中。分支 `feature/preview-mode`。没有改保存、指纹或冲突判定。

关掉预览后，只读会话还在，再打开同一文件会去聚焦那个已经不存在的窗口，所以没有新窗口。窗口还在时仍聚焦它；窗口不在时重新创建预览，日志为 `preview_reopen`。

用户在 Apple M1、macOS 15.8.4 上用重打的调试包 `/tmp/yworld-1a-cargo/debug/bundle/macos/Yworld.app` 手工确认：主窗口留着时再打开文件，预览会出现。提交前 `cargo test --lib --offline` 37 项通过。没有重跑 `clippy`、`lint`、`typecheck`。

---

## 2026-12-15 — 预览阶段 1A：只读窗口、打开路由、显示信号

风险档：高。分支 `feature/preview-mode`。没有改原子保存、指纹或冲突判定。写命令在预览窗口上于查找会话之前拒绝。没有新增依赖。没有替换 `/Applications/Yworld.app`。Windows 未测。

**行为**

`Ready` 时队列有文件就只开预览，没有文件就马上创建主窗口。驻留且没有可见窗口时，`Reopen` 创建主窗口。热启动带文件只开预览。预览窗口先隐藏，主题背景按系统外观设成浅色 `#f4f1ea` 或深色 `#1c1b19`。隐藏期间 `setTimeout(0)`、微任务和 `document.fonts.ready` 会到；`requestAnimationFrame` 在显示之后才到。显示走这个定时器，3 秒超时只兜底。预览保存返回的文本含 `not allowed`。`ywasset://localhost/{token}` 同窗口图片加载成功，坏 token 为 403。编辑交接在主窗口画出之后关掉预览；文件已经在编辑器里则聚焦该标签。关掉最后一个窗口后进程还在。

**命令**

- `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib --offline`：37 项通过。
- `cargo clippy --lib --offline -- -D warnings` 通过。
- `pnpm typecheck`、`pnpm lint`、`pnpm test`（75 项）通过。lint 仍有两条原有 warning（markdown-engine 的 react-refresh）。
- 调试包：`CARGO_TARGET_DIR=/tmp/yworld-1a-cargo pnpm exec tauri build --debug --bundles app`。产物 `/tmp/yworld-1a-cargo/debug/bundle/macos/Yworld.app`。没有跑 release，没有跑 `cargo fmt --check`。

**实测（Apple M1，macOS 15.8.4，上述 debug 包，n=1）**

- 无文件冷启动：`ready queued_files=0`，`main_window_created reason=cold` 在进程内 191–675ms。没有预览窗口。
- 带文件冷启动：`opened` 在 `ready` 之前，`queued_files=1`，只创建预览。窗口创建到 `preview_shown reason=signal` 为 205ms。没有主窗口，也没有走到 3 秒超时。
- 主窗口已在时再打开文件：只创建预览，没有 `main_window_created`，没有 `main_focus`。创建到显示 100ms。`script`、`microtask`、`fonts`、`timer`、`acl-denied` 的 `shown=0`；`raf` 的 `shown=1`。
- 预览里调用 `save_file_bytes` 得到 `acl-denied`（返回文本含 `not allowed`），不是 `acl-other`。
- `YWORLD_PREVIEW_ASSET_PROBE=1`：协议日志 `token_ok=1 status=200` 且 `asset-load`；坏 token `token_ok=0 status=403` 且 `asset-bad-error`。日志没有路径。
- 交接探针：`main_window_created reason=handoff` 之后 `handoff_closed_preview`（进程内约 384ms）。同一文件再打开是 `editor_focus`，没有第二个预览。
- 关掉最后一个窗口：`windows_empty`，`exit_requested windows=0`，进程仍是同一个 pid。再 `open -a`：`reopen has_visible=0` 到 `main_window_created reason=reopen` 为 30ms（进程内）。从发出 `open` 到看见 `reopen` 日志不超过 285ms。打开期间子进程数是 0。
- 预览入口的静态依赖走了 3 个脚本，没有 React、Zustand、Milkdown、CodeMirror、SuperDoc、EmbedPDF 或 `vendor-*`。

**未验证**

Finder 双击和 Dock 图标的字面点击。交接失败和 15 秒超时没有在界面上等待。主窗口保存的界面路径没有重跑。无窗口时的 ⌘Q 没有单独测。release 耗时未测。Windows 未测。

---

## 2026-12-15 — 保存之后不再把恢复快照写回来

风险档：高。分支 `fix/snapshot-after-save`。没有改 `atomic_write`、指纹算法或 `check_conflict`。没有合并到 `main`。

**原因**

保存成功会删掉该文件的快照，但两条路径仍会再写一份。前端 2 秒定时器在保存后不一定被清掉。写入 IPC 若在保存完成之后才进保存锁，目录会再次出现。

只比较指纹盖不住 PDF。这条定时器交给 Rust 的是打开时读入的字节，高亮保存之后它和磁盘上的批注文件不相等，指纹检查会放行。编辑代次可以盖住：请求带上代次，小于等于本会话已经退役的代次就丢掉，字节不同也丢掉。成功保存把退役代次设成这次保存的编辑代次。内容字节的 sha256 和大小与会话基线相同（`fingerprint_bytes` 对 `last_known_fingerprint`）时不建目录，并删掉该文件已有快照，同时把退役代次抬到这次请求，避免撤销之前已经发出的写入再把快照建回来。保存删快照和这次判定都在原来的保存锁里做完才放锁。

**已知缺口，这次不修**

产品说明把自动恢复写成文件服务的能力，不按格式豁免（「本地文件管理…自动恢复」、M1「崩溃恢复」、「恢复快照按文件会话管理」、验收「崩溃后可发现有效快照」）。目前只有 Markdown 会把当前正文写入快照。PDF 未保存的批注不会进快照，定时器写的是打开时的原文。DOCX 在这条定时器里直接返回，不写快照。

**命令**

- `cargo test --lib`：26 项通过，含「保存完成后过期写入落地」「写入与保存并发」「字节等于基线则删除」「过期代次不删更新的快照」「保存失败保留快照」。
- `cargo clippy --lib -- -D warnings` 通过。
- `pnpm exec tsc --noEmit`、`pnpm exec eslint src/components/EngineHost.tsx`、`pnpm test`（71 项）通过。
- 没有跑整仓 `cargo fmt --check`。改过的 Rust 文件按 rustfmt 处理过；仓库里另有未改文件本身就不符合 rustfmt。
- 没有跑 `pnpm build`。调试包用 `pnpm exec tauri build --debug --bundles app`，`CARGO_TARGET_DIR=/tmp/yworld-snap-fix-cargo`。没有替换 `/Applications/Yworld.app`。

**手工（Apple M1，macOS 15.8.4，上述调试包，独立 HOME，夹具副本）**

只数快照目录，没有读快照内容。真实用户的 Application Support 没有写入。

- Markdown：改完约 3 秒有 1 个目录；保存后状态为已保存，再等约 3 秒是 0 个。退出再打开，没有 “Unsaved snapshots found”。
- Markdown：不保存，约 3 秒后有 1 个目录，`kill -9` 后再启动，对话框出现，条目是 `sample.md`。
- 撤销回基线后强杀：没有做完。撤销快捷键没有把刚打进去的字去掉，文档仍是未保存。这条由 Rust 测试覆盖。
- PDF：打开副本后是已保存，目录是 0。没有做高亮。页面文字不在辅助功能树里，屏幕录制不可用。对未修改的文件点了增量保存，副本仍是 593 字节，约 3 秒后目录仍是 0。高亮保存这条原缺陷的界面复现没有重跑。
- DOCX：打开 `docx-plain.docx` 副本。键入没有把状态变成未保存，约 3 秒后目录是 0。不能据此说「已变脏的 DOCX 也不会写快照」；代码里这条定时器仍然直接返回。

**未验证**

Windows 未测。

**手工复查（2026-12-15 17:13 起，用户操作，Apple M1）**

调试包是 17:01 重打的，含 `1f1d658`。独立 HOME：`/tmp/yworld-snap-home-manual`。只数 `recovery` 下的目录名和数量，不读内容。开始前是 0 个。不变量：正常结束之后无快照；只有异常退出留下快照。

- a. PDF 高亮 → 保存 → 等 3 秒 → 退出 → 再启动。目录数 0。正常结束路径。**通过**。
- b. PDF 高亮不保存 → 等 3 秒 → 强杀 → 再启动。目录数 0。异常退出没有留下快照。**未通过**。和已记录的缺口一致：这条定时器写的是打开时的原文，与基线相同，不会建目录。未保存的 PDF 批注仍然不进快照。
- c. DOCX 键入 → 等 3 秒 → 保存 → 再等 3 秒。结束时目录数 0。正常结束路径。**通过**。只数了整段结束之后，没有看到保存前那 3 秒的目录。DOCX 这条定时器仍然直接返回、不写快照。
- d. Markdown 键入 → 等 3 秒 → 菜单撤销 → 再等 3 秒 → 强杀 → 再启动。结束时目录数 0。回到基线后的强杀没有留下快照。**通过**。只数了整段结束之后，没有看到撤销前那 3 秒的目录。
- e1. 未保存的 Markdown，关标签选「不保存」。目录数 0。用户再启动后确认没有恢复对话框。正常结束路径。**通过**。
- e2. 未保存的 Markdown，退出应用。没有走关标签那条询问。目录数 1：`38e7b754-64c0-4938-8063-fbe983c72888`。正常退出留下了快照。**未通过**。和关闭流程核对一致：⌘Q 和窗口关闭不调用 `close_file_session`，已写上的快照会留到下次启动。
- e3. 未保存的 Markdown，关标签选「保存」。目录数从 1 变为 0，上面那个目录已不在。正常结束路径。**通过**。这次没有单独的再启动确认。

五项里 a、c、d、e1、e3 通过。b 未通过，是已记录的 PDF 缺口。e2 在补上退出询问之后复测通过。

**退出询问**

⌘Q 和窗口关闭按钮现在走和关标签相同的对话框。每个未保存、冲突、失败或正在保存的标签各问一次。保存或不保存都会关掉该会话并删掉它的快照；取消则应用留着。全部处理完，或本来就没有要问的标签，再关掉其余会话并退出。

用户用重打的调试包复测退出。确认通过。复测结束后 `recovery` 目录数是 0。b 的 PDF 缺口没有改。

---

## 2026-12-15 — 预览分支接到拆包后的 main，并重测基线

`perf/lazy-engine-chunks` 以快进合进 `main`（`9d34952`..`5788c7f`），五个提交都还在，没有 squash，也没有推送。`feature/preview-mode` 用 rebase 接到这个 `main` 上。这条分支之前只有三个未推送的提交，rebase 之后仍是一条直线。

冲突在 `lib.rs`、`main.rs` 和 `DEVELOPER_LOG.md`。`vite.config.ts` 自动合上了：保留 `codeSplitting` 分组（`includeDependenciesRecursively: false`、`strictExecutionOrder`），同时保留 `manifest` 和 `index.html` / `preview.html` 两个入口。

预览入口静态图是 3 个文件、5368 字节：`preview-*.js`、`rolldown-runtime-*.js`、`core-*.js`。没有 React、Vue、Milkdown、CodeMirror、SuperDoc、EmbedPDF，也没有 `vendor-*` 或主应用的 `desktop-*.js`。`check:chunks` 通过，主文档入口的静态图里没有 EmbedPDF / SuperDoc。主文档的 HTML 脚本名是 `main-*.js`，大块仍叫 `desktop-*.js`。检查脚本改成沿 manifest 的静态 `imports` 往下走，不再只看一层。

新基线在 [PREVIEW_BASELINE.md](./PREVIEW_BASELINE.md)。空窗口冷启动 `webview_finished` 中位 764 ms，热启动 753 ms。屏幕上的 `fixtures/sample.md`，`first_screen` 冷启动中位 988 ms（5 次里 1 次 45 秒内没出现），热启动中位 1030 ms（同样 1 次没出现）。`purge` 失败。没有开始阶段 1A。

---

## 2026-12-15 — 首屏不再下载 PDF / DOCX 引擎

**文档：** [LAZY_ENGINE_CHUNKS.md](./LAZY_ENGINE_CHUNKS.md)。

Rolldown 把 `manualChunks` 收成一组，并默认递归收依赖。React、Vue 被折进 EmbedPDF / SuperDoc 块，入口因此静态加载这两块引擎。关掉递归之后，两边共用的 Vue、Yjs、Konva、bidi-js 又落在动态块里，引擎块在这些模块初始化前就执行，DOCX 页是空的。共享包各自成组之后，夹具 PDF / DOCX 能画出正文。SuperDoc CSS 跟着 DOCX 动态块，不在 `index.html`。

`main` 没有性能埋点。没有 cherry-pick 预览分支，只手抄了打点和测量脚本。块图在 `main` 和 `feature/preview-mode` 上都有这条边。`pnpm --filter @yworld/desktop check:chunks` 只做本地命令，没接 CI。Markdown 仍是静态加载。

**验证：** Apple M1，macOS 13.7.8。带埋点的 release 包首屏合计从 9,111,164 字节降到 2,257,442。`fixtures/sample.md` 的 `first_screen` 冷启动中位数从 1393 ms 降到 952 ms。连续两次 Vite 构建的块图一致。`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build`、`cargo test`、`cargo clippy -- -D warnings` 通过。

同一份 release `.app` 上补了行为。用的是夹具副本。PDF：查找 “M0” 为 1/1，高亮后增量保存，macOS 预览里黄条还在。DOCX：改第二段并保存后，Pages 和 `textutil` 都能看到 `YWCHK1215`。这台机器没有 Microsoft Word，没有用 Word 打开。三个标签来回切换、关掉再单独打开 Markdown，Crepe 工具栏和标题样式还在，没有带上 SuperDoc 的工具栏。引擎块已经加载之后，PDF 和 DOCX 各自关掉再打开，工具栏和正文都还在。这次改动没有碰保存路径。Windows 没有测。细节在 [LAZY_ENGINE_CHUNKS.md](./LAZY_ENGINE_CHUNKS.md)「行为」。

---

## 2026-12-15 — 增量保存之后仍弹出恢复快照

独立缺陷。`main`（`9d34952`）和 `perf/lazy-engine-chunks` 都会出现。不修，不阻塞这次合并。没有改快照或保存逻辑。

**复现：** Apple M1，macOS 15.8.4。快照目录先清空。打开 `sample.pdf` 的副本，把 “Yworld M0 PDF test” 高亮，再增量保存。保存刚结束时快照目录是 0 个；约 2 秒后出现 1 个新目录。只看了目录名和时间戳，没有读内容。退出后再启动，出现 “Unsaved snapshots found”，条目文件名是 `sample.pdf`。磁盘上的 PDF 已经从 593 字节变成 1681 字节，高亮在文件里。

`main` 的包打在临时 cargo 目录，没有替换 `/Applications/Yworld.app`。拆包分支用仓库里的 release 包，同样的步骤、同样的对话框。

保存命令当时会清掉这个文件的快照。清掉之后，恢复定时器仍会再写一份。这条定时器在 `main` 上就有，这次拆包没有改它。

---

## 2026-12-15 — 预览模式阶段 0

**文档：** [PREVIEW_BASELINE.md](./PREVIEW_BASELINE.md)、[PREVIEW_SPIKE_REPORT.md](./PREVIEW_SPIKE_REPORT.md)、[Yworld_项目开发说明.md](./Yworld_项目开发说明.md)「无文件冷启动」。

**做了什么**

- 性能记录只在 `YWORLD_PERF=1` 和构建期 `VITE_YWORLD_PERF=1` 时启用。默认配置仍自动创建主窗口。
- 增加独立的 `preview.html`。生产构建里该入口为 3761 字节，不含编辑器依赖。
- 窗口、握手、交接、asset 和自定义协议放在 `YWORLD_PREVIEW_SPIKE=1` 加 `tauri.spike.conf.json` 的包里。没有改默认 `tauri.conf.json`，也没有替换 `/Applications/Yworld.app`。
- 用固定片段对比了编辑器结构和 `remark-parse` / `remark-gfm` / `remark-rehype`。差异写在 spike 报告里。

**命令与结果**

- `pnpm exec tsc --noEmit` 通过。
- `pnpm exec eslint` 对改动文件：0 error，`markdown-engine.tsx` 有一条原有的 react-refresh warning。
- `pnpm exec vitest run src/features/markdown/preview-parse-diff.test.ts`：1 项通过。
- `pnpm exec vite build` 通过。预览入口隔离检查为 yes。
- `VITE_YWORLD_PERF=1 pnpm exec tauri build --bundles app` 通过。基线见 PREVIEW_BASELINE.md。`purge` 失败，冷缓存未测。
- `pnpm exec tauri build --bundles app --config src-tauri/tauri.spike.conf.json` 通过。窗口移出屏幕后跑了无文件、命令行打开、同一路径聚焦、交接、交接失败、asset、关闭窗口和打不开的文件。
- 自定义协议第一次 `fetch` 失败。补上 `Access-Control-Allow-Origin: *` 后重编，窗口 `pa` 为 200，窗口 `pb` 为 403。两边的 asset URL 都是 200。
- `cargo test --lib --offline`：20 项通过。`cargo clippy --lib --offline -- -A clippy::needless_borrow` 通过。`cargo clippy -- -D warnings` 会碰到 `markdown_asset.rs` 里原有的 needless_borrow，这次没有改那些测试。

**未解决**

- Windows 未测。macOS 12 未测。这台 macOS 13.7 的 WKWebView 没有 Custom Highlight。
- 未安装的 spike 包收不到 Finder `Opened`。没有替换已安装应用。
- 磁盘冷缓存没有测成。移出屏幕的测量里，个别 `first_screen` 被 `requestAnimationFrame` 拖得很长。
- 首屏 HTML 仍预加载 SuperDoc 和 EmbedPDF。这条是拆包合并前的测量。

---

## 2026-12-13 — 编辑器主题、关闭确认、大纲与恢复快照

**文档：** [Yworld_项目开发说明.md](./Yworld_项目开发说明.md)「Markdown」「备份与恢复」；根目录 [会话延续.md](../会话延续.md)。

**主题**

- 浅色用 Milkdown 7.25 官方 Crepe 调色板（`theme/classic.css`），深色用 Crepe Dark（`theme/classic-dark.css`）。组件样式只引一次 `theme/common`。两套变量按 `[data-theme]` 写在 `.markdown-spike .milkdown` 上，避免同时导入后后者盖住前者。
- 切换主题不重建 Crepe。代码块用 `setCodeMirrorTheme`：深色为 One Dark，浅色去掉主题。源码模式用 CodeMirror compartment 做同样切换。
- 文件侧栏颜色以前写在 `:root`，浅色模式也是深色。现已拆进浅色和深色令牌。
- 直接依赖 `@codemirror/theme-one-dark@6.1.3`（MIT）。Crepe 本来就依赖它，这里只是让应用自己能引用 `oneDark`。

**关闭**

- 已保存的标签直接关闭。未保存，或状态为冲突、失败、正在保存时，先问保存、不保存或取消。保存失败则标签留着。非当前标签也能保存后再关。

**大纲**

- 围栏代码（`` ``` `` / `~~~`）里的 `#` 注释，以及四空格缩进代码，不再当成标题。
- 跳转只数 Markdown 标题。`.yw-html` 里渲染出来的 `h1`–`h6`（例如第 6 节的「HTML 容器测试」）不占序号，避免从下一节起全部点偏。

**快照**

- 每个文件只留最新一份恢复快照。
- 保存成功后仍会删掉该文件的快照。用户关闭会话时也会删，包括选择不保存。写快照若和关闭撞上，会话已经不在就丢掉刚写下的那份。
- 进程在执行关闭命令之前退出时，快照留到下次启动。

**验证：** `pnpm exec tsc --noEmit` 通过。Vitest 跑过 `markdown-front-matter`、`markdown-outline-heading`、`markdown-crepe`、`close-tab`、`markdown-dirty`。`cargo test --lib recovery` 3 项通过。浏览器里核对了浅色和深色侧栏，以及 Crepe / Crepe Dark 变量。大纲点选和「不保存」后的下次启动，要在 Tauri 窗口里再看一次。

---

## 2026-12-12 — HTML 表格、音视频与引用显示

**文档：** [Yworld_项目开发说明.md](./Yworld_项目开发说明.md)「Markdown」；根目录 [会话延续.md](../会话延续.md)。

**行为**

- HTML `table` 进入白名单，连同 `thead`、`tbody`、`tr`、`th`、`td` 等结构一起渲染。`script` 和事件属性仍整段保持源码。
- 带后备文字的 `audio` / `video` 会被 CommonMark 拆成开标签、文字、闭标签。显示前把它们拼回一个片段，再走原来的地址解析。Markdown 里的相对路径不变。
- 单独成段的 HTML `img` 在版心内居中，显示地址仍不写回原文。
- Mermaid 和块级 LaTeX 打开时默认只显示预览。普通代码块没有预览，仍显示源码。
- 链接引用定义在原位置可见。脚注引用悬停时显示脚注正文。
- 两空格硬换行的所见即所得显示本次不改。源码模式里的两个空格本来就在。

**验证：** 在 `apps/desktop` 执行 `pnpm exec vitest run src/features/markdown`，37 项通过；`pnpm exec tsc --noEmit` 通过。未启动 Tauri 窗口。

---

## 2026-12-12 — Markdown 编辑器

**文档：** [Yworld_项目开发说明.md](./Yworld_项目开发说明.md)「Markdown」；[前端界面改造方案.md](./前端界面改造方案.md) 格式栏依赖版本。

**根因**

- 打开未编辑就显示未保存：Milkdown 7.23.1 没有 `preserveSource`。Crepe 把整篇 Markdown 排成规范形式，再经 `markdownUpdated` 交回。正文没变，字符串已经变了，被记成用户修改。
- Typora 能显示的图这里不显示：CSP `img-src` 只有 `'self' data: blob:`，网络图被拦。asset 协议没开，相对路径、`../`、中文和空格文件名到不了本地文件。显示地址若写回节点，还会改掉原文。
- `![说明](./我的 图片.png)` 这种未转义空格不是标准链接，解析器当成普通文字。

**源码保真**

`@milkdown/crepe` 与 `@milkdown/kit` 从 7.23.1 升到 7.25.0（MIT，同版本）。Crepe 打开 `preserveSource`。未编辑时 `getMarkdown` 交还原文；改一块时只重写那一块，其余块留原文。监听去抖设为 0，保存前再 `flush`，避免少记最后一次按键。

修改状态不靠丢掉初始化事件。全文（含 Front Matter）和打开或上次保存成功时的基准比较：加载、光标、选区不变脏；用户改动才变脏；撤销回基准恢复已保存；`yworld-sync` 来源的程序替换采用新基准并保持已保存；保存成功更新基准；保存失败保持未保存。各 `fileId` 分开算。

**图片**

Tauri 打开 `protocol-asset`。`resolve_markdown_asset` 用会话里的文件路径做基准，不把绝对路径写进 Markdown。相对路径相对当前 Markdown 所在目录，支持 `../`、绝对路径、`file://`、百分号编码、中文和空格。HTTP/HTTPS 与 `data:image` 原样作为显示地址。`javascript:` 和非图片 Data URI 拒绝。本地文件先 `allow_file` 再 `convert_file_src`，只放行解析到的那一个文件。失败时显示「无法加载图片」，原文路径不动。未转义空格的图片由 remark 插件补成图片节点，未编辑时源码仍是原文。粘贴图片写到文档旁 `assets/`，Markdown 记相对路径。

CSP `img-src` 增加 `http:`、`https:`、`asset:`、`http://asset.localhost`。

**编辑**

所见即所得的粗体、斜体仍用 Crepe 的 Mod-b / Mod-i。编辑器内 Mod-k 插入链接；焦点不在 Markdown 里时，Mod-k 仍打开文件搜索。源码模式补上撤销、重做、缩进，以及粗体、斜体、链接。代码块继续用 Crepe 里的 CodeMirror：高亮、缩进、复制。表格、任务列表、LaTeX 用 Crepe 7.25 自带能力。

**依赖**

- `@codemirror/commands@6.8.1`（MIT，约 248KB）：源码模式撤销、重做、缩进。
- `mermaid@11.12.2`（MIT，解压约 65MB）：只给语言为 `mermaid` 的代码块预览，动态加载。`securityLevel: strict`。
- 开发依赖 `happy-dom@17.6.3`（MIT）：Crepe 往返和修改状态测试。

**测试**

自动化在 `apps/desktop/src/features/markdown/` 和 `markdown_asset` 的 Rust 测试里。Rust 用临时目录造中文、空格和上级路径，不读仓库样本。兼容性样例放在本地 `tests/fixtures/markdown/`，已写入 `.gitignore`，不进提交。目录还在时，Vitest 才跑源码往返；没有该目录就跳过。

**验证：** `pnpm test` 51 项通过（有本地样例时含源码往返）；`cargo test --lib` 18 项通过。未启动 Tauri 窗口，asset 协议在真实 WebView 里的显示未肉眼看过。

---

## 2026-12-12 — HTML 白名单与 Mermaid 预览

**文档：** [Yworld_项目开发说明.md](./Yworld_项目开发说明.md)「Markdown」；根目录 [会话延续.md](../会话延续.md)。

**行为**

- 白名单 HTML 会渲染，原文仍在 `html` 节点里。行内 `span`、`mark`、`u`、`sub`、`sup`、`kbd` 被解析成开标签、文本、闭标签，用装饰显示样式，不合并节点。完整片段才重建 DOM：`div`、`details`、`summary`、`video`、`audio`、`img`，以及容器内的 `p`、`h1`–`h6`、`strong`、`em`、`b`、`i`、`br`。`iframe` 仅 `http:` / `https:`，`sandbox` 为空。`script`、事件属性、危险 URL 和 `table` 等其余标签保持源码。
- Mermaid 仍只存在于代码块。渲染结束后调用 Crepe 的 `applyPreview`。预览可上下或左右排列、全屏、缩放和平移。失败时带上 Mermaid 的报错原文。
- CSP 增加 `media-src`（本地音视频走 asset 协议）和 `frame-src http: https:`。未新增依赖。

**验证：** 在 `apps/desktop` 执行 `pnpm exec vitest run src/features/markdown`，32 项通过；`pnpm exec tsc --noEmit` 通过。未启动 Tauri 窗口，本地音视频和 iframe 在真实 WebView 里的显示未肉眼看过。

---

## 2026-12-11 — 工作区外壳

**文档：** [前端界面改造方案.md](./前端界面改造方案.md)「当前工作区」。

**界面：** 40px 顶栏（Logo、侧栏开关、已打开文件、保存状态、打开、新建 Markdown/DOCX）。文件侧栏可拖宽度（180–480）并可收起，只放搜索、正在打开、最近文件和设置。大纲与 PDF 缩略图仍是独立列，从当前文件上的图标开关。Markdown 格式栏与 PDF 工具栏居中。设置分为通用、快捷键、关于，选中项为琥珀色。空状态在编辑区正中。开始页、标签栏、`+` 菜单不再挂载。

**依赖：** `@milkdown/kit@7.23.1`（MIT）改为直接依赖，供 Markdown 格式命令使用。未改原子保存、指纹和冲突判定。

---

## 2026-12-09 — macOS 应用图标（Dock，release）

**文档：** [RELEASE_macOS.md](./RELEASE_macOS.md) §6。

**交付：** 新主图 → `logo-fullbleed-square.png` / `dock-icon.png`（squircle 透明外轮廓）；`pnpm tauri icon` 更新 `icons/icon.icns`；`macos_dock_icon.rs`（release）运行中 `setApplicationIconImage` + `NSWorkspace.setIcon` 写入 `.app`，使 Dock **运行与退出固定**均为圆角（Ventura 13 验收）。`refresh-mac-icons.sh`、`build.rs` 监听 `icons/dock-icon.png`。

**关键点：** Launchpad 与 Dock 渲染路径不同；单靠 `icns` 退出后 Dock 仍可能方角；JPEG 误标 PNG、`target/` 在仓库根、DMG `disk busy` 见 RELEASE §5–6。dev 不编 `macos_dock_icon`，Dock 方角可忽略。

**隐私：** `recents.json` / recovery 仅在 `~/Library/Application Support/app.yworld.desktop/`，不进安装包、未进 Git。

---

## 2026-12-08 — DOCX 混排提前换行（记录，未修）

**文档：** [DOCX_CJK_LAYOUT.md](./DOCX_CJK_LAYOUT.md)「未修：混排提前换行」。

编辑时未输入换行，行尾仍会空出一大截。SuperDoc 2.38 按空格切块，一块放不进剩余宽度就整块换行，块内不按字拆。应用层不能在不改正文的情况下修好；字间插空格能写满行，但会进入查找、复制和保存。

---

## 2026-12-08 — 访达「打开方式」与 release 构建标识

**macOS 打开方式：** 访达「打开方式」只启动已安装的 `Yworld.app` bundle（内嵌构建时 `dist`），不会指向 `pnpm tauri dev`。前端/UI 变更后需 `pnpm --filter @yworld/desktop build`，替换 `/Applications/Yworld.app`，并 `lsregister -f -R -trusted`（见 [RELEASE_macOS.md](./RELEASE_macOS.md) §5）。设置「关于」在 release build 显示 git 短 hash（`__YWORLD_BUILD_REV__`）。

---

## Todo

### M2 — public Beta (macOS-first)

- [x] DOCX regression doc + fixtures + `edit-policy`
- [x] DOCX editing save loop (SuperDoc export → Rust)
- [x] Export / save-as IPC + Settings + command palette + focus mode
- [x] PDF thumbnails strip, print, export copy
- [x] `RELEASE_macOS.md`, `M2_SIGNOFF.md`, `PDF_PAGE_OPS.md` scaffold
- [x] 人工验收 D2、D3–D8、D10、PDF 批注外链（2026-12-07，[M2_SIGNOFF.md](./M2_SIGNOFF.md)）
- [ ] Apple signing / notarization + Tauri updater（对外分发前，见 RELEASE_macOS.md）
- [x] 进入 M3 前的前端界面重构（2026-12-08 验收，见 [前端界面改造方案.md](./前端界面改造方案.md)）
- [x] 工作区外壳：文件侧栏、顶栏多文件、设置三分栏（2026-12-11，见该方案「当前工作区」）
- [ ] DOCX 混排提前换行（SuperDoc 整块换行；见 [DOCX_CJK_LAYOUT.md](./DOCX_CJK_LAYOUT.md)，2026-12-08 记录，未修）

### M1 — internal Alpha (macOS-first)

- [x] Code-split DOCX/PDF engines (lazy load on open)
- [x] App shell: tabs, recents, theme, basic find
- [x] PDF: highlight tool + EmbedPDF incremental export → Rust save
- [x] PDF: macOS Preview annotation check after incremental save
- [x] Markdown: M1 feature set per product doc (tables, save fidelity, etc.)
- [x] DOCX: read-only preview only unless Word regression passes

### Deferred from M0

- [ ] Windows: build, DnD, IME, file association — M0-equivalent sign-off
- [ ] Bundle ID / signing strategy before public release (product doc §11)

### Environment / hygiene

- [ ] Recommended Cursor extensions (rust-analyzer, ESLint, Prettier; Tauri optional)

---

## 2026-12-08 — 前端界面重构（M3 前）

**文档：** [前端界面改造方案.md](./前端界面改造方案.md)。维护者同日验收通过。

**界面：** 语义色与系统标题栏主题；文档壳（标签、`+`、大纲侧栏、查找条、状态横幅、拖放）；开始页与最近文件按本地日期分组；设置单栏、命令面板（`⌘/Ctrl+Shift+P`）与各格式工具条外观。大纲可按层级展开并跳转。PDF 缩略图竖排并可跳页。

**配套：** `forget_recent` 只改列表不删文件；新建 DOCX 使用 `docs/template.docx`；非 md/docx/pdf 不写入最近列表、不打开成标签。窗口最小 800×560。未改原子保存、指纹和冲突判定。

**签核后仍未做：** macOS 签名/公证、Windows、M3 AI。

---

## 2026-12-07 — DOCX 中文版式（沉淀）

**文档：** [DOCX_CJK_LAYOUT.md](./DOCX_CJK_LAYOUT.md) — **通用**打开时 patch（非单文件写死）；原盘不动，保存才可能写回。

**已缓解：** 字体/主题槽位/标题左对齐/章节号；`freezeUnderlinedFillBlanks`；`rightAlignSpacePaddedLines`、`dropEmptyHeadingParagraphs`、`extendOverflowPunctuationMargin`（分页「年 月 日」）；单测 +12。

**签核：** 2026-12-07 维护者确认 D2 与 Word 回归通过。对外发布签名仍未做。可开始 M3（AI）功能开发；未签名包不适合公开分发。

**本地 fixture：** `暑期实习…docx`、`自选项目模板-240603.docx` 在 `.gitignore`，单测/e2e 缺文件则 skip。

---

## 2026-12-07 — DOCX toolbar search / document mode

**Fix:** 启用 `ui.search`；工具栏 `responsiveTo: 'viewport'` + `overflow: 'visible'`，`.docx-toolbar` 横向滚动；精简右侧不常用项，避免搜索/文档模式被挤进「⋯」菜单。

---

## 2026-12-07 — DOCX comments + context menu layout

**Fix:** SuperDoc `contained: true` + 主栏 flex 高度链（`min-width: 0`）；`docx-superdoc-layout.css` 限制 layers 内右键菜单按钮拉伸导致的巨型 SVG；`modules.surfaces.floating` 收窄评论/浮层默认宽度。

---

## 2026-12-07 — DOCX caret / find alignment

**Fix:** 接入官方 `@superdoc/fonts`（`superdocFonts`），替换仅 `bundled: "baseline"` 且无资产 URL 的配置，使 Calibri/Cambria 等用 Carlito/Caladea 等等宽替代参与测量与绘制；去掉 `.docx-host` 的 `contain`；DOCX 打开时由 `.docx-spike` 占满主栏滚动根，避免 `.main` 外层滚动导致 caret/搜索高亮偏移；可编辑文档直接 `documentMode: "editing"`。

**Dep:** `@superdoc/fonts@0.8.0`（WOFF2 许可证见包内 `assets/LICENSES.md`）。

---

## 2026-12-07 — M2 implementation (macOS-first)

**Delivered:** DOCX edit policy + save/export；`pick_save_path` / `write_bytes_to_path`；Markdown/HTML 导出；PDF 打印/副本/缩略图；设置与命令面板、专注模式；文档 `DOCX_REGRESSION` / `RELEASE_macOS` / `M2_SIGNOFF` / `PDF_PAGE_OPS`；版本 `0.2.0-beta.1`。

---

## 2026-12-07 — Recovery snapshots cleared on save

**Fix:** `save_file_bytes` 成功后 `remove_snapshots_for_file`，避免已保存文档在下次启动仍弹出恢复窗并显示「源文件已在外部修改」。

**Tests:** `recovery::remove_snapshots_for_file_clears_all_for_session` + 既有 recovery 单测。

---

## 2026-12-07 — M1 sign-off (macOS)

**Human sign-off:** [M1_SIGNOFF.md](./M1_SIGNOFF.md) — M1 清单（含 macOS「预览」批注回归）已在 macOS 关闭。

**Follow-ups in code:** 恢复快照先写盘再开标签；DOCX 标题大纲与侧栏查找；PDF 便签评论卡片与文本框工具；`manualChunks` + lazy。

---

## 2026-12-06 — M1 implementation (macOS-first)

**Delivered:** `AppShell`（多标签、最近、主题、中英文、查找/大纲侧栏）、Rust `recents` / `write_asset_relative`、恢复 Modal、Markdown Front Matter + UTF-8 基线 + dirty 保存、PDF EmbedPDF 搜索/大纲/批注工具/incremental download、DOCX 只读 + 书签大纲、Vite manualChunks + React.lazy。

**Sign-off:** [M1_SIGNOFF.md](./M1_SIGNOFF.md) — 2026-12-07 macOS 全清单签核完成。

**Build note (vite):** 主 `index` chunk ~1.5MB；`vendor-embedpdf` / `vendor-superdoc` 各 ~3.4MB（gzip ~1.2MB）。

---

## 2026-12-06 — M0 signed off (macOS)

**Human sign-off:** [M0_SIGNOFF.md](./M0_SIGNOFF.md)

- Markdown: Chinese IME OK; WYSIWYG / source toggle OK.
- File service: external edit on `fixtures/sample.md` → save shows conflict (no silent overwrite).
- PDF: render, scroll, text selection OK on updated `sample.pdf`.
- PDF annotation UI + incremental save to disk: **deferred to M1** (documented as 受限).

**Delivered in repo:** `apps/desktop`, Rust file service, engine spikes, fixtures, tooling, `LICENSE`, `.cursor/rules/`.

---

## 2026-12-06 (M0 implementation)

**Desktop scaffold (`apps/desktop`)**

- Tauri 2 + React 19 + TypeScript strict + Vite 8; identifier `app.yworld.desktop`.
- Monorepo scripts at root; Cargo workspace; `LICENSE` (AGPL); `.cursor/rules/yworld.mdc`.
- Dev shell: file picker, drag-drop, engine host for md/docx/pdf spikes.

**Engines (spike UI)**

- Markdown: `@milkdown/crepe` + CodeMirror 6 source toggle + fidelity sample.
- DOCX: `superdoc` viewing mode + `fixtures/sample.docx`.
- PDF: `@embedpdf/react` 3.6 + `SelectionLayer` / `SelectionClipboard`.

**Rust**

- `file_service`: fingerprint, conflict check, atomic save, backups.
- `recovery`: per-session snapshots + listing/conflict metadata.
- Commands: opaque `fileId`, binary read/write, recovery CRUD.

**Checks run**

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` (desktop)
- `cargo test`, `cargo clippy -D warnings`

---

## 2026-12-06 (environment)

**Environment preparation (macOS, Apple Silicon)**

- Verified Xcode Command Line Tools, Git, fnm, pnpm, Rust 1.100.1.

**Repository**

- Initial monorepo scaffold and product doc on branch `cursor/dev-env-foundation`.
