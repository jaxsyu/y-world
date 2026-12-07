export type Locale = "zh-CN" | "en";

const STORAGE_KEY = "yworld-locale";

const messages = {
  "zh-CN": {
    appName: "Yworld",
    openFile: "打开文件…",
    openRecent: "最近",
    noDocument: "请打开或拖入 .md / .docx / .pdf 文件。",
    closeTab: "关闭标签",
    theme: "主题",
    themeSystem: "跟随系统",
    themeLight: "浅色",
    themeDark: "深色",
    language: "语言",
    recoveryTitle: "发现未保存的快照",
    recoveryRestore: "恢复",
    recoveryDismiss: "放弃",
    recoveryConflictChanged: "源文件已在外部修改",
    recoveryConflictMissing: "源文件已不存在",
    save: "保存",
    find: "查找",
    outline: "大纲",
    loading: "正在读取文件…",
    errorPrefix: "错误",
    dirty: "未保存",
    fileServiceTitle: "文件服务",
    fileServiceWriteSnapshot: "写恢复快照",
    fileServiceRefreshList: "刷新快照列表",
    fileServiceTestSave: "测试保存（当前内容）",
    fileServiceSelectFile: "请先选择文件",
    fileServiceSnapshotWritten: "已写入恢复快照",
    fileServiceSnapshots: "快照",
    fileServiceNone: "无",
    fileServiceSaveOk: "保存成功",
    fileServiceSaveRejected: "保存被拒",
    encodingError:
      "无法以 UTF-8 无损打开此文件。请在外部转换为 UTF-8 或使用另存为 UTF-8。",
    markdownWysiwyg: "所见即所得",
    markdownSource: "源码（CM6）",
    markdownFeatures: "表格 / 任务 / 公式 / 图片（Crepe 默认）",
    docxReadonlyHint:
      "只读预览。侧栏「大纲」来自 Word 标题；无标题时回退书签。侧栏「查找」与 SuperDoc 工具栏搜索均可。",
    docxEditingHint:
      "可编辑：普通文本、段落样式、列表、常规表格与图片（见文档编辑白名单）。保存将写回原文件；首次保存会自动备份。",
    docxUnsupportedReadonlyHint:
      "此文档含当前不支持安全编辑的内容（如脚注），已强制只读。请在外部 Word 中修改。",
    outlineEmpty:
      "此文档没有可导航的大纲（DOCX 需标题样式 / 书签；PDF 需内置目录）。",
    pdfAnnotHint:
      "便签：点「便签」后在页上单击放置 → 切到「选择」→ 点击图标在旁输入文字。文本框：点「文本框」后单击或拖放，再双击输入。改完后请「增量保存」。",
    pdfToolSelect: "选择",
    pdfToolFreeText: "文本框",
    pdfNotePlaceholder: "便签文字…",
    pdfNoteSave: "写入便签",
    pdfNoteReadonly: "无法编辑此批注。",
    pdfLoading: "正在打开 PDF…",
    pdfSaveIncremental: "增量保存",
    pdfToolHighlight: "高亮",
    pdfToolUnderline: "下划线",
    pdfToolNote: "便签",
    pdfToolInk: "手写",
    pdfZoomOut: "缩小",
    pdfZoomIn: "放大",
    settings: "设置",
    settingsTitle: "设置",
    export: "导出",
    saveAs: "另存为…",
    exportMarkdown: "导出 Markdown",
    exportHtml: "导出 HTML",
    exportPdfCopy: "导出 PDF 副本…",
    printPdf: "打印 PDF",
    commandPalette: "命令面板",
    commandPalettePlaceholder: "输入命令…",
    focusMode: "专注模式",
    focusModeExit: "退出专注模式",
    shortcuts: "快捷键",
    shortcutSave: "保存",
    shortcutOpen: "打开文件",
    shortcutFind: "查找",
    shortcutCloseTab: "关闭标签",
    shortcutCommandPalette: "命令面板",
    pdfThumbnails: "缩略图",
    updatesPlaceholder: "自动更新将在签名配置完成后启用。",
    backupNote: "原文件备份与恢复快照位于应用数据目录。",
  },
  en: {
    appName: "Yworld",
    openFile: "Open file…",
    openRecent: "Recent",
    noDocument: "Open or drop a .md, .docx, or .pdf file.",
    closeTab: "Close tab",
    theme: "Theme",
    themeSystem: "System",
    themeLight: "Light",
    themeDark: "Dark",
    language: "Language",
    recoveryTitle: "Unsaved snapshots found",
    recoveryRestore: "Restore",
    recoveryDismiss: "Dismiss",
    recoveryConflictChanged: "Source file changed externally",
    recoveryConflictMissing: "Source file is missing",
    save: "Save",
    find: "Find",
    outline: "Outline",
    loading: "Loading file…",
    errorPrefix: "Error",
    dirty: "Unsaved",
    fileServiceTitle: "File service",
    fileServiceWriteSnapshot: "Write recovery snapshot",
    fileServiceRefreshList: "Refresh snapshot list",
    fileServiceTestSave: "Test save (current content)",
    fileServiceSelectFile: "Select a file first",
    fileServiceSnapshotWritten: "Recovery snapshot written",
    fileServiceSnapshots: "Snapshots",
    fileServiceNone: "none",
    fileServiceSaveOk: "Save succeeded",
    fileServiceSaveRejected: "Save rejected",
    encodingError:
      "This file is not valid UTF-8. Convert externally or save as UTF-8.",
    markdownWysiwyg: "WYSIWYG",
    markdownSource: "Source (CM6)",
    markdownFeatures: "Tables / tasks / math / images (Crepe defaults)",
    docxReadonlyHint:
      "Read-only. Outline uses Word headings (bookmarks fallback). Use sidebar Find or SuperDoc toolbar search.",
    docxEditingHint:
      "Editing enabled for plain text, styles, lists, tables, and images (whitelist). Save writes to the original file; first save creates a backup.",
    docxUnsupportedReadonlyHint:
      "This file has content we cannot edit safely (e.g. footnotes). Opened read-only; edit in Word externally.",
    settings: "Settings",
    settingsTitle: "Settings",
    export: "Export",
    saveAs: "Save as…",
    exportMarkdown: "Export Markdown",
    exportHtml: "Export HTML",
    exportPdfCopy: "Export PDF copy…",
    printPdf: "Print PDF",
    commandPalette: "Command palette",
    commandPalettePlaceholder: "Type a command…",
    focusMode: "Focus mode",
    focusModeExit: "Exit focus mode",
    shortcuts: "Shortcuts",
    shortcutSave: "Save",
    shortcutOpen: "Open file",
    shortcutFind: "Find",
    shortcutCloseTab: "Close tab",
    shortcutCommandPalette: "Command palette",
    pdfThumbnails: "Thumbnails",
    updatesPlaceholder: "Auto-update will be enabled after signing is configured.",
    backupNote: "Original-file backups and recovery snapshots live in app data.",
    outlineEmpty:
      "No outline for this file (DOCX: heading styles or bookmarks; PDF: embedded outline).",
    pdfAnnotHint:
      "Sticky note: Note tool → click page → Select tool → click icon → type in the card. Free text: Free text tool → click/drag → double-click to type. Incremental save when done.",
    pdfToolSelect: "Select",
    pdfToolFreeText: "Free text",
    pdfNotePlaceholder: "Note text…",
    pdfNoteSave: "Save note",
    pdfNoteReadonly: "This annotation cannot be edited.",
    pdfLoading: "Opening PDF…",
    pdfSaveIncremental: "Incremental save",
    pdfToolHighlight: "Highlight",
    pdfToolUnderline: "Underline",
    pdfToolNote: "Sticky note",
    pdfToolInk: "Ink",
    pdfZoomOut: "Zoom out",
    pdfZoomIn: "Zoom in",
  },
} as const;

export type MessageKey = keyof (typeof messages)["en"];

export function loadLocale(): Locale {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "zh-CN" || v === "en") {
      return v;
    }
  } catch {
    /* ignore */
  }
  return "zh-CN";
}

export function saveLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    /* ignore */
  }
}

export function t(locale: Locale, key: MessageKey): string {
  return messages[locale][key];
}