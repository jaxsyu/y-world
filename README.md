# Yworld

A lightweight, local-first desktop document app for **macOS** and **Windows**. Yworld reads and edits **Markdown**, previews **DOCX**, and annotates **PDFs** with an emphasis on file safety, fidelity, and a calm reading experience.

**License:** [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html)

**中文说明：** [README.zh-CN.md](./docs/README.zh-CN.md)

## Status

| Phase | State |
|-------|--------|
| Environment & monorepo scaffold | Done (macOS host) |
| M0 — technical validation & engineering base | **Next** |

Product scope, architecture, and engineering rules are defined in [docs/Yworld_项目开发说明.md](./docs/Yworld_项目开发说明.md) (Chinese; authoritative for now).

## Tech stack (planned)

| Layer | Technology |
|-------|------------|
| Desktop | Tauri 2 |
| UI | React, TypeScript, Vite |
| Markdown | Milkdown Crepe + CodeMirror 6 |
| DOCX | SuperDoc |
| PDF | EmbedPDF / PDFium (WASM) |
| Backend | Rust (file I/O, security, future AI gateway) |
| Tooling | pnpm monorepo, Vitest, Playwright, ESLint, Prettier |

## Repository layout

```text
apps/           # Tauri applications (desktop app will live under apps/*)
packages/       # Shared packages (only when reuse is proven)
docs/           # Product & engineering documentation
```

Application source (`src/`, `src-tauri/`) will be added during **M0** under the desktop app path (e.g. `apps/desktop`).

## Prerequisites

Pinned versions are enforced in-repo:

| Tool | Version / source |
|------|------------------|
| Node.js | see [.nvmrc](./.nvmrc) (fnm recommended) |
| pnpm | see `packageManager` in [package.json](./package.json) |
| Rust | see [rust-toolchain.toml](./rust-toolchain.toml) |

**macOS:** Xcode Command Line Tools, Apple Silicon (`aarch64-apple-darwin`).

Install **Node** with [fnm](https://github.com/Schniz/fnm), **pnpm** via [official installer](https://pnpm.io/installation), and **Rust** via [rustup](https://rustup.rs/). Do not install Node or Rust through Homebrew for this project.

Recommended editor extensions: rust-analyzer, ESLint, Prettier; Tauri extension is optional.

## Getting started

The desktop app scaffold is not in the repository yet. After M0 lands `apps/desktop`:

```bash
pnpm install
pnpm dev          # UI + Tauri dev (exact script names TBD in M0)
```

Project-wide checks (to be wired in M0):

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
cargo test
cargo clippy
```

## Contributing & development log

Day-by-day notes and the current task list: [DEVELOPER_LOG.md](./docs/DEVELOPER_LOG.md).

## Priority (product)

**File safety > document fidelity > reading/editing UX > feature count > AI.**

AI features are planned for M3 only, with user-supplied API keys and no default telemetry.