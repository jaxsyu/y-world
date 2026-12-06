# Developer log

Chronological notes for humans and agents. **Todo** sections track open work; move items to dated entries when done.

---

## Todo

### M0 — engineering base (macOS-first)

- [ ] Scaffold `apps/desktop` with Tauri 2, React, TypeScript, Vite
- [ ] Add `@tauri-apps/cli` and frontend tooling as **project** devDependencies (no global CLI)
- [ ] Commit `pnpm-lock.yaml`; wire `pnpm lint`, `typecheck`, `test`, `build`
- [ ] Wire `cargo test`, `cargo clippy` (and document in README when stable)
- [ ] Add minimal `.cursor/rules/` per project spec
- [ ] Add root `LICENSE` file (AGPL-3.0-or-later full text)
- [ ] Validate on macOS: window, file picker, drag-and-drop, Chinese IME
- [ ] Spike: Milkdown + CodeMirror (edit, mode switch, markdown fidelity)
- [ ] Spike: SuperDoc with real DOCX fixtures (render / preserve / edit bounds)
- [ ] Spike: EmbedPDF (read, search, annotations, incremental save)
- [ ] Prototype Rust file service: fingerprint, atomic save, conflict detection, recovery snapshot
- [ ] Record locked dependency versions and any downgrade decisions

### M0 — deferred (no Windows host yet)

- [ ] Windows build, installer smoke, drag-and-drop, file association, Chinese input
- [ ] Document Windows gaps in M0 sign-off checklist

### Environment / hygiene

- [ ] Install recommended Cursor extensions (rust-analyzer, ESLint, Prettier; Tauri optional)
- [ ] Confirm Bundle Identifier / signing approach before first release (see product doc §11)

---

## 2026-12-06

**Environment preparation (macOS, Apple Silicon)**

- Verified Xcode Command Line Tools, Git, and global `git` user identity (report-only).
- Confirmed Homebrew present; installed **fnm** 1.39.0 (prebuilt binary — Homebrew would source-build on macOS 13).
- Configured `~/.zshrc`: fnm (`--use-on-cd`), pnpm installer hooks.
- Installed Node **v26.14.0** (fnm `lts-latest`), pnpm **12.26.0**, Rust **1.100.1** via rustup (`aarch64-apple-darwin`, rustfmt, clippy).
- Skipped **git-lfs** by choice.

**Repository**

- Initialized Git; created monorepo skeleton: `package.json`, `pnpm-workspace.yaml`, `apps/`, `packages/`, `.nvmrc`, `rust-toolchain.toml`, `.editorconfig`, `.gitignore`.
- Set `license` to `AGPL-3.0-or-later` in `package.json`.

**Smoke test (system temp dir, not in repo)**

- `pnpm create tauri-app` → React + TypeScript + pnpm + Tauri 2.
- `pnpm tauri dev`: window confirmed.
- `pnpm tauri build`: `.app` and `.dmg` produced (unsigned).
- Removed temp directory; no artifacts left in the repo.

**Documentation & process**

- Reviewed [Yworld_项目开发说明.md](./Yworld_项目开发说明.md); agreed to enter **M0** with **macOS-only** short term (Windows M0 items deferred).
- Branch `cursor/dev-env-foundation`: initial commit with scaffold + product doc.
- Added `README.md` (root), `docs/README.zh-CN.md`, and `docs/DEVELOPER_LOG.md` (English; bilingual README with cross-links).

**Next session**

- Start M0 desktop scaffold under `apps/desktop`.