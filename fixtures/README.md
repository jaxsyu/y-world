# Fixtures

Small public samples for M0 spikes and tests.

## DOCX (M2 regression)

| File | Purpose |
|------|---------|
| `sample.docx` | M0/M1 baseline |
| `docx-plain.docx` | Paragraphs / heading style |
| `docx-list.docx` | Simple list lines |
| `docx-table.docx` | 2×2 table |
| `docx-unsupported-hint.docx` | Footnote — read-only policy in app |
**本地中文验收（请勿提交 Git）：** 将 `暑期实习学生安全责任承诺书(外出实习）.docx`、`自选项目模板-240603.docx` 放入本目录供 D2 对比，说明见 [docs/DOCX_CJK_LAYOUT.md](../docs/DOCX_CJK_LAYOUT.md)。

See [docs/DOCX_REGRESSION.md](../docs/DOCX_REGRESSION.md).

Markdown 兼容性样例在本地 `tests/fixtures/markdown/`，该目录不进 Git。目录存在时，Vitest 会跑源码往返；Rust 图片路径测试自带临时文件，不依赖这份样例。
