import { useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { RecoveryListing } from "@/services/file-service";
import {
  dismissRecoverySnapshot,
  notifyEdit,
  readRecoverySnapshot,
  registerPaths,
  saveFileBytes,
} from "@/services/file-service";
import {
  dropMarkdownTabState,
  seedMarkdownTabFromBytes,
} from "@/core/markdown-tab-cache";
import { useAppStore } from "@/app/store";

interface RecoveryModalProps {
  locale: Locale;
  items: RecoveryListing[];
  onDone: () => void;
}

export function RecoveryModal({ locale, items, onDone }: RecoveryModalProps) {
  const addOpened = useAppStore((s) => s.addOpened);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (items.length === 0) {
    return null;
  }

  const handleDismissAll = async () => {
    setWorking(true);
    try {
      for (const item of items) {
        await dismissRecoverySnapshot(item.snapshotId);
      }
      onDone();
    } finally {
      setWorking(false);
    }
  };

  const handleRestore = async (item: RecoveryListing) => {
    setWorking(true);
    try {
      setError(null);
      const bytes = await readRecoverySnapshot(item.snapshotId);
      const opened = await registerPaths([item.sourcePath]);
      if (opened.length === 0) {
        await dismissRecoverySnapshot(item.snapshotId);
        onDone();
        return;
      }
      const dto = opened[0];
      const fileId = dto.fileId;
      dropMarkdownTabState(fileId);
      const gen = await notifyEdit(fileId);
      const saved = await saveFileBytes(fileId, bytes, gen);
      if (!saved.ok) {
        return;
      }
      if (dto.format === "markdown") {
        seedMarkdownTabFromBytes(fileId, bytes);
      }
      addOpened(opened);
      await dismissRecoverySnapshot(item.snapshotId);
      onDone();
    } catch (cause) {
      setError(t(locale, cause === "preview active" ? "recoveryPreview" : "openFailed"));
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal" role="dialog" aria-labelledby="recovery-title">
        <h2 id="recovery-title">{t(locale, "recoveryTitle")}</h2>
        {error && <p role="alert">{error}</p>}
        <ul className="recovery-list">
          {items.map((item) => (
            <li key={item.snapshotId}>
              <span>{item.sourcePathHint}</span>
              {item.conflict === "sourceChanged" ? (
                <span className="warn">
                  {t(locale, "recoveryConflictChanged")}
                </span>
              ) : null}
              {item.conflict === "sourceMissing" ? (
                <span className="warn">
                  {t(locale, "recoveryConflictMissing")}
                </span>
              ) : null}
              <button
                type="button"
                disabled={working}
                onClick={() => void handleRestore(item)}
              >
                {t(locale, "recoveryRestore")}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" disabled={working} onClick={() => void handleDismissAll()}>
          {t(locale, "recoveryDismiss")}
        </button>
      </div>
    </div>
  );
}