import { useState } from "react";
import { useAppStore } from "@/app/store";
import {
  listRecoverySnapshots,
  readFileBytes,
  saveFileBytes,
  writeRecoverySnapshot,
} from "@/services/file-service";

export function FileServicePanel() {
  const activeFileId = useAppStore((s) => s.activeFileId);
  const editGenerations = useAppStore((s) => s.editGenerations);
  const [status, setStatus] = useState<string>("");

  const snapshot = async () => {
    if (!activeFileId) {
      setStatus("请先选择文件");
      return;
    }
    const bytes = await readFileBytes(activeFileId);
    const gen = editGenerations[activeFileId] ?? 0;
    await writeRecoverySnapshot(activeFileId, bytes, gen);
    setStatus("已写入恢复快照");
  };

  const list = async () => {
    const items = await listRecoverySnapshots();
    setStatus(`快照：${items.map((i) => i.snapshotId.slice(0, 8)).join(", ") || "无"}`);
  };

  const testConflictSave = async () => {
    if (!activeFileId) {
      return;
    }
    const bytes = await readFileBytes(activeFileId);
    const gen = editGenerations[activeFileId] ?? 0;
    const result = await saveFileBytes(activeFileId, bytes, gen);
    setStatus(result.ok ? "保存成功" : `保存被拒：${result.error}`);
  };

  return (
    <section className="file-service-panel">
      <h3>文件服务</h3>
      <button type="button" onClick={() => void snapshot()}>
        写恢复快照
      </button>
      <button type="button" onClick={() => void list()}>
        刷新快照列表
      </button>
      <button type="button" onClick={() => void testConflictSave()}>
        测试保存（当前内容）
      </button>
      {status ? <p className="muted">{status}</p> : null}
    </section>
  );
}