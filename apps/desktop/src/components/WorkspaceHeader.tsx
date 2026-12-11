import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { TabState } from "@/app/store";
import type { OpenedFile } from "@/core/document-engine";
import logoUrl from "@/assets/yworld-logo.png";
import {
  IconArrowOut,
  IconChevronDown,
  IconClose,
  IconOutline,
  IconPlus,
  IconSidebar,
} from "./icons";
import { formatMark, headerSaveStatus } from "./workspace-file";

interface WorkspaceHeaderProps {
  locale: Locale;
  files: OpenedFile[];
  tabs: TabState[];
  activeFileId: string | null;
  onActivate: (fileId: string) => void;
  onCloseFile: (fileId: string) => void;
  onOpen: () => void;
  onNewMarkdown: () => void;
  onNewDocx: () => void;
  onExpandStatus: () => void;
  fileSidebarOpen: boolean;
  onToggleFileSidebar: () => void;
  outlineOpen: boolean;
  onToggleOutline: () => void;
}

export function WorkspaceHeader({
  locale,
  files,
  tabs,
  activeFileId,
  onActivate,
  onCloseFile,
  onOpen,
  onNewMarkdown,
  onNewDocx,
  onExpandStatus,
  fileSidebarOpen,
  onToggleFileSidebar,
  outlineOpen,
  onToggleOutline,
}: WorkspaceHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const openItems = useMemo(
    () =>
      tabs.flatMap((item) => {
        const opened = files.find((file) => file.fileId === item.fileId);
        return opened ? [{ tab: item, file: opened }] : [];
      }),
    [files, tabs],
  );
  const active = openItems.find((item) => item.file.fileId === activeFileId);
  const status = active ? headerSaveStatus(locale, active.tab) : null;

  useEffect(() => {
    if (!activeFileId) {
      return;
    }
    tabsRef.current
      ?.querySelector<HTMLElement>("[aria-selected='true']")
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeFileId, openItems.length]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onPointer = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) {
        return;
      }
      setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const closeAnd = (run: () => void) => {
    setMenuOpen(false);
    run();
  };

  return (
    <header className="ws-header">
      <div className="ws-header-brand">
        <img className="ws-logo" src={logoUrl} alt="" />
        <span className="ws-brand-name">{t(locale, "appName")}</span>
        <button
          type="button"
          className="ws-sidebar-toggle"
          aria-pressed={fileSidebarOpen}
          aria-label={
            fileSidebarOpen
              ? t(locale, "fileSidebarHide")
              : t(locale, "fileSidebarShow")
          }
          onClick={onToggleFileSidebar}
        >
          <IconSidebar />
        </button>
      </div>
      <div ref={tabsRef} className="ws-filetabs" role="tablist">
        {openItems.map(({ file }) => {
          const selected = file.fileId === activeFileId;
          return (
            <div
              key={file.fileId}
              className={selected ? "ws-filetab is-active" : "ws-filetab"}
            >
              <button
                type="button"
                className="ws-filetab-main"
                role="tab"
                aria-selected={selected}
                title={file.parentName || file.displayName}
                onClick={() => onActivate(file.fileId)}
              >
                <span className={`ws-current-type is-${file.format}`}>
                  {formatMark(file.format)}
                </span>
                <span className="ws-current-title">{file.displayName}</span>
              </button>
              {selected ? (
                <button
                  type="button"
                  className="ws-outline-btn"
                  aria-pressed={outlineOpen}
                  aria-label={
                    outlineOpen
                      ? t(locale, "sidebarHide")
                      : t(locale, "sidebarShow")
                  }
                  onClick={onToggleOutline}
                >
                  <IconOutline />
                </button>
              ) : null}
              <button
                type="button"
                className="ws-filetab-close"
                aria-label={t(locale, "closeTab")}
                onClick={() => onCloseFile(file.fileId)}
              >
                <IconClose />
              </button>
            </div>
          );
        })}
      </div>
      {status ? (
        status.kind === "danger" ? (
          <button
            type="button"
            className={`ws-save is-${status.kind}`}
            onClick={onExpandStatus}
          >
            <span className="ws-save-dot" />
            <span>{status.label}</span>
          </button>
        ) : (
          <p className={`ws-save is-${status.kind}`}>
            <span className="ws-save-dot" />
            <span>{status.label}</span>
          </p>
        )
      ) : null}
      <div className="ws-actions">
        <button
          type="button"
          className="ws-action ws-action-secondary"
          onClick={onOpen}
        >
          <IconArrowOut />
          <span>{t(locale, "openFileAction")}</span>
        </button>
        <div className="ws-new" ref={menuRef}>
          <button
            ref={menuButtonRef}
            type="button"
            className="ws-action ws-action-primary"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <IconPlus />
            <span>{t(locale, "newDocument")}</span>
            <IconChevronDown />
          </button>
          {menuOpen ? (
            <div className="ws-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="ws-menu-item"
                onClick={() => closeAnd(onNewMarkdown)}
              >
                <span className="ws-current-type is-markdown">M</span>
                <span>{t(locale, "newMarkdownDoc")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ws-menu-item"
                onClick={() => closeAnd(onNewDocx)}
              >
                <span className="ws-current-type is-docx">D</span>
                <span>{t(locale, "newWordDoc")}</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
