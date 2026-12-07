# DOCX 回归清单（M2 闸门）

依据 [Yworld_项目开发说明.md](./Yworld_项目开发说明.md) §5：每项编辑能力须在 **SuperDoc editing** 下修改 → `export({ triggerDownload: false })` → **Microsoft Word** 重新打开验证。

## 通过标准

- Word 打开时**无**「修复」「转换」类提示。
- 关键内容（文本、列表层级、表格单元格、图片）肉眼可见且未丢失。
- 不支持的结构（脚注、文本框、修订等）在 Yworld 中**只读或明确提示**，导出后不静默删除未知 OOXML（允许 Word 仍保留但未在编辑器内改动的部分——以 Word 对比为准）。

## Fixtures

| 文件 | 用途 |
|------|------|
| `fixtures/sample.docx` | M0/M1 基线只读样本 |
| `fixtures/docx-plain.docx` | 普通段落与标题样式 |
| `fixtures/docx-list.docx` | 有序/无序列表 |
| `fixtures/docx-table.docx` | 常规表格 |
| `fixtures/docx-unsupported-hint.docx` | 含脚注（应触发只读或警告，不宣称可编辑脚注） |

**本地中文验收（不入库，见 [DOCX_CJK_LAYOUT.md](./DOCX_CJK_LAYOUT.md)）：** 维护者自备 `暑期实习学生安全责任承诺书(外出实习）.docx`、`自选项目模板-240603.docx` 于 `fixtures/` 做 D2 对比。

## 用例表

| ID | 能力 | 操作 | Word 验收 | 自动化 |
|----|------|------|-----------|--------|
| D1 | 保留 | 只读打开 `sample.docx`，不保存 | 源文件字节不变 | Rust 指纹单测 |
| D2 | 渲染 | viewing 模式打开各 fixture | 版式可接受（中文对照 WPS，见 DOCX_CJK_LAYOUT） | 人工 **已通过** 2026-12-07 |
| D3 | 普通文本 | editing：改字 → 保存 | 无修复提示 | 人工 **已通过** 2026-12-07 |
| D4 | 段落样式 | 应用标题/正文 | 样式名保留 | 人工 **已通过** 2026-12-07 |
| D5 | 列表 | 增删列表项 | 层级正确 | 人工 **已通过** 2026-12-07 |
| D6 | 表格 | 编辑单元格 | 表格完整 | 人工 **已通过** 2026-12-07 |
| D7 | 图片 | 打开含图 docx（若有） | 图片仍在 | 人工 **已通过** 2026-12-07 |
| D8 | 冲突 | 外部改文件后保存 | UI 报冲突，不覆盖 | 人工 **已通过** 2026-12-07 + `cargo test` |
| D9 | 备份 | 首次写盘 | `app_data/backups` 有 `.backup` | `cargo test` |
| D10 | 脚注/修订 | 打开 `docx-unsupported-hint.docx` | 只读或提示 | 人工 **已通过** 2026-12-07 |

## 白名单配置

运行时策略见 [`apps/desktop/src/features/docx/edit-policy.ts`](../apps/desktop/src/features/docx/edit-policy.ts)。

- `defaultEditingEnabled: true` — D3–D7 已于 2026-12-07 签核，编辑默认开启。
- 检测到 `unsupported-features` 文档特征时强制只读（见 `shouldForceReadOnlyDocx`）。

## 导出步骤（人工）

1. `pnpm dev`，打开 fixture。
2. 编辑后点击「保存」或开发菜单导出。
3. 在 Word 中打开保存后的文件，对照上表勾选。

## 记录

| 日期 | 执行人 | D2 | D3–D7 | D8 / D10 | 备注 |
|------|--------|----|--------|----------|------|
| 2026-12-07 | 维护者 | 通过 | 通过 | 通过 | 不含 macOS 签名/公证 |