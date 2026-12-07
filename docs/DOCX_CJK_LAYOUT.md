# DOCX 中文/WPS 版式（M2 进行中）

**状态：** D2 中文验收 **未关闭** — 部分问题已在打开时内存 patch 缓解；**下划线填空段** 仍与 Word/WPS 不一致。

## 已做（代码）

| 项 | 实现 | 说明 |
|----|------|------|
| CJK 字体度量 | `docx-fonts.ts` + `docx-font-aliases.ts` | Noto 注册 `Yworld DOCX Song/YaHei`，`map` + `preload` |
| WPS 主题槽位 | `patchDocxEastAsiaThemeFonts` | `asciiTheme/hAnsiTheme=minorEastAsia` → 显式 `w:eastAsia` + `minorHAnsi` |
| 标题两端对齐 | `patchHeadingStylesLeftAlign` | heading 样式补 `w:jc=left`，避免标题被 Normal 的 `both` 拉字距 |
| 章节号「五.」 | `patchCjkSectionLayoutXml` | 半角 `.` → 全角 `．`；`en-US` → `zh-CN`；去掉 `w:pPr/w:rPr`；序号后 NBSP |
| 布局 CSS | `docx-superdoc-layout.css` | 工具栏横向滚动、右键菜单图标、非 contained 分页 |
| 单测 / e2e 脚手架 | `docx-eastasia-theme-patch.test.ts`、`e2e/harness` | 本地中文 fixture 可选（见下） |

打开路径：`docx-engine.tsx` 在 `new SuperDoc` 前对字节做 **内存 patch**（不写磁盘，除非用户保存导出）。

## 仍存问题（阻塞 D2 签核）

### 1. 下划线填空段 + 两端对齐（优先）

**现象：** 如「实训项目内容为：________」类段落，Normal `w:jc=both` 下，SuperDoc 对含 **长串 `xml:space=preserve` 空格 + `w:u`** 的 run 做分散对齐，字距/空档远大于 Word/WPS；可能连带错误分页。

**根因（当前判断）：** SuperDoc 2.38 将填空空格参与 CJK 行末 justify 的字距分配；Word/WPS 对 `characterSpacingControl=compressPunctuation`、`useFELayout` 等与表单空 run 的处理不同。非纯字体问题。

**验收样本（本地，不入库）：**

- `fixtures/暑期实习学生安全责任承诺书(外出实习）.docx`
- `fixtures/自选项目模板-240603.docx`（正文段落、非仅「五．」标题）

**后续方向（未做）：** 升级/跟进 SuperDoc；或受限 OOXML 规范化（表单空 run → tab+leader 等，需评估保存保真）；不在未验证前默认改写用户磁盘文件。

### 2. 其它已知差距

- 自选模板正文部分 run 仍可能走 Times/Liberation，与样式「微软雅黑/仿宋」不完全一致。
- 大文档分页与 Word 逐页对比仍须人工（D2）。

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