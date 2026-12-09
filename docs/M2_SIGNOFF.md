# M2 签核清单（公开 Beta，macOS-first）

**目标阶段：** M2 公开 Beta  
**签核日期：** 2026-12-07（功能验收；**不含**对外发布签名/公证）  
**平台：** macOS（Apple Silicon）— Windows 仍延后（同 M1）

---

## 范围偏差（已知）

| 项 | 产品文档 M2 | 本阶段 |
|---|---|---|
| Windows 安装包 / 签名评估 | 要求评估 | **延后**，代码保持中立 |
| macOS 签名 / 公证 | 要求 | **脚手架 + [RELEASE_macOS.md](./RELEASE_macOS.md)**，证书就绪后二期 |
| 自动更新 | 要求 | **占位文档**，未对外启用 |
| PDF 页面增删重排 | 视验证 | **未交付**，见 [PDF_PAGE_OPS.md](./PDF_PAGE_OPS.md) |
| DOCX Word 回归 | 阻塞编辑宣称 | **已通过**（D2–D8、D10，2026-12-07）— [DOCX_REGRESSION.md](./DOCX_REGRESSION.md) |

---

## DOCX 编辑

| 项 | 状态 | 说明 |
|---|---|---|
| editing + `export` → Rust 保存 | **已实现** | [`docx-engine.tsx`](../apps/desktop/src/features/docx/docx-engine.tsx) |
| 白名单 / 脚注样本只读 | **已实现** | [`edit-policy.ts`](../apps/desktop/src/features/docx/edit-policy.ts) |
| 首次写盘备份 | **继承 M0** | `cargo test` |
| Word 无修复提示（D3–D7） | **已验** | 2026-12-07，维护者 Word 复测 |
| 中文/WPS D2 版式 | **已验** | 2026-12-07，对照 WPS — [DOCX_CJK_LAYOUT.md](./DOCX_CJK_LAYOUT.md) |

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
| Acrobat 批注互操作 | **已验** | 2026-12-07（Preview 继承 M1，本阶段确认外部阅读器仍可见） |

## 工程

| 项 | 状态 |
|---|---|
| `pnpm lint` / `typecheck` / `test` / `build:vite` | **已验**（2026-12-07） |
| `cargo test` / `clippy -D warnings` | **已验**（10 项 Rust 单测） |

---

## 人工验收（2026-12-07）

| 编号 | 结果 |
|------|------|
| **D2** 中文/WPS 渲染 | **已通过** |
| **D3–D7** Word 编辑回归 | **已通过** |
| **D8** 外部修改冲突 | **已通过** |
| **D10** 脚注只读/提示 | **已通过** |
| **PDF** 批注外部可见 | **已通过** |
| **发布** 签名/公证 | **未做** — [RELEASE_macOS.md](./RELEASE_macOS.md)，对外分发前再完成 |

---

## 未解风险

1. SuperDoc 复杂 OOXML 编辑仍可能破坏内容 — 严格白名单与只读回退。  
2. **DOCX 中文公文**：D2 已通过。保存仍可能把打开时 patch（NBSP、右对齐等）写回磁盘。  
3. **DOCX 混排提前换行**（2026-12-08，未修）：空格之间的一段文字放不进当前行时整段换行，行尾留空。见 [DOCX_CJK_LAYOUT.md](./DOCX_CJK_LAYOUT.md)「未修：混排提前换行」。  
4. EmbedPDF 缩略图为 PageView 条，非独立插件；大文档性能需实测。  
5. 未签名 DMG 不适合广泛分发。