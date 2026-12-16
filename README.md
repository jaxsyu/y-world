# Yworld

A lightweight, local-first desktop document app for **macOS** and **Windows**. Yworld reads and edits **Markdown**, previews **DOCX**, and annotates **PDFs** with an emphasis on file safety, fidelity, and a calm reading experience.

**License:** [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html)

**中文说明：** [README.zh-CN.md](./docs/README.zh-CN.md)

## Status

| Phase | State |
|-------|--------|
| Environment & monorepo scaffold | Done (macOS host) |
| M0 — technical validation & engineering base | **Done** (macOS; [sign-off](./docs/M0_SIGNOFF.md)) |
| M1 — internal Alpha | **Done** (macOS, 2026-12-07; [sign-off](./docs/M1_SIGNOFF.md)) |
| M2 — public Beta | **Functional sign-off** (macOS, 2026-12-07; [sign-off](./docs/M2_SIGNOFF.md)); signing/notarization and Windows not done |
| Pre-M3 interface rebuild | **Accepted** (2026-12-08 shell; workspace layout 2026-12-11; [plan](./docs/前端界面改造方案.md)) |
| Preview, phase 1 | **Accepted on macOS** (2026-12-16, `0.2.3-beta`). [Release checks](./docs/RELEASE_macOS.md) · [Performance results](./docs/PREVIEW_RELEASE_BASELINE.md) |

## Preview on macOS

Yworld requires macOS 15 or later. Phase 1 was tested on Apple Silicon with macOS 15.8.4.

- **First launch** lets you choose Yworld as the default app for Markdown, PDF, both, or neither. You can revisit this in **Settings → General**. Separately, choose how Yworld handles each format when opened from macOS. Read-only preview is the initial choice. You can also go straight to editing or annotation, or choose another app. DOCX opens in the main window.
- **Reading** includes a collapsible Markdown outline and PDF thumbnails, search, and existing annotations. Switch to the editor to make changes. Password-protected PDFs stay in preview. Check form values in another reader if field appearances are missing or stale. Signature notices do not verify signatures.
- **Dock** shows up to 10 recent documents, subject to macOS settings, even after you quit if you keep the icon in the Dock. While Yworld is running, you can also switch to open files, create a Markdown document, or use **Open…** to preview Markdown and PDF files.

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
apps/desktop/   # Yworld Tauri app (src/, src-tauri/)
packages/       # Shared packages (only when reuse is proven)
docs/           # Product & engineering documentation
fixtures/       # Small public test documents
tests/          # Local Markdown compatibility samples; not in Git
```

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

Desktop app lives in `apps/desktop`:

```bash
pnpm install
pnpm dev
pnpm lint && pnpm typecheck && pnpm test
pnpm build
```

Rust checks (repository root):

```bash
cargo test
cargo clippy
```

## Contributing & development log

Day-by-day notes and the current task list: [DEVELOPER_LOG.md](./docs/DEVELOPER_LOG.md).

## Priority (product)

**File safety > document fidelity > reading/editing UX > feature count > AI.**

AI features are planned for M3 only, with user-supplied API keys and no default telemetry.