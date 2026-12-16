# Yworld 项目开发说明

> 本文档是 Yworld 的产品范围、技术约束和开发目标。开发者与 Cursor AI 均应以本文档为准；未明确的实现细节先采用最简单、可测试的方案，不自行扩大范围。

## 1. 项目目标

Yworld 是一款面向 macOS 和 Windows 的轻量桌面文档应用，用于阅读和编辑 Markdown、DOCX、PDF。产品强调本地优先、沉浸式体验和文件安全。

**优先级：文件安全 > 文档保真 > 阅读与编辑体验 > 功能数量 > AI 功能。**

### 首期支持

- Markdown：所见即所得编辑，并提供源码模式。
- DOCX：高保真只读；只有通过验证的编辑能力才逐项开放。
- PDF：阅读、搜索和标准批注。
- 本地文件管理：多标签、最近文件、拖拽打开、文件关联、自动恢复。
- 中文和英文界面。

### 暂不支持

协同编辑、云同步、账号体系、移动端、Linux、`.doc` / `.xlsx` / `.pptx` / `.epub`、PDF 正文重排、OCR、插件市场和默认遥测。

## 2. 技术选型

| 层 | 技术 | 约束 |
|---|---|---|
| 桌面框架 | Tauri 2 | macOS 使用 WKWebView，Windows 使用 WebView2 |
| 前端 | React + TypeScript + Vite | Zustand 管理应用状态，TypeScript strict 模式 |
| Markdown | Milkdown Crepe + CodeMirror 6 | M0 验证编辑体验和 Markdown 保真 |
| DOCX | SuperDoc | M0 验证；不通过则保持只读，不开发编辑功能 |
| PDF | EmbedPDF / PDFium WASM | M0 验证性能、批注和保存兼容性 |
| Rust | Tauri、Tokio、notify、keyring、reqwest、serde、sha2 | 负责文件服务、系统钥匙串和后续 AI 网关 |
| 工程 | pnpm、Vitest、Playwright、ESLint、Prettier、rustfmt、Clippy | 依赖版本写入锁文件，检查接入 CI |

依赖版本和许可证以实际锁定的版本及其许可证文件为准。新增依赖前，先说明用途、体积、许可证和是否能用现有依赖完成。

## 3. 开发阶段

### M0：技术验证与工程基础

- 建立 Tauri 2、React、TypeScript、Vite、Rust 开发工程。
- 建立 Git、pnpm、Rust 工具链、代码检查和测试命令。
- 验证 macOS 与 Windows 的构建、窗口、文件选择、拖拽和中文输入。
- 验证 Milkdown 与 CodeMirror 的编辑、切换、输入法和 Markdown 保真。
- 用真实 DOCX 样本验证 SuperDoc 的内容保留、渲染和编辑边界。
- 验证 EmbedPDF 的阅读、搜索、标准批注、增量保存和外部阅读器兼容性。
- 实现并测试 Rust 文件读取、文件指纹、原子保存、冲突检测和恢复快照原型。
- 锁定通过验证的依赖版本，记录未通过的能力和降级方案。

### M1：内部 Alpha

- 完成应用外壳：多标签、最近文件、文件关联、拖拽打开、主题、基础大纲和查找。
- 完成 Markdown 所见即所得编辑、源码模式、表格、任务列表、代码高亮、公式、图片和 Front Matter 保留。
- 完成 PDF 阅读、缩放、搜索、书签大纲、缩略图及高亮、下划线、便签、手写批注。
- 提供通过 M0 验证的 DOCX 只读预览、大纲和搜索；不默认开放 DOCX 编辑。
- 完成统一文件服务、原子保存、外部修改检测、原文件备份和崩溃恢复。
- 完成中文/英文界面及 macOS、Windows 核心流程测试。

### M2：公开 Beta

- 开放通过回归测试的 DOCX 编辑能力：普通文本、段落样式、列表、常规表格和图片。
- 对不支持或可能破坏文档的 DOCX 操作显示提示或拒绝操作。
- 完善 Markdown 导出、PDF 打印/导出和设置界面。
- 根据独立验证结果决定是否加入 PDF 页面增删与重排。
- 完善命令面板、快捷键、专注模式和自动更新。
- 完成 macOS 签名与公证、Windows 安装包签名评估及升级测试。

