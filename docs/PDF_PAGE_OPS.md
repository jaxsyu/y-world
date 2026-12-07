# PDF 页面增删与重排 — M2 Spike 结论

**日期：** 2026-12-07  
**范围：** 产品文档 M2「根据独立验证结果决定是否加入 PDF 页面增删与重排」。

## 调研摘要

- EmbedPDF React 3.6 提供 [`@embedpdf/react/page-edit`](../apps/desktop/node_modules/@embedpdf/react/package.json) 模块（`plugin-page-edit`），与当前 Yworld 已接入的 `stage` / `render` / `annotation` 栈并列，**未在 M1/M2 主路径中启用**。
- 页面编辑涉及 **rewrite** 保存语义与批注/书签互操作，超出 M1 已验的 **incremental** 保存路径。
- 未做 Word 级「全量互操作签核」前，开放页面删改可能导致外部阅读器差异或签名字段行为变化（产品 §5 PDF）。

## 决定

| 能力 | M2 交付 |
|---|---|
| 页面增删、重排 | **否** — 推迟至专项 spike + 外部阅读器回归通过后 |
| 缩略图导航 | **是** — `PageView` 条（[`pdf-thumbnails.tsx`](../apps/desktop/src/features/pdf/pdf-thumbnails.tsx)） |

## 若后续启用时的建议步骤

1. 在隔离分支注册 `page-edit` plugin，仅用 `fixtures/sample_copy.pdf` 试验。  
2. 对比 incremental vs rewrite 导出，在 Preview 与 Acrobat 检查批注与大纲。  
3. 通过后再暴露 UI，且默认保存策略仍优先 incremental，rewrite 需明确二次确认。