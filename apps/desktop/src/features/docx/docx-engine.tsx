import { SuperDoc } from "superdoc";
import "superdoc/style.css";
import { useEffect, useRef } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OpenedFile, OutlineItem } from "@/core/document-engine";

interface DocxSpikeProps {
  file: OpenedFile;
  bytes: Uint8Array;
  locale: Locale;
  readOnly?: boolean;
  findQuery?: string;
  onOutlineChange?: (items: OutlineItem[]) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
}

export function DocxSpike({
  file,
  bytes,
  locale,
  readOnly = true,
  findQuery = "",
  onOutlineChange,
  onRegisterOutlineNavigator,
}: DocxSpikeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<SuperDoc | null>(null);
  const onOutlineRef = useRef(onOutlineChange);
  onOutlineRef.current = onOutlineChange;

  useEffect(() => {
    const container = containerRef.current;
    const toolbar = toolbarRef.current;
    if (!container || !toolbar) {
      return;
    }

    let cancelled = false;
    let instance: SuperDoc | null = null;

    const frame = requestAnimationFrame(() => {
      if (cancelled) {
        return;
      }
      container.replaceChildren();
      toolbar.replaceChildren();

      const blob = new Blob([new Uint8Array(bytes)], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      instance = new SuperDoc({
        selector: container,
        document: blob,
        documentMode: readOnly ? "viewing" : "editing",
        user: { name: "Yworld", email: "app@yworld.local" },
        ui: { toolbar: { container: toolbar } },
      });
      instanceRef.current = instance;

      const onReady = async () => {
        if (cancelled) {
          return;
        }
        const api = instance?.getDocumentApi();
        if (!api || !onOutlineRef.current) {
          return;
        }
        const info = await Promise.resolve(api.info({}));
        const items: OutlineItem[] = info.outline.map((entry) => ({
          title: entry.text,
          level: entry.level,
          target: entry.nodeId,
        }));
        if (items.length === 0 && api.bookmarks) {
          const bookmarks = await Promise.resolve(api.bookmarks.list());
          if (
            !cancelled &&
            bookmarks.items.length > 0 &&
            onOutlineRef.current
          ) {
            onOutlineRef.current(
              bookmarks.items.map((entry) => ({
                title: entry.name,
                level: 1,
              })),
            );
          }
          return;
        }
        onOutlineRef.current(items);
      };
      instance.on("ready", () => {
        void onReady();
        onRegisterOutlineNavigator?.((item) => {
          const id = item.target;
          if (!id || !instanceRef.current) {
            return;
          }
          void instanceRef.current.scrollToElement(id);
        });
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      instance?.destroy();
      instance = null;
      instanceRef.current = null;
      onRegisterOutlineNavigator?.(null);
      container.replaceChildren();
      toolbar.replaceChildren();
    };
  }, [file.fileId, bytes, readOnly, onRegisterOutlineNavigator]);

  useEffect(() => {
    const instance = instanceRef.current;
    if (!instance) {
      return;
    }
    const search = instance.ui?.search;
    if (!search) {
      return;
    }
    if (!findQuery.trim()) {
      search.clear();
      return;
    }
    search.find(findQuery.trim());
    search.next();
  }, [findQuery]);

  return (
    <div className="docx-spike">
      <p className="muted">{t(locale, "docxReadonlyHint")}</p>
      <div ref={toolbarRef} className="docx-toolbar" />
      <div
        ref={containerRef}
        className="docx-host"
        style={{ minHeight: "60vh" }}
      />
    </div>
  );
}