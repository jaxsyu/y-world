# M0 签核清单（macOS-first）

**签核结论：** **M0 在 macOS（Apple Silicon）上通过**，可进入 M1。  
**签核日期：** 2026-12-06  
**Bundle ID：** `app.yworld.desktop`  
**签核人 / 环境：** 本机人工冒烟 + 自动化检查（见下表）

**不在 M0 范围内（明确延后）：** Windows 全量验证；PDF 高亮批注 UI + incremental 导出写盘；DOCX 编辑；安装包签名/公证。

---

## 工程基础

| 项 | 状态 | 说明 |
|---|---|---|
| `apps/desktop` Tauri 2 + React + TS + Vite | 通过 | `pnpm dev` / `pnpm build` |
| 根 `pnpm lint` / `typecheck` / `test` / `build` | 通过 | 透传 `@yworld/desktop` |
| `cargo test` / `cargo clippy -D warnings` | 通过 | workspace `apps/desktop/src-tauri` |
| `pnpm-lock.yaml` + `Cargo.lock` | 已提交 | 依赖锁定见下表 |
| AGPL `LICENSE` + `.cursor/rules/` | 完成 | |
| `fixtures/` 样本 | 完成 | `sample.md` / `sample.docx` / `sample.pdf` |

### 锁定版本（摘要）

| 包 | 版本 |
|---|---|
| `@tauri-apps/api` | ^2.4.0（CLI ^2.5.0） |
| `@milkdown/crepe` | 7.23.1 |
| `superdoc` | 2.38.0 |
| `@embedpdf/react` / `@embedpdf/engine` | 3.6.0 |
| `react` | 19.1.0 |
| `vite` | 8.4.1 |
| `tauri` (Rust) | 2.13.0 |
| `yworld-desktop` crate | 0.1.0 |

**引擎结论（M1 输入）：**

- **Markdown：** 继续以 Milkdown Crepe + CM6 为主线；人工中文输入通过。
- **DOCX：** M1 默认 **只读（SuperDoc viewing）**；编辑白名单待 Word 回归后再开。
- **PDF：** 继续 EmbedPDF 3.6；M1 需接批注工具、incremental export → Rust 保存，并做外部阅读器回归。

---

## 平台验证（macOS）

| 项 | 状态 | 备注 |
|---|---|---|
| 窗口启动 | 通过 | `pnpm dev` 本机确认 |
| 文件选择 | 通过 | `pick_open_files` |
| 拖拽打开 | 通过 | `register_paths` |
| 中文输入法 | 通过 | Markdown spike 人工验证 |

## 引擎 Spike

### Markdown（Milkdown Crepe + CM6）

| 项 | 状态 |
|---|---|
| WYSIWYG 编辑 | 通过 |
| 源码模式切换 | 通过 |
| 中文输入 | 通过（人工） |
| 保真样本 | 通过（内置样本按钮） |
| 降级方案 | 未触发；若 M1 回归失败 → 源码优先（产品文档 §11） |

### DOCX（SuperDoc）

| 项 | 状态 |
|---|---|
| 只读渲染（viewing） | 通过（`fixtures/sample.docx`） |
| 保留 / 编辑边界 | M0 未测编辑；**M1 仅只读** 直至 Word 回归 |
| 许可证 | SuperDoc **AGPL-3.0**（与产品一致） |

### PDF（EmbedPDF 3.6）

| 项 | 状态 |
|---|---|
| 阅读 / 滚动 | 通过（人工） |
| 文本选择 | 通过（`SelectionLayer`；`fixtures/sample.pdf`） |
| 搜索 plugin | 已注册；M1 补 UI |
| 标准批注 | **受限** — `AnnotationLayer` 已挂载，高亮工具栏未接 |
| incremental 写盘 | **受限** — UI 占位；M1 接 export API + `save_file_bytes` |
| 外部阅读器批注验证 | **未测**（依赖上一项） |
| WASM / 前端 `dist` 体积 | ~39 MB 未压缩资源；M1 做按格式懒加载 |
| 许可证 | 组件 **Apache-2.0**；[商业许可说明](https://github.com/embedpdf/embed-pdf-viewer/blob/main/LICENSING.md) |

## Rust 文件服务

| 项 | 状态 | 测试 |
|---|---|---|
| SHA-256 + 元数据指纹 | 通过 | `cargo test` |
| 冲突检测 | 通过 | 单测 + **人工**（编辑 `sample.md` 后外部修改再保存，界面报冲突） |
| 原子写入 | 通过 | `cargo test` |
| DOCX/PDF 首次备份 | 通过 | `cargo test` |
| 恢复快照 | 通过 | `cargo test` + UI 写快照 |
| 二进制 IPC | 通过 | `Vec<u8>`，非 Base64 |

## 安全（M0 基线）

- Tauri capabilities：`core` + `dialog` + `opener`（最小集）
- CSP：已配置于 `tauri.conf.json`
- 路径：前端仅 `fileId`，路径留在 Rust

## Windows（延后）

| 项 | 状态 |
|---|---|
| 构建 / 安装包 / 拖拽 / 文件关联 / 中文输入 | **未测** — 需在 Windows 11 x64 复跑本清单 |

## M1 优先跟进（自 M0 遗留）

1. 按格式 **code-splitting**（SuperDoc + EmbedPDF 懒加载）。
2. 产品外壳：多标签、最近文件、主题、查找。
3. PDF：高亮批注 + incremental 保存 + 预览/Acrobat 回归。
4. EmbedPDF `incremental` export → `save_file_bytes`。
5. Windows M0 等价签核（或记录差异）。

## 未解风险

1. 生产包体积偏大（见上）。
2. PDF 程序化导出 API 需对齐 EmbedPDF v3。
3. DMG 签名/公证（M2）。