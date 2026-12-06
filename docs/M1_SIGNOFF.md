# M1 签核清单（内部 Alpha，macOS-first）

**目标阶段：** M1 内部 Alpha  
**签核日期：** 2026-12-07  
**平台：** macOS（Apple Silicon）— **Windows 明确延后**（无实机环境，见下文）

---

## 范围偏差（已知）

| 项 | 产品文档 M1 | 本阶段 |
|---|---|---|
| Windows 核心流程 | 要求测试 | **延后**，代码保持平台中立 |
| DOCX 编辑 | M2 | **未做**，仅 viewing |
| 安装包签名/公证 | M2 | **未做** |

---

## 外壳与应用核心

| 项 | 状态 | 说明 |
|---|---|---|
| AppShell（多标签、最近、主题、查找/大纲侧栏） | **已验** | 默认入口；MD 多标签保活，DOCX/PDF 仅激活 tab |
| 同路径复用 `fileId` / 标签去重 | **已验** | Rust `open_path` + `mergeOpenedFiles` |
| 最近文件持久化 | **已验** | `recents.json` |
| 文件关联配置 | **已验** | `tauri.conf.json` `fileAssociations` + 启动 argv |
| 启动恢复快照 Modal | **已验** | 先写盘再开标签 + MD cache seed，与磁盘一致 |
| dirty 防抖快照 | **已验** | `write_recovery_snapshot`（约 2s）；**保存成功**后 Rust 清理该文件全部快照，避免误报「外部修改」 |
| 中/英文切换 | **已验** | `app/i18n.ts`；含文件服务面板等文案 |

## Rust 文件服务

| 项 | 状态 | 测试 |
|---|---|---|
| recents | **已验** | `recents` 模块单测 |
| `write_asset_relative` | **已验** | IPC 已接；粘贴场景后续用 |
| `atomic_write` 单测 | **已验** | `cargo test` |
| 既有指纹/冲突/恢复 | **已验** | 继承 M0；`cargo test`（9 项） |

## 引擎

### Markdown

| 项 | 状态 | 说明 |
|---|---|---|
| Front Matter 隔离编辑 | **已验** | |
| UTF-8/BOM 基线；非 UTF-8 提示 | **已验** | |
| 未修改不写盘（dirty） | **已验** | |
| 源码 CM6 语法高亮 | **已验** | |
| 表格/任务/公式/图片（Crepe 默认） | **已验** | |

### DOCX

| 项 | 状态 | 说明 |
|---|---|---|
| 只读 viewing | **已验** | SuperDoc `documentMode: viewing` |
| 标题大纲 + 查找 | **已验** | `api.info().outline`（书签回退）；侧栏查找 + 工具栏搜索；大纲可跳转 |

### PDF

| 项 | 状态 | 说明 |
|---|---|---|
| 搜索 UI + SearchLayer | **已验** | 侧栏查找联动 `searchPlugin` |
| 缩放、书签大纲 | **已验** | 工具栏缩放；PDF 内置 outline → 侧栏（无 outline 的 PDF 显示空态说明） |
| 缩略图 | **未做** | M1 未接 EmbedPDF 缩略图 UI |
| 高亮/下划线/便签/手写/文本框 | **已验** | 便签需「选择」后卡片写入；文本框双击输入 |
| `documents.download({ mode: 'incremental' })` → Rust 保存 | **已验** | 增量保存按钮 → `saveFileBytes` |
| macOS 预览批注回归 | **已验** | 增量保存后「预览」打开，批注显示正常 |

## 工程

| 项 | 状态 | 说明 |
|---|---|---|
| DOCX/PDF lazy + manualChunks | **已验** | `pnpm build:vite`：`index-Ds9Ub_4b.js` **1.5M**；`vendor-embedpdf-dmB8lBoW.js` **3.3M**；`vendor-superdoc-C4bAg64M.js` **3.2M**。仅开 MD 时体感未先拉 DOCX/PDF 引擎，首次打开对应格式再加载 |
| `pnpm lint` / `typecheck` / `test` / `build:vite` | **已验** | |
| `cargo test` / `clippy -D warnings` | **已验** | `apps/desktop/src-tauri` |

---

## Windows 延后说明

在获得 Windows 11 x64 实机后，复跑 M0/M1 清单：构建、拖拽、IME、文件关联、打开/保存/冲突/恢复。

---

## 未解风险

1. SuperDoc 大纲以 Word **标题**为主，与「书签」及 Word 导航窗格可能不完全一致。  
2. 生产资源目录仍大（含 `embedpdf` WASM、`docx-engine.es` 等大 chunk）；懒加载改善首屏执行路径，不改变磁盘总体积。  
3. 其他 PDF 阅读器（如 Acrobat）与 EmbedPDF 批注互操作性未在本阶段签核。