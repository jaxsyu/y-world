import { useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import { useAppStore } from "@/app/store";
import {
  listRecoverySnapshots,
  readFileBytes,
  saveFileBytes,
  writeRecoverySnapshot,
} from "@/services/file-service";

interface FileServicePanelProps {
  locale: Locale;
}

export function FileServicePanel({ locale }: FileServicePanelProps) {
  const activeFileId = useAppStore((s) => s.activeFileId);
  const editGenerations = useAppStore((s) => s.editGenerations);
  const [status, setStatus] = useState<string>("");

  const snapshot = async () => {
    if (!activeFileId) {
      setStatus(t(locale, "fileServiceSelectFile"));
      return;
    }
    const bytes = await readFileBytes(activeFileId);
    const gen = editGenerations[activeFileId] ?? 0;
    await writeRecoverySnapshot(activeFileId, bytes, gen);
    setStatus(t(locale, "fileServiceSnapshotWritten"));
  };

  const list = async () => {
    const items = await listRecoverySnapshots();
    const ids =
      items.map((i) => i.snapshotId.slice(0, 8)).join(", ") ||
      t(locale, "fileServiceNone");
    setStatus(`${t(locale, "fileServiceSnapshots")}: ${ids}`);
  };

  const testConflictSave = async () => {
    if (!activeFileId) {
      return;
    }
    const bytes = await readFileBytes(activeFileId);
    const gen = editGenerations[activeFileId] ?? 0;
    const result = await saveFileBytes(activeFileId, bytes, gen);
    setStatus(
      result.ok
        ? t(locale, "fileServiceSaveOk")
        : `${t(locale, "fileServiceSaveRejected")}: ${result.error}`,
    );
  };

  return (
    <section className="file-service-panel">
      <h3>{t(locale, "fileServiceTitle")}</h3>
      <button type="button" onClick={() => void snapshot()}>
        {t(locale, "fileServiceWriteSnapshot")}
      </button>
      <button type="button" onClick={() => void list()}>
        {t(locale, "fileServiceRefreshList")}
      </button>
      <button type="button" onClick={() => void testConflictSave()}>
        {t(locale, "fileServiceTestSave")}
      </button>
      {status ? <p className="muted">{status}</p> : null}
    </section>
  );
}