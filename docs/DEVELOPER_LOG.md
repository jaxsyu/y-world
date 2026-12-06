# Developer log

Chronological notes for humans and agents. **Todo** sections track open work; move items to dated entries when done.

---

## Todo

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