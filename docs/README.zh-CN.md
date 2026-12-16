# Yworld

面向 **macOS** 与 **Windows** 的轻量桌面文档应用，强调本地优先与文件安全。首期支持 **Markdown** 编辑、**DOCX** 高保真预览、**PDF** 阅读与标准批注。

**许可证：** [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html)

**English:** [README.md](../README.md)

## 当前状态

| 阶段 | 状态 |
|------|------|
| 环境与 monorepo 骨架 | 已完成（macOS 主机） |
| M0 — 技术验证与工程基础 | **已完成（macOS，[签核记录](./M0_SIGNOFF.md)）** |
| M1 — 内部 Alpha | **已完成（macOS，2026-12-07，[签核记录](./M1_SIGNOFF.md)）** |
| M2 — 公开 Beta | **功能已签核（macOS，2026-12-07，[签核记录](./M2_SIGNOFF.md)）**；签名/公证与 Windows 未做 |
| 进入 M3 前的界面重构 | **已验收（2026-12-08 文档壳；2026-12-11 工作区布局，[改造方案](./前端界面改造方案.md)）** |
| 预览模式第一期 | **macOS 已验收**（2026-12-16，`0.2.3-beta`）。[发布核验](./RELEASE_macOS.md) · [性能对照](./PREVIEW_RELEASE_BASELINE.md) |

## 在 macOS 上使用预览模式

最低支持 macOS 15。本期在 Apple Silicon、macOS 15.8.4 上完成验收。

- **首次启动**时可分别勾选 Markdown 和 PDF，将 Yworld 设为系统默认应用，也可跳过。稍后可在「设置 → 通用」调整。同一页的「打开方式」单独控制 Yworld 收到这两类文件后的行为，初始为只读预览，也可直接编辑、批注或交给其他应用。DOCX 在主窗口打开。
- **阅读时**可折叠 Markdown 大纲、查看 PDF 缩略图、搜索和阅读已有批注。修改时再进入编辑器。需要密码的 PDF 暂时只能预览。表单外观缺失或过时时，请用其他阅读器核对字段值。签名提示不验证签名有效性。
- **右键 Dock 图标**可查看最近文稿，最多 10 项，数量受 macOS 设置影响。图标保留在 Dock 时，退出后也能查看。运行中还可以切换已打开的文件、新建 Markdown，或用「打开…」预览 Markdown 和 PDF。

产品范围、架构与工程约束以 [Yworld_项目开发说明.md](./Yworld_项目开发说明.md) 为准。Markdown 兼容性边界见[解析差异](./PREVIEW_PARSE_DIFF.md)。

## 技术栈（规划）

| 层级 | 技术 |
|------|------|
| 桌面 | Tauri 2 |
| 前端 | React、TypeScript、Vite |
| Markdown | Milkdown Crepe + CodeMirror 6 |
| DOCX | SuperDoc |
| PDF | EmbedPDF / PDFium（WASM） |
| 后端 | Rust（文件服务、安全、后续 AI 网关） |
| 工程 | pnpm monorepo、Vitest、Playwright、ESLint、Prettier |

## 仓库结构

```text
apps/desktop/   # Yworld 桌面应用
packages/       # 共享包（确需复用时再拆）
docs/           # 产品与工程文档
fixtures/       # 可分发测试样本
tests/          # 本地 Markdown 兼容性样例，不进 Git
```

桌面应用源码位于 **`apps/desktop/`**（`src/`、`src-tauri/`）。

## 环境要求

版本以仓库内配置为准：

| 工具 | 版本来源 |
|------|----------|
| Node.js | [.nvmrc](../.nvmrc)（推荐 fnm） |
| pnpm | [package.json](../package.json) 的 `packageManager` |
| Rust | [rust-toolchain.toml](../rust-toolchain.toml) |

**macOS：** Xcode Command Line Tools，Apple Silicon（`aarch64-apple-darwin`）。

请用 [fnm](https://github.com/Schniz/fnm)、[pnpm 官方安装](https://pnpm.io/installation)、[rustup](https://rustup.rs/) 安装对应工具；勿用 Homebrew 安装 Node 或 Rust。

推荐编辑器扩展：rust-analyzer、ESLint、Prettier；Tauri 扩展可选。

## 快速开始

桌面应用在 `apps/desktop`：

```bash
pnpm install
pnpm dev              # Tauri + Vite
pnpm lint
pnpm typecheck
pnpm test
pnpm build            # 完整 Tauri 构建（需 Rust + 平台依赖）
```

Rust 检查（仓库根目录）：

```bash
cargo test
cargo clippy
```

## 开发记录

按日记录与待办：[DEVELOPER_LOG.md](./DEVELOPER_LOG.md)（英文）。

## 产品优先级

**文件安全 > 文档保真 > 阅读与编辑体验 > 功能数量 > AI。**

AI 功能规划在 M3，用户自带 API Key，默认不做遥测。