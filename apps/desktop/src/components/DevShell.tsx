import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useAppStore } from "@/app/store";
import {
  listRecoverySnapshots,
  pickOpenFiles,
  registerPaths,
} from "@/services/file-service";
import { formatLabel } from "@/core/format";
import { EngineHost } from "./EngineHost";
import { FileServicePanel } from "./FileServicePanel";

export function DevShell() {
  const files = useAppStore((s) => s.files);
  const activeFileId = useAppStore((s) => s.activeFileId);
  const spikeNote = useAppStore((s) => s.spikeNote);
  const addOpened = useAppStore((s) => s.addOpened);
  const setActive = useAppStore((s) => s.setActive);
  const setSpikeNote = useAppStore((s) => s.setSpikeNote);

  const activeFile = files.find((f) => f.fileId === activeFileId) ?? null;

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "drop") {
          const opened = await registerPaths(event.payload.paths);
          addOpened(opened);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, [addOpened]);

  const openPicker = async () => {
    const opened = await pickOpenFiles();
    if (opened.length) {
      addOpened(opened);
    }
  };

  const refreshRecovery = async () => {
    const list = await listRecoverySnapshots();
    setSpikeNote(`可恢复快照数量：${list.length}`);
  };

  return (
    <div className="dev-shell">
      <aside className="sidebar">
        <h1>Yworld M0</h1>
        <div className="sidebar-actions">
          <button type="button" onClick={() => void openPicker()}>
            打开文件…
          </button>
          <button type="button" onClick={() => void refreshRecovery()}>
            列出恢复快照
          </button>
        </div>
        <ul className="file-list">
          {files.map((f) => (
            <li key={f.fileId}>
              <button
                type="button"
                className={f.fileId === activeFileId ? "active" : ""}
                onClick={() => setActive(f.fileId)}
              >
                {f.displayName}{" "}
                <span className="muted">({formatLabel(f.format)})</span>
              </button>
            </li>
          ))}
        </ul>
        <FileServicePanel />
        {spikeNote ? <p className="note">{spikeNote}</p> : null}
      </aside>
      <main className="main">
        {activeFile ? (
          <EngineHost file={activeFile} />
        ) : (
          <p>请打开或拖入 .md / .docx / .pdf 文件开始 M0 验证。</p>
        )}
      </main>
    </div>
  );
}