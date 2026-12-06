import { SuperDoc } from "superdoc";
import "superdoc/style.css";
import { useEffect, useRef } from "react";
import type { OpenedFile } from "@/core/document-engine";

interface DocxSpikeProps {
  file: OpenedFile;
  bytes: Uint8Array;
  readOnly?: boolean;
}

export function DocxSpike({ file, bytes, readOnly = true }: DocxSpikeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<SuperDoc | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const toolbar = toolbarRef.current;
    if (!container || !toolbar) {
      return;
    }
    container.innerHTML = "";
    const blob = new Blob([new Uint8Array(bytes)], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    const doc = new SuperDoc({
      selector: container,
      document: blob,
      documentMode: readOnly ? "viewing" : "editing",
      user: { name: "M0 Tester", email: "m0@yworld.local" },
      ui: { toolbar: { container: toolbar } },
    });
    instanceRef.current = doc;

    return () => {
      instanceRef.current = null;
      container.innerHTML = "";
      toolbar.innerHTML = "";
    };
  }, [file.fileId, bytes, readOnly]);

  return (
    <div className="docx-spike">
      <p className="muted">
        M0 默认只读（viewing）。编辑边界需在 Word 中回归验证后方可开放。
      </p>
      <div ref={toolbarRef} className="docx-toolbar" />
      <div ref={containerRef} className="docx-host" style={{ minHeight: "60vh" }} />
    </div>
  );
}