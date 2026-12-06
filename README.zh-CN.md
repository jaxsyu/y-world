# Yworld

面向 **macOS** 与 **Windows** 的轻量桌面文档应用，强调本地优先与文件安全。首期支持 **Markdown** 编辑、**DOCX** 高保真预览、**PDF** 阅读与标准批注。

**许可证：** [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html)

**English:** [README.md](./README.md)

## 当前状态

| 阶段 | 状态 |
|------|------|
| 环境与 monorepo 骨架 | 已完成（macOS 主机） |
| M0 — 技术验证与工程基础 | **下一步** |

产品范围、架构与工程约束以 [docs/Yworld_项目开发说明.md](./docs/Yworld_项目开发说明.md) 为准。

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
apps/           # Tauri 应用（桌面端将位于 apps/*）
packages/       # 共享包（确需复用时再拆）
docs/           # 产品与工程文档
```

应用源码（`src/`、`src-tauri/`）将在 **M0** 中落到桌面应用目录（例如 `apps/desktop`）。

## 环境要求

版本以仓库内配置为准：

| 工具 | 版本来源 |
|------|----------|
| Node.js | [.nvmrc](./.nvmrc)（推荐 fnm） |
| pnpm | [package.json](./package.json) 的 `packageManager` |
| Rust | [rust-toolchain.toml](./rust-toolchain.toml) |

**macOS：** Xcode Command Line Tools，Apple Silicon（`aarch64-apple-darwin`）。

请用 [fnm](https://github.com/Schniz/fnm)、[pnpm 官方安装](https://pnpm.io/installation)、[rustup](https://rustup.rs/) 安装对应工具；勿用 Homebrew 安装 Node 或 Rust。

推荐编辑器扩展：rust-analyzer、ESLint、Prettier；Tauri 扩展可选。

## 快速开始

桌面应用脚手架尚未入库。M0 完成后在 `apps/desktop`：

```bash
pnpm install
pnpm dev          # 具体脚本名在 M0 中定义
```

全项目检查（M0 接入）：

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
cargo test
cargo clippy
```

## 开发记录

按日记录与待办：[DEVELOPER_LOG.md](./DEVELOPER_LOG.md)（英文）。

## 产品优先级

**文件安全 > 文档保真 > 阅读与编辑体验 > 功能数量 > AI。**

AI 功能规划在 M3，用户自带 API Key，默认不做遥测。