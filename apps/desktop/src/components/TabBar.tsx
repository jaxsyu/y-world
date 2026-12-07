import { useEffect, useRef } from "react";
import type { ReactNode, Ref } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { TabState } from "@/app/store";
import type { OpenedFile } from "@/core/document-engine";
import { splitFileName } from "@/core/path-label";
import { IconFocus, IconPlus, IconSettings, IconSidebar } from "./icons";

interface TabBarProps {
  locale: Locale;
  files: OpenedFile[];
  tabs: TabState[];
  activeFileId: string | null;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onActivate: (fileId: string) => void;
  onClose: (fileId: string) => void;
  onExpandStatus: (fileId: string) => void;
  plusRef: Ref<HTMLButtonElement>;
  plusOpen: boolean;
  onTogglePlus: () => void;
  onClosePlus: () => void;
  menu?: ReactNode;
  focusRef: Ref<HTMLButtonElement>;
  onFocusMode: () => void;
  settingsRef: Ref<HTMLButtonElement>;
  onSettings: () => void;
}

export function TabBar({
  locale,
  files,
  tabs,
  activeFileId,
  sidebarOpen,
  onToggleSidebar,
  onActivate,
  onClose,
  onExpandStatus,
  plusRef,
  plusOpen,
  onTogglePlus,
  onClosePlus,
  menu,
  focusRef,
  onFocusMode,
  settingsRef,
  onSettings,
}: TabBarProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const plusWrapRef = useRef<HTMLDivElement>(null);
  const nameCounts = new Map<string, number>();
  for (const file of files) {
    nameCounts.set(file.displayName, (nameCounts.get(file.displayName) ?? 0) + 1);
  }

  useEffect(() => {
    if (!plusOpen) {
      return;
    }
    const onPointer = (event: MouseEvent) => {
      if (plusWrapRef.current?.contains(event.target as Node)) {
        return;
      }
      onClosePlus();
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [onClosePlus, plusOpen]);

  useEffect(() => {
    if (!activeFileId) {
      return;
    }
    const selected = scrollRef.current?.querySelector<HTMLElement>(
      "[aria-selected='true']",
    );
    selected?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeFileId, tabs.length]);

  const moveTab = (fileId: string, direction: 1 | -1) => {
    const index = tabs.findIndex((tab) => tab.fileId === fileId);
    const next = tabs[index + direction];
    if (!next) {
      return;
    }
    onActivate(next.fileId);
    requestAnimationFrame(() => {
      scrollRef.current
        ?.querySelector<HTMLElement>(`[data-file-id='${next.fileId}']`)
        ?.focus();
    });
  };

  return (
    <header className="shell-tabbar">
      <button
        type="button"
        className="icon-btn"
        aria-pressed={sidebarOpen}
        aria-label={sidebarOpen ? t(locale, "sidebarHide") : t(locale, "sidebarShow")}
        onClick={onToggleSidebar}
      >
        <IconSidebar />
      </button>
      <div
        ref={scrollRef}
        className="shell-tabs"
        role="tablist"
        onKeyDown={(event) => {
          if (!activeFileId) {
            return;
          }
          if (event.key === "ArrowRight") {
            event.preventDefault();
            moveTab(activeFileId, 1);
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            moveTab(activeFileId, -1);
          }
        }}
      >
        {tabs.map((tab) => {
          const file = files.find((item) => item.fileId === tab.fileId);
          if (!file) {
            return null;
          }
          const selected = tab.fileId === activeFileId;
          const { stem, ext } = splitFileName(file.displayName);
          const showParent =
            (nameCounts.get(file.displayName) ?? 0) > 1 && file.parentName;
          return (
            <div
              key={tab.fileId}
              className={selected ? "shell-tab is-active" : "shell-tab"}
              role="tab"
              data-file-id={tab.fileId}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              title={showParent ? `${file.displayName} · ${file.parentName}` : file.displayName}
              onClick={() => onActivate(tab.fileId)}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                  onClose(tab.fileId);
                }
              }}
              onMouseDown={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                }
              }}
            >
              <span className="shell-tab-name">
                <span className="shell-tab-stem">{stem}</span>
                <span className="shell-tab-ext">{ext}</span>
                {showParent ? (
                  <span className="shell-tab-parent">{file.parentName}</span>
                ) : null}
              </span>
              <TabMark
                locale={locale}
                tab={tab}
                onExpand={() => onExpandStatus(tab.fileId)}
              />
              <button
                type="button"
                className="shell-tab-close"
                aria-label={t(locale, "closeTab")}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(tab.fileId);
                }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <div className="shell-tab-tools">
        <div className="shell-plus-wrap" ref={plusWrapRef}>
          <button
            ref={plusRef}
            type="button"
            className="icon-btn"
            aria-label={t(locale, "plusMenu")}
            aria-expanded={plusOpen}
            onClick={onTogglePlus}
          >
            <IconPlus />
          </button>
          {menu}
        </div>
        <button
          ref={focusRef}
          type="button"
          className="icon-btn"
          aria-label={t(locale, "focusMode")}
          onClick={onFocusMode}
        >
          <IconFocus />
        </button>
        <button
          ref={settingsRef}
          type="button"
          className="icon-btn"
          aria-label={t(locale, "settings")}
          onClick={onSettings}
        >
          <IconSettings />
        </button>
      </div>
    </header>
  );
}

function TabMark({
  locale,
  tab,
  onExpand,
}: {
  locale: Locale;
  tab: TabState;
  onExpand: () => void;
}) {
  if (tab.status === "saving") {
    return <span className="tab-saving" role="status" aria-label={t(locale, "saving")} />;
  }
  if (tab.status === "conflict") {
    return (
      <button
        type="button"
        className="tab-mark"
        aria-label={t(locale, "conflict")}
        onClick={(event) => {
          event.stopPropagation();
          onExpand();
        }}
      >
        {t(locale, "conflict")}
      </button>
    );
  }
  if (tab.status === "error") {
    return (
      <button
        type="button"
        className="tab-mark is-failed"
        aria-label={t(locale, "saveFailed")}
        onClick={(event) => {
          event.stopPropagation();
          onExpand();
        }}
      >
        {t(locale, "saveFailed")}
      </button>
    );
  }
  if (tab.dirty || tab.status === "dirty") {
    return <span className="dirty-dot" role="img" aria-label={t(locale, "dirty")} />;
  }
  return null;
}
