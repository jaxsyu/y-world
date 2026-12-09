# DOCX 中文/WPS 版式（M2 进行中）

**状态：** D2 **已通过**（2026-12-07，维护者对照 WPS）。打开时仍是通用 OOXML patch，不改未保存的原文件。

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

## 已知差距（D2 已接受）

### 1. 下划线填空段 + 两端对齐

**现象：** 如「实训项目内容为：________」，Normal `w:jc=both` 下，SuperDoc 把 **长串普通空格 + `w:u`** 当成可拉伸间隙，空档远大于 Word/WPS。

**根因：** SuperDoc 2.38 没有 Word 那种「只略微撑开词间空格」的排版开关（上游 CJK 断行仍在 [docx-editor#3884](https://github.com/superdoc/docx-editor/issues/3884)）。应用层不能改它的行内分配算法。

**当前做法：** 打开时把「带下划线、且至少 8 个、且全是空格」的 run 换成 NBSP。保存时编辑器可能把 NBSP 写回；Word 仍显示下划线，填空宽度可能比 Word 略短。

维护者于 2026-12-07 对照 WPS 接受当前效果。保存仍可能把 NBSP 写回。

### 2. 分页与右对齐短行

**现象：** WPS 两页的承诺书在 SuperDoc 曾排成三页，「年 月 日」落在下一页。

**处理（通用）：** `rightAlignSpacePaddedLines`、`dropEmptyHeadingParagraphs`、`extendOverflowPunctuationMargin` — 行首空格顶右、去掉无字 16pt 空段、为「。」等留出页边悬挂空间。

承诺书页数与盖章/日期位置已在 D2 通过。若其它文档的句号仍单独成行，再收紧 `extendOverflowPunctuationMargin` 的条件。

### 3. 其它已知差距

- 自选模板正文部分 run 仍可能走 Times/Liberation，与样式「微软雅黑/仿宋」不完全一致。
- 其它长文档须 **逐页** 与 Word/WPS 对比（D2）。

## 未修：混排提前换行（2026-12-08）

**状态：** 未修。D2 签核之后、进入 M3 前复现。应用层没有不改正文的修法。

**现象：** 编辑普通段落时，没有输入换行，行尾仍会空出一大截再换到下一行。WPS / Word 会把这一行写满。中文、英文、中英混排都会出现。典型断点在拉丁片段之后，例如一行停在 `markdown、docx、PDF`，下一行才从「格式…」开始；或一行停在 `PDF`，下一行才从「文件…」开始。下一行若是更长的中文，又可以写满。

**根因：** SuperDoc 2.38 按空格把文字切成块。一块放不进当前行剩余宽度时，整块挪到下一行；块本身比整行短时，不会在块内按字再拆。`、` 这类全角标点不会把块切开，所以 `markdown、docx、PDF` 是一整块。本地用同一段文字量过：行宽约 554px，该块只占约 153px，后面约 400px 是空的；下一行中文可以排到约 542px。

**已排除：**

- CSS `word-break`：行已经由排版引擎拆成独立行盒，样式不能把下一行的字拉回来。
- 段落 `w:wordWrap` / `w:kinsoku`：引擎忽略这两项，版式不变。
- 零宽空格、软连字符：不构成断点。
- 每个字之间插入普通空格（可用负字距把空格压到看不见）：行能写满，但 `getText`、查找、复制和保存都会带上这些空格。
- 改已画好的行 DOM：下一次输入会按引擎结果重排；点击命中的仍是引擎原来的行，光标对不上看到的字。

上游 CJK 断行仍见 [docx-editor#3884](https://github.com/superdoc/docx-editor/issues/3884)。要和 WPS 一样「这一行还有位置就放下一个字」，需要引擎在剩余宽度里按字断开，而不是整块换行。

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