M2 功能签核之后、开始 M3 之前，桌面外壳已按 [前端界面改造方案.md](./前端界面改造方案.md) 重构。2026-12-08 验收的是文档壳；2026-12-11 起当前界面是文件侧栏、顶栏多文件和分模块设置，见该文档「当前工作区」。这些改动不改变文件安全、保存语义和引擎编辑白名单。

### M3 前的预览模式第一期

2026-12-16，macOS 第一期通过验收。Markdown 和 PDF 可以在独立只读窗口中打开，用户可按需切换到编辑或批注。启动与窗口规则见第 4 节。详见[预览设计](./Yworld_预览模式设计方案_合并版.md)、[性能对照](./PREVIEW_RELEASE_BASELINE.md)和[发布核验](./RELEASE_macOS.md)。

### M3：AI 功能

- 支持用户自带 API Key，Rust 侧统一管理 Provider 和网络请求。
- 支持用户主动选择文本后进行问答、摘要、翻译和改写。
- 发送前展示将提交给模型的内容；默认不上传文档，不做后台索引。
- 支持取消流式请求。
- Markdown 修改以 Diff 展示，由用户逐条接受或拒绝。
- DOCX 修订写回和 PDF 批注写回只有在对应引擎验证通过后开放。

## 4. 总体架构

```text
React 应用外壳
  ├─ Markdown Engine：Milkdown / CodeMirror
  ├─ DOCX Engine：SuperDoc
  ├─ PDF Engine：EmbedPDF / PDFium
  └─ Document Core：会话、生命周期、能力、事件和状态

Rust 文件服务
  ├─ 文件打开与读取
  ├─ 文件指纹与冲突检测
  ├─ 原子保存与原文件备份
  ├─ 恢复快照与文件监听
  └─ 系统钥匙串、后续 AI 网关
```

### 架构规则

1. 三种格式使用独立引擎，不建立统一的内部文档格式。
2. 应用外壳只依赖公共生命周期和能力声明，不直接调用具体引擎 API。
3. 文件读写、路径访问和系统权限由 Rust 管理；前端通过不透明 `fileId` 操作文件，不持有宽泛文件系统权限。
4. 未修改的文件不序列化、不写盘。
5. 引擎负责生成对应格式的数据；Rust 负责版本检查、备份和安全写回。
6. 未知内容不得静默丢弃。无法保证安全编辑时，使用只读、源码模式或明确拒绝操作。
7. UI 状态与渲染缓存分离。切换标签可释放可重建资源，但不能丢失未保存内容。

### macOS 启动与打开文件

`Opened` 可以早于 `setup`，先进入 Rust 队列。`Ready` 安装 Dock 菜单并检查首次启动标记。无论从应用图标还是从文档启动，首次都先询问是否更改 macOS 默认应用。处理完成后取出队列并去重，无文件时创建主窗口，有文件时逐份按下列顺序分流。访达和 `open -a App 文件` 都可能通过系统事件交付文件，不能只读 argv 或靠固定延时等待。

1. 已有编辑标签或预览窗口时，优先聚焦已有会话。
2. 新的 Markdown 和 PDF 按各自偏好打开，可选预览、直接编辑或批注、其他应用。外部应用无法打开时回退到预览并提示。DOCX 走主窗口。
3. 只需要预览时不创建主窗口。关闭最后一个窗口后进程可驻留。无可见窗口时收到 `Reopen` 创建或恢复主窗口。此时直接收到文件打开请求仍按文件分流。

主窗口首次创建或重建时，Rust 暂存所有待编辑路径并去重。前端先订阅 `editor-focus`，再调用 `take_pending_open_paths` 取走队列并切换到实时事件。窗口销毁时恢复排队。

主窗口内通过 ⌘O、最近文件或拖放打开已有预览时，复用预览转编辑的交接流程。编辑器加载成功后才能使用新的可写会话，失败时不会将只读 ID 当作编辑标签。恢复快照遇到仍在预览的文件时保留快照，提示关闭预览再试。

#### 默认应用与打开方式

「设置 → 通用」分两层。系统默认应用决定访达将文件交给谁，Yworld 的打开方式决定收到文件后如何处理。首次询问中 Markdown（`.md`、`.markdown`）和 PDF 独立可选，初始均未勾选。跳过不修改关联。仅正式标识、声明了文档类型的应用包可在用户确认后请求 `NSWorkspace` 设置关联。设置页重新读取系统状态，独立测试包禁用写入。预览窗口内按类型询问打开方式的时机见下节。

#### Dock 与最近文稿

- Rust 最近文件列表保留 20 项。升级首次启动时，若 macOS 尚无本应用的最近文稿，按从旧到新的顺序导入最近 10 个有效文档。之后在记录写入成功时通知 `NSDocumentController`，不在每次启动时重放历史。系统设置可进一步限制显示数量。
- macOS 管理 Dock 最近文稿，应用退出后固定图标仍可显示。点击系统最近文稿按系统打开事件处理。运行时的自定义菜单只补充当前预览和编辑标签、新建 Markdown 及「打开…」。同一文件可同时属于最近文稿和当前窗口。
- Dock「打开…」优先复用会话，新 Markdown 和 PDF 进入预览，DOCX 进入主窗口。编辑器内的 ⌘O 保持原行为。有可用文档窗口时，文件面板附在窗口上。无窗口时单独居中显示。单击 Dock 会优先聚焦尚未关闭的面板，面板关闭且没有文档窗口时恢复主窗口。
- `system_defaults`、`sync_dock_tabs` 和 `take_dock_actions` 只授权主窗口。预览没有新增写权限。

### 预览模式（macOS 首期）

**2026-12-16 已验收**。本地版本 `0.2.3-beta`。覆盖范围与未验证平台见[发布核验](./RELEASE_macOS.md)。

`preview.html` 与 `src/preview/` 构成独立的 TypeScript 入口。通过 `preview_ready` 获取只读会话，加载或出错后调用 `preview_show`。隐藏中的 WKWebView 不能等待首个动画帧。进入编辑或批注时，`open_in_editor` 等待主窗口加载目标标签并通过 `editor_painted` 确认，成功后关闭预览。交接失败、取消或超时（15 秒）时保留预览。

- Markdown 使用 `preview_refresh` 读取文档并检测外部修改。刷新时尽量保持阅读位置，读取失败时保留上次成功加载的内容。交接沿用已加载版本，外部变化仍受保存冲突检查保护。
- PDF 按需加载独立阅读器。Rust 通过 `read_file_bytes` 提供二进制内容，预览上限 64 MiB。支持连续阅读、跳页、缩略图、缩放、选字、按权限复制、按页查找及密码重试。每个窗口独立管理 Worker。PDF 外部修改后需重新打开。
- 正文与缩略图显示已有的批注及表单外观，便签可点开阅读。表单外观缺失或过时可能导致漏显、显示旧值。预览不允许填写、写回或执行文档动作。需密码的 PDF 暂不支持交接至批注，密码仅用于本次预览。签名提示不验证证书或签名有效性。
- 编辑器和预览共用 Front Matter 切分、空格图片修复、HTML 合并与白名单构建。大纲先从 mdast 找标题，再用 ATX 源行保留原文和行首偏移。围栏、缩进代码、HTML、脚注定义与生成的脚注标题都不占序号。内部目标从 0 开始。预览复用编辑器的标题树，保留标题原有编号。箭头只折叠分支，点击标题跳转，长标题单行省略并提供完整提示。详见 [解析差异](./PREVIEW_PARSE_DIFF.md)。
- Markdown 先经 remark-parse 和 remark-gfm。转换到 HTML 树前重建允许的片段，其他 HTML 转成可见文本。rehype-sanitize 只保留受控属性，标题和脚注使用独立 ID。布局与主应用共用 `styles/theme.css`，跟随系统浅深色。查找按块遍历文本节点，最多标记 1,000 处，跨行内节点分别包裹，关闭和换页时清理。缩放范围 60% 到 250%，保存在本地。
- 图片进入视口附近才加载。本地图片通过 `preview_image` 复用 Rust 的 `resolve_markdown_asset`，校验归属、类型和大小后由 `ywasset` 按窗口提供。支持 PNG、JPEG、GIF、WebP、AVIF、BMP，单张最多 32 MiB。切换文件与销毁窗口时撤销授权。预览没有全局 asset 授权和 Opener 插件权限。
- 仅在点击时把 HTTP(S) 和 mailto 交给 `preview_external`，锚点在文档内定位。相对文档链接由 `preview_navigate` 解码、检查扩展名并规范化路径，再检查实际目标。只接受 Markdown 和 PDF 普通文件。历史路径留在 Rust。已打开的编辑标签或其他预览优先聚焦。拖入预览按预览窗口的规则处理，不触发系统打开偏好。
- Rust 按类型读写应用数据目录下的 `open-preferences.json`。系统首次打开某类文件时，前端在 `preview_show` 完成后的首个可见帧调用 `preview_prompt`。Rust 在同一把锁内检查并记录该类型是否已询问，避免多个窗口重复显示询问条。预览、稍后再说和关闭保留预览模式。直接编辑立即交接。主窗口「设置 › 通用 › 打开方式」通过 `get_open_preferences` 和已有的 `set_open_preference` 读写两种类型。应用内打开不受其影响。
- `pnpm build:vite` 在 Vite 构建后执行 `scripts/check-preview-entry.mjs`。以 manifest 静态 JS 图去重求和，gzip 按文件分别压缩。上限为原始 220,000 字节、gzip 70,000 字节。剩余空间以实际构建输出为准。CSS 和动态块分别报告。预览不得静态引入主窗口、编辑器或 PDF 引擎。预览及按需 PDF 阅读器分别检查依赖图，体积与同机实测见[原生性能对照](./PREVIEW_RELEASE_BASELINE.md)。

### 代码目录

采用单仓库、单个 Tauri 应用，先按功能模块组织代码，不为追求抽象提前拆分多个 npm package 或 Rust crate。

```text
src/
  app/                 # 应用入口、路由、全局状态
  components/          # 通用 UI 组件
  features/
    markdown/          # Markdown 编辑功能
    docx/              # DOCX 功能
    pdf/               # PDF 功能
  core/                # 文档会话、引擎接口、状态管理
  services/            # 前端 IPC 封装
src-tauri/src/
  commands/            # Tauri commands
  file_service/        # 文件读写、指纹、原子保存
  recovery/            # 快照与恢复
  lib.rs
  main.rs
tests/                 # 单元、集成和 E2E 测试
fixtures/              # 可公开分发的小型测试文件
docs/                  # 必要的架构决策与测试说明
.cursor/rules/         # Cursor 项目规则
```

只有当模块确实需要独立复用、独立构建或独立测试时，才拆分 package 或 crate。

### 引擎公共接口

公共接口只定义确实适用于三种格式的能力。格式特有操作放在对应引擎接口中。

```ts
type EngineKind = 'markdown' | 'docx' | 'pdf';
type DocumentStatus =
  | 'loading' | 'clean' | 'dirty' | 'saving'
  | 'conflict' | 'recovering' | 'error' | 'closing';

interface DocumentCapabilities {
  canSearch: boolean;
  canGetOutline: boolean;
  canSelectText: boolean;
  canEditText: boolean;
  canAnnotate: boolean;
  canExport: boolean;
  canManagePages: boolean;
}

interface DocumentEngine {
  readonly kind: EngineKind;
  open(container: HTMLElement, file: OpenedFile): Promise<void>;
  activate(): Promise<void>;
  deactivate(): Promise<void>;
  dispose(): Promise<void>;
  getCapabilities(): DocumentCapabilities;
  getStatus(): DocumentStatus;
  isDirty(): boolean;
  save(): Promise<SaveResult>;
  getOutline(): Promise<OutlineItem[]>;
  getText(scope: 'all' | 'selection'): Promise<string>;
  getSelection(): SelectionInfo | null;
}
```

该接口是实现边界，不要求所有引擎实现相同的格式特有功能。具体类型以 M0 的真实 API 为准。

## 5. 文档引擎规则

### Markdown

- 使用 Milkdown Crepe 7.25 与 CodeMirror 6。Crepe 打开 `preserveSource`：未编辑时交还原文，只重写改过的块。
- Front Matter 单独保留，不作为普通正文编辑。
- 图片显示地址与 Markdown 原文分开。支持 HTTP/HTTPS、`data:image`、相对当前文件目录的路径、上级目录、本地绝对路径和 `file://`。中文、空格用尖括号或百分号编码；未转义空格由编辑器补成图片节点，不改未编辑原文。粘贴图片写入文档旁的 `assets/`，Markdown 里记相对路径。
- 打开时保留原始字节、编码、BOM 和换行风格。
- 未修改时不写盘。加载、光标和选区不标为未保存；撤销回原文后恢复已保存；保存成功后更新基准，保存失败仍为未保存。
- 编辑器不支持的语法必须保留为源码片段，不得静默删除。
- 保存前用全文和基准比较。无法无损保留原编码时，提示用户另存为 UTF-8。
- HTML 仍以原文为唯一数据。行内 `span`、`mark`、`u`、`sub`、`sup`、`kbd` 用装饰显示样式，文字仍可编辑。完整片段里的 `div`、`details`、`summary`、`video`、`audio`、`img`、`table`（含表头、表体和单元格），以及其中的段落、标题和粗斜体会重建成白名单 DOM。单独成段的 HTML 图片在版心内居中。被解析拆开的 `audio`、`video`、`table` 会在显示前拼回一个片段，不改原文。`iframe` 只接受 `http:` / `https:`，并强制空 `sandbox`。`script`、事件属性和危险 URL 保持源码，不执行。
- 链接引用定义仍参与链接解析，并在原文位置显示出来。脚注引用在鼠标悬停时显示脚注正文。
- Mermaid 与块级 LaTeX 仍以代码块源码为准，不单独保存图形。打开文件时默认只显示预览，需要时再切回源码。Mermaid 预览可上下或左右查看、全屏、缩放和平移。语法错误会显示 Mermaid 的报错原文。普通代码块仍直接显示源码。
- 浅色使用官方 Crepe 调色板，深色使用 Crepe Dark。两套变量按应用主题分开，不叠在同一个选择器上。切换主题不重建编辑器，也不改解析和保存。代码块在深色下使用 CodeMirror One Dark，源码模式同时切换。
- 大纲只收集围栏代码以外的 ATX 标题。代码块中的 `#` 注释、缩进代码，以及 HTML 白名单渲染出的标题，不进入大纲，跳转时也不把它们算进序号。

### DOCX

必须分别验证三种能力：

- **保留**：导出后 OOXML 内容和部件是否仍存在。
- **渲染**：文档是否正确显示，版式是否可接受。
- **编辑**：指定编辑操作是否能安全修改并导出。

要求：

- 默认只读。只有通过测试的能力才能加入编辑白名单。
- 初始编辑白名单候选：普通文本、段落样式、列表、常规表格和图片。
- 修订、批注、脚注、文本框、内容控件和复杂图形不默认支持编辑。
- 不承诺未知元素在任意编辑后原样保留。
- 编辑可能影响不支持内容时，拒绝操作或提示并保持只读。
- 首次写入前备份原文件。
- 每项编辑能力都必须通过导出、Microsoft Word 重新打开和内容检查；出现修复提示或关键内容丢失即不得开放。
- 如果 SuperDoc 不满足只读渲染要求，明确提示限制或交由外部应用打开，不临时自研 OOXML 往返层。

### PDF

- 使用 EmbedPDF / PDFium，按页渲染并虚拟化滚动。
- 支持阅读、缩放、文本选择、搜索、书签大纲、缩略图和标准批注。
- 高亮、下划线、便签和手写批注必须写入标准 PDF Annotation，并在 Acrobat、macOS 预览等外部阅读器中验证。
- 默认使用 `incremental` 增量保存；`rewrite` 完整重写不用于普通保存。
- 修改已签名 PDF 后提示文档已修改；保留原签名字节不代表修改后的文件仍是未修改状态。
- 支持输入密码打开，不提供密码破解、加密或解密功能。
- 不执行 PDF JavaScript 或自动启动动作；不做正文重排和 OCR。
- 页数不是唯一性能指标，同时测量文件大小、页面复杂度、内存峰值和保存耗时。

## 6. 文件服务与数据安全

### 文件版本与冲突检测

打开文件时记录：

- `sizeBytes`：文件大小。
- `modifiedAtNs`：可用时记录高精度修改时间。
- `sha256`：文件内容摘要。

保存前重新计算文件指纹。大小和修改时间只用于快速检查，SHA-256 用于内容一致性判断。发现外部修改时不得静默覆盖，用户可选择重新加载、另存为或保留当前编辑副本。

### 原子保存

1. 对同一文档会话加保存锁，并记录本次保存的编辑版本。
2. 保存前检查目标文件指纹；存在冲突则停止保存。
3. 在目标文件同目录创建唯一临时文件。
4. 写入完整内容并刷盘。
5. 尽可能保留原文件权限及必要元数据。
6. 使用平台适配的原子替换方式提交文件。
7. 重新计算保存后的文件指纹。
8. 只有本次保存期间没有新编辑，才将文档标记为 `clean`。
9. 保存失败时保留原文件和内存中的未保存内容，并返回明确错误。

macOS 和 Windows 必须分别测试替换已有文件、权限不足、磁盘空间不足和异常退出。不得通过先删除原文件再重命名的方式冒险覆盖。

### 备份与恢复

- DOCX/PDF 首次真实写盘前备份原文件。
- 恢复快照按文件会话管理。每个文件只保留最新一份，不同文件不得互相覆盖。
- 应用启动时检测可恢复快照，并比较快照对应的源文件指纹。
- 源文件已变化时进入冲突恢复流程，不自动覆盖。
- 保存成功，或用户关闭该文件会话（含选择不保存），删除这个文件的快照。
- 只有进程在关闭会话之前退出时，快照才留到下次启动。
- 快照和备份存放在应用私有目录，设置访问权限、保留策略和清理入口。
- 关闭标签时：已保存直接关闭。未保存，或处于冲突、保存失败、正在保存时，先询问保存、不保存或取消。保存失败则不关闭。

### IPC 与资源限制

- 元数据使用普通 IPC；文件内容使用 Tauri 二进制 IPC，不使用 Base64。
- 大文件根据 M0 测量结果决定一次性传输或分块传输。
- 对异常文件大小、压缩比、条目数、解析深度和解析耗时设置限制。
- 文件解析失败、引擎异常或用户取消操作不得写入源文件。

## 7. 安全要求

- 使用最小权限 Tauri capabilities 和严格 CSP。
- 文档内容一律视为不可信输入。
- Markdown 拒绝 `javascript:` 和非图片 Data URI。HTTP/HTTPS 图片会加载。本地图片只按解析出的那一个文件授权 asset 协议，不把整个磁盘放进范围。
- DOCX 外部关系、嵌入对象和宏类内容不自动加载或执行。
- PDF JavaScript、Launch Action 和富媒体不自动执行。
- 日志不记录文档正文、API Key 或不必要的完整本地路径。
- API Key 存储在系统钥匙串，不进入 WebView 和日志。
- 安全提示必须准确描述实际支持范围，不宣称未经验证的沙箱能力。

## 8. Cursor AI 开发规范

Cursor 用于代码实现和辅助分析；项目规则、测试和人工审查用于约束生成结果。

### 项目规则

在 `.cursor/rules/` 中维护项目规则，至少包含：

- 项目目标、技术栈和目录职责。
- TypeScript、React 和 Rust 编码规范。
- 文件保存、恢复、权限和文档保真约束。
- 测试要求及禁止事项。

### 每项开发任务的执行流程

1. 先阅读本说明及涉及模块的代码。
2. 先给出简短计划：目标、涉及文件、实现步骤和测试方式。
3. 只实现当前任务，不顺手重构无关模块。
4. 为新增逻辑补充测试。
5. 运行相关检查；涉及公共接口或文件服务时运行完整测试。
6. 汇报修改文件、实现内容、执行过的命令、测试结果和未解决风险。

### Cursor 必须遵守

- 不擅自更换核心技术栈或增加依赖。
- 不绕过类型检查、lint、测试或安全限制。
- 不虚报测试结果；未执行的测试必须明确说明。
- 不把未验证的 DOCX/PDF 能力标记为已支持。
- 不修改真实用户文档作为测试；使用专用测试样本。
- 修改文件保存、序列化、权限或 IPC 代码前，先说明影响范围和测试方案。
- 优先采用简单、局部、可回滚的实现，避免过早抽象和过度封装。

### 开发工具

| 工具/扩展 | 建议 | 用途 |
|---|---|---|
| Git | 必需 | 版本控制；每个可验证任务单独提交 |
| Node.js LTS、pnpm | 必需 | 前端开发与依赖管理；版本写入项目配置 |
| Rust stable、Tauri CLI | 必需 | Rust 后端和桌面构建；CLI 作为项目开发依赖 |
| rust-analyzer 扩展 | 推荐安装 | Rust 补全、跳转、诊断和重构 |
| ESLint 扩展 | 推荐安装 | 在 Cursor 中显示项目 lint 诊断；ESLint 本身作为项目开发依赖 |
| Prettier 扩展 | 推荐安装 | 编辑器内格式化；Prettier 本身作为项目开发依赖 |
| Tauri 扩展 | 可选 | 提供配置补全等便利，不是构建或运行项目的必要条件 |

ESLint 和 Prettier 的规则必须保存在项目中，并通过命令行和 CI 执行；不能只依赖 Cursor 个人设置。

### 项目检查命令

项目应提供并保持以下命令可用：

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
cargo test
cargo clippy
```

## 9. 测试与验收

### 必测场景

| 范围 | 验收要求 |
|---|---|
| Markdown | 未修改不写盘；源码/WYSIWYG 切换不丢内容；未知语法保留或安全回退；中文输入正常 |
| DOCX | 只读打开不改变源文件；编辑仅限白名单；Word 可重新打开且无修复提示；关键内容不丢失 |
| PDF | 批注在外部阅读器可见；增量保存正常；密码保护和已签名文件行为有明确提示 |
| 文件服务 | 保存失败不损坏源文件；外部修改不被静默覆盖；崩溃后可发现有效快照 |
| 多标签 | 同一路径不允许多个会话静默写入；切换标签不丢未保存状态；关闭未保存内容前须确认；关闭时释放会话并清掉对应恢复快照 |
| 安全 | 恶意链接、外部资源、DOCX 嵌入对象和 PDF 主动内容不自动执行 |
| 跨平台 | macOS 和 Windows 的打开、保存、拖拽、文件关联、安装及中文输入通过测试 |

### 测试方法

- 前端单元测试：Vitest。
- Rust 单元测试：`cargo test`。
- UI 测试：Playwright；原生 Tauri 流程根据可用工具补充系统级测试。
- 文档回归：维护 Markdown、DOCX、PDF 固定样本集。
- DOCX 回归：比较 OOXML 部件、关系、媒体和关键内容，并用 Microsoft Word 检查结果。
- PDF 回归：在 Acrobat、macOS 预览等外部阅读器检查批注。
- 故障注入：测试磁盘写满、权限拒绝、外部修改、保存中退出和临时文件残留。
- 性能测试：记录启动、打开、首屏、滚动、内存峰值和保存耗时；测试不同大小与复杂度的文档。

## 10. 平台、构建与发布

- macOS 最低支持 15.0，当前在 Apple Silicon 的 macOS 15.8.4 上验证。15.0 本身尚未实机验证。
- Windows：Windows 11 x64 为主支持平台；Windows 10 是否兼容单独决定。
- 当前本地与 Beta 分发暂缓 Developer ID 签名和公证。启用后须单独验证签名、公证及下载后首次启动。
- Windows 发布评估代码签名和 SmartScreen 体验。
- 自动更新使用 Tauri updater，更新包必须签名。
- 更新私钥不得进入 Git；通过受保护的 CI Secret 管理并离线备份。
- 发布到 GitHub Releases；维护 AGPL-3.0、第三方许可证声明和安全报告渠道。
- 默认关闭遥测，不上传文档内容。

## 11. 待确定事项

- 应用 Bundle Identifier：使用反向域名格式，需确定可控域名。
- Windows 10：是否提供有限兼容支持。
- DOCX：依据 M0 测试结果确定只读范围和编辑白名单。
- Markdown：依据 M0 测试结果锁定 Milkdown 或调整为源码优先方案。
- PDF：EmbedPDF 未通过性能或互操作性要求时，再评估 PDF.js。
- 依赖版本、许可证和安装包体积：以 M0 实测结果为准。

## 12. 官方文档

- [Tauri 2](https://v2.tauri.app/)
- [SuperDoc DOCX 支持范围](https://docs.superdoc.dev/editor/docx-support/)
- [EmbedPDF 保存说明](https://www.embedpdf.com/docs/engine/documents/saving)
- [EmbedPDF 许可证](https://github.com/embedpdf/embed-pdf-viewer/blob/main/LICENSING.md)
- [Microsoft Windows 生命周期](https://learn.microsoft.com/en-us/lifecycle/products/windows-10-home-and-pro)
