# Developer log

Chronological notes for humans and agents. **Todo** sections track open work; move items to dated entries when done.

---

## Todo

### M2 — public Beta (macOS-first)

- [x] DOCX regression doc + fixtures + `edit-policy`
- [x] DOCX editing save loop (SuperDoc export → Rust)
- [x] Export / save-as IPC + Settings + command palette + focus mode
- [x] PDF thumbnails strip, print, export copy
- [x] `RELEASE_macOS.md`, `M2_SIGNOFF.md`, `PDF_PAGE_OPS.md` scaffold
- [ ] Word DOCX regression sign-off (DOCX_REGRESSION table；**D2 中文/下划线填空未过**)
- [ ] Apple signing / notarization + Tauri updater (see RELEASE_macOS.md)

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

## 2026-12-07 — DOCX 中文版式（沉淀）

**文档：** [DOCX_CJK_LAYOUT.md](./DOCX_CJK_LAYOUT.md) — 已做 patch、Open 问题（**下划线填空 + `jc=both`**）、本地验收 fixture 不入库。

**已缓解：** `contained` 关闭；Noto + `fonts.map/preload`；`docx-eastasia-theme-patch`（WPS 主题槽位、标题左对齐、章节号 `五.`→`五．`+NBSP）；`docx-superdoc-layout.css`。

**仍 Open（D2）：** 承诺书中「内容为：____」类 **下划线空 run** 在两端对齐下字距仍异常 — SuperDoc justify，待引擎或后续 OOXML 策略；M2 验收未结束。

**本地 fixture：** `暑期实习…docx`、`自选项目模板-240603.docx` 在 `.gitignore`，单测/e2e 缺文件则 skip。

---

## 2026-12-07 — DOCX toolbar search / document mode

**Fix:** 启用 `ui.search`；工具栏 `responsiveTo: 'viewport'` + `overflow: 'visible'`，`.docx-toolbar` 横向滚动；精简右侧不常用项，避免搜索/文档模式被挤进「⋯」菜单。

---

## 2026-12-07 — DOCX comments + context menu layout

**Fix:** SuperDoc `contained: true` + 主栏 flex 高度链（`min-width: 0`）；`docx-superdoc-layout.css` 限制 layers 内右键菜单按钮拉伸导致的巨型 SVG；`modules.surfaces.floating` 收窄评论/浮层默认宽度。

---

## 2026-12-07 — DOCX caret / find alignment

**Fix:** 接入官方 `@superdoc/fonts`（`superdocFonts`），替换仅 `bundled: "baseline"` 且无资产 URL 的配置，使 Calibri/Cambria 等用 Carlito/Caladea 等等宽替代参与测量与绘制；去掉 `.docx-host` 的 `contain`；DOCX 打开时由 `.docx-spike` 占满主栏滚动根，避免 `.main` 外层滚动导致 caret/搜索高亮偏移；可编辑文档直接 `documentMode: "editing"`。

**Dep:** `@superdoc/fonts@0.8.0`（WOFF2 许可证见包内 `assets/LICENSES.md`）。

---

## 2026-12-07 — M2 implementation (macOS-first)

**Delivered:** DOCX edit policy + save/export；`pick_save_path` / `write_bytes_to_path`；Markdown/HTML 导出；PDF 打印/副本/缩略图；设置与命令面板、专注模式；文档 `DOCX_REGRESSION` / `RELEASE_macOS` / `M2_SIGNOFF` / `PDF_PAGE_OPS`；版本 `0.2.0-beta.1`。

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