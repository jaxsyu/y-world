# DOCX 中文/WPS 版式（M2 进行中）

**状态：** D2 中文验收 **未关闭** — 打开时 **通用 OOXML patch**（非按文件名写死）；.harness/本机对比显示承诺书 **2 页** 与 WPS 一致，仍须你在 **桌面应用 + WPS** 目视签核。

## 已做（代码）

| 项 | 实现 | 说明 |
|----|------|------|
| CJK 字体度量 | `docx-fonts.ts` + `docx-font-aliases.ts` | Noto 注册 `Yworld DOCX Song/YaHei`，`map` + `preload` |
| WPS 主题槽位 | `patchDocxEastAsiaThemeFonts` | `asciiTheme/hAnsiTheme=minorEastAsia` → 显式 `w:eastAsia` + `minorHAnsi` |
| 标题两端对齐 | `patchHeadingStylesLeftAlign` | heading 样式补 `w:jc=left`，避免标题被 Normal 的 `both` 拉字距 |
| 章节号「五.」 | `patchCjkSectionLayoutXml` | 半角 `.` → 全角 `．`；`en-US` → `zh-CN`；去掉 `w:pPr/w:rPr`；序号后 NBSP |
| 下划线填空 | `freezeUnderlinedFillBlanks` | 下划线且 ≥8 个纯空格 → NBSP，避免 `jc=both` 把填空拉散；短空格与无下划线空格不动 |
| 空格顶到右侧的短行 | `rightAlignSpacePaddedLines` | 「盖章」「年 月 日」行首长空格改为 `jc=right` |
| 空的标题段 | `dropEmptyHeadingParagraphs` | 去掉无文字的 16pt 空段，避免空段占掉下一页开头 |
| 溢出标点 | `extendOverflowPunctuationMargin` | 有 `overflowPunct` 的段落右缩进放宽约 2 字，避免全角「。」独占一行把日期挤到下一页 |
| 布局 CSS | `docx-superdoc-layout.css` | 工具栏横向滚动、右键菜单图标、非 contained 分页 |
| 单测 / e2e 脚手架 | `docx-eastasia-theme-patch.test.ts`、`e2e/harness` | 本地中文 fixture 可选（见下） |

打开路径：`docx-engine.tsx` 在 `new SuperDoc` 前对字节做 **内存 patch**（**不修改磁盘上的原文件**；仅在用户 **保存/导出** 时可能把 patch 后的 OOXML 写回）。

Patch 按 **段落/run 形态** 触发（下划线长空格、行首顶格短行、空标题段、全角标点溢出等），凡结构相近的中文/WPS 公文均会套用，与具体文件名无关。

## 仍存问题（阻塞 D2 签核）

### 1. 下划线填空段 + 两端对齐（已做缓解，待目视）

**现象：** 如「实训项目内容为：________」，Normal `w:jc=both` 下，SuperDoc 把 **长串普通空格 + `w:u`** 当成可拉伸间隙，空档远大于 Word/WPS。

**根因：** SuperDoc 2.38 没有 Word 那种「只略微撑开词间空格」的排版开关（上游 CJK 断行仍在 [docx-editor#3884](https://github.com/superdoc/docx-editor/issues/3884)）。应用层不能改它的行内分配算法。

**当前做法：** 打开时把「带下划线、且至少 8 个、且全是空格」的 run 换成 NBSP。保存时编辑器可能把 NBSP 写回；Word 仍显示下划线，填空宽度可能比 Word 略短。

**仍须确认（人工 D2）：** 承诺书「实训项目内容为」下划线是否可接受；自选模板填空与字距；保存后再用 Word 打开是否仍正常。

### 2. 分页与右对齐短行（已做缓解，待目视）

**现象：** WPS 两页的承诺书在 SuperDoc 曾排成三页，「年 月 日」落在下一页。

**处理（通用）：** `rightAlignSpacePaddedLines`、`dropEmptyHeadingParagraphs`、`extendOverflowPunctuationMargin` — 行首空格顶右、去掉无字 16pt 空段、为「。」等留出页边悬挂空间。

**仍须确认（人工 D2）：** 页数与 WPS 一致；盖章/日期位置；条款末「。」是否仍偶发单独成行（非 `overflowPunct` 的段落可能仍需引擎修复）。

### 3. 其它已知差距

- 自选模板正文部分 run 仍可能走 Times/Liberation，与样式「微软雅黑/仿宋」不完全一致。
- 其它长文档须 **逐页** 与 Word/WPS 对比（D2）。

## 本地中文验收 fixture

以下两份 **不提交 Git**（含真实/院系表格内容），维护者自行放入 `fixtures/`：

| 文件 | 侧重 |
|------|------|
| `暑期实习学生安全责任承诺书(外出实习）.docx` | WPS 主题字体、下划线填空、两端对齐 |
| `自选项目模板-240603.docx` | 标题章节号、Normal 两端对齐、雅黑/仿宋 |

`pnpm test` / `e2e` 在文件缺失时跳过依赖它们的用例。

## 相关文件

- [`docx-eastasia-theme-patch.ts`](../apps/desktop/src/features/docx/docx-eastasia-theme-patch.ts)
- [`DOCX_REGRESSION.md`](./DOCX_REGRESSION.md) D2
- [`M2_SIGNOFF.md`](./M2_SIGNOFF.md)