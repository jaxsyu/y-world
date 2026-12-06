# Developer log

Chronological notes for humans and agents. **Todo** sections track open work; move items to dated entries when done.

---

## Todo

### M1 — internal Alpha (macOS-first)

- [ ] Code-split DOCX/PDF engines (lazy load on open)
- [ ] App shell: tabs, recents, theme, basic find
- [ ] PDF: highlight tool + EmbedPDF incremental export → Rust save
- [ ] PDF: external reader annotation check (Preview / Acrobat)
- [ ] Markdown: M1 feature set per product doc (tables, save fidelity, etc.)
- [ ] DOCX: read-only preview only unless Word regression passes

### Deferred from M0

- [ ] Windows: build, DnD, IME, file association — M0-equivalent sign-off
- [ ] Bundle ID / signing strategy before public release (product doc §11)

### Environment / hygiene

- [ ] Recommended Cursor extensions (rust-analyzer, ESLint, Prettier; Tauri optional)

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