# M2 签核清单（公开 Beta，macOS-first）

**目标阶段：** M2 公开 Beta  
**签核日期：** _待填写_  
**平台：** macOS（Apple Silicon）— Windows 仍延后（同 M1）

---

## 范围偏差（已知）

| 项 | 产品文档 M2 | 本阶段 |
|---|---|---|
| Windows 安装包 / 签名评估 | 要求评估 | **延后**，代码保持中立 |
| macOS 签名 / 公证 | 要求 | **脚手架 + [RELEASE_macOS.md](./RELEASE_macOS.md)**，证书就绪后二期 |
| 自动更新 | 要求 | **占位文档**，未对外启用 |
| PDF 页面增删重排 | 视验证 | **未交付**，见 [PDF_PAGE_OPS.md](./PDF_PAGE_OPS.md) |
| DOCX Word 回归 | 阻塞编辑宣称 | **流程 + fixtures**；人工表见 [DOCX_REGRESSION.md](./DOCX_REGRESSION.md) |

---

## DOCX 编辑

| 项 | 状态 | 说明 |
|---|---|---|
| editing + `export` → Rust 保存 | **已实现** | [`docx-engine.tsx`](../apps/desktop/src/features/docx/docx-engine.tsx) |
| 白名单 / 脚注样本只读 | **已实现** | [`edit-policy.ts`](../apps/desktop/src/features/docx/edit-policy.ts) |
| 首次写盘备份 | **继承 M0** | `cargo test` |
| Word 无修复提示（D3–D7） | **待人工** | 填 DOCX_REGRESSION 记录表 |
| 中文/WPS D2 版式 | **待人工** | 通用打开时 patch（字体/填空 NBSP/右对齐短行/分页）；代码已就绪 — [DOCX_CJK_LAYOUT.md](./DOCX_CJK_LAYOUT.md) |

## 导出与设置

| 项 | 状态 |
|---|---|
| Markdown 导出 / HTML | **已实现** |
| PDF 副本另存为 | **已实现** |
| PDF 打印（EmbedPDF `document:print`） | **已实现** |
| 设置对话框 + 快捷键表 | **已实现** |
| Rust `pick_save_path` / `write_bytes_to_path` | **已实现** |

## 外壳

| 项 | 状态 |
|---|---|
| 命令面板 Cmd/Ctrl+Shift+P | **已实现** |
| Cmd/Ctrl+S/O/F/W | **已实现** |
| 专注模式 | **已实现** |
| PDF 缩略图（PageView） | **已实现** |
| Acrobat 批注互操作 | **待人工**（Preview 继承 M1） |

## 工程

| 项 | 状态 |
|---|---|
| `pnpm lint` / `typecheck` / `test` / `build:vite` | **已验**（2026-12-07） |
| `cargo test` / `clippy -D warnings` | **已验**（10 项 Rust 单测） |

---

## 须维护者人工验收（M2 未关闭）

在 **macOS 桌面应用**（`pnpm dev`）完成；DOCX 中文样本放 `fixtures/`（不入库的两份见 [DOCX_CJK_LAYOUT.md](./DOCX_CJK_LAYOUT.md)）。

| 编号 | 内容 | 参考 |
|------|------|------|
| **D2** | 中文/WPS **渲染**：字距、下划线填空、页数（承诺书 **2 页**）、盖章/「年 月 日」位置；自选模板章节号与字体 | DOCX_CJK_LAYOUT、DOCX_REGRESSION D2 |
| **D3–D7** | **编辑 → 保存 → Microsoft Word** 打开：无修复提示；文本/样式/列表/表格/图片符合表 | [DOCX_REGRESSION.md](./DOCX_REGRESSION.md) 记录表 |
| **D8** | 外部改文件后保存 → 冲突提示、不静默覆盖 | DOCX_REGRESSION D8 |
| **D10** | `docx-unsupported-hint.docx` 脚注：只读或明确提示 | DOCX_REGRESSION D10 |
| **PDF** | Acrobat **或** 继承 M1 的 Preview：批注在外部阅读器仍可见 | M1 签核项 |
| **发布** | 若对外分发：按 [RELEASE_macOS.md](./RELEASE_macOS.md) 签名/公证（可选二期） | — |

签核完成后：填写本文 **签核日期**、`DOCX_REGRESSION` 记录表，并将上表对应行标为 **已验**。

---

## 未解风险

1. SuperDoc 复杂 OOXML 编辑仍可能破坏内容 — 严格白名单与只读回退。  
2. **DOCX 中文公文**：打开时 patch 为通用规则；D2 **未签核**直至上表人工完成。保存可能把 NBSP/右对齐等写回磁盘。  
3. EmbedPDF 缩略图为 PageView 条，非独立插件；大文档性能需实测。  
4. 未签名 DMG 不适合广泛分发。