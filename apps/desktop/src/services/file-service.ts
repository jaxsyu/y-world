import type { OpenedFileDto } from "@/core/format";
import { perfMark } from "@/perf";
import { tauriInvoke } from "./ipc";

export interface SaveResultDto {
  ok: boolean;
  fingerprint?: {
    sizeBytes: number;
    modifiedAtNs?: number | null;
    sha256: string;
  };
  error?: "conflict" | "io" | "editGenerationMismatch";
  stillDirty: boolean;
}

export interface RecoveryListing {
  snapshotId: string;
  fileId: string;
  sourcePathHint: string;
  sourcePath: string;
  conflict?: "sourceChanged" | "sourceMissing" | null;
}

export interface RecentEntryDto {
  path: string;
  displayName: string;
  openedAtUnix: number;
}

export async function getFileMeta(fileId: string): Promise<OpenedFileDto> {
  return tauriInvoke<OpenedFileDto>("get_file_meta", { fileId });
}

export async function pickOpenFiles(): Promise<OpenedFileDto[]> {
  return tauriInvoke<OpenedFileDto[]>("pick_open_files");
}

export async function registerPaths(
  paths: string[],
  allowHandoff = false,
): Promise<OpenedFileDto[]> {
  return tauriInvoke<OpenedFileDto[]>("register_paths", { paths, allowHandoff });
}

export async function readFileBytes(fileId: string): Promise<Uint8Array> {
  perfMark("file_read_start");
  try {
    const bytes = await tauriInvoke<number[]>("read_file_bytes", { fileId });
    return Uint8Array.from(bytes);
  } finally {
    perfMark("file_read_end");
  }
}

export async function readFileText(fileId: string): Promise<string> {
  const bytes = await readFileBytes(fileId);
  return new TextDecoder().decode(bytes);
}

export async function saveFileBytes(
  fileId: string,
  bytes: Uint8Array,
  editGeneration: number,
): Promise<SaveResultDto> {
  return tauriInvoke<SaveResultDto>("save_file_bytes", {
    fileId,
    bytes: Array.from(bytes),
    editGeneration,
  });
}

export async function notifyEdit(fileId: string): Promise<number> {
  return tauriInvoke<number>("notify_edit", { fileId });
}

export async function writeRecoverySnapshot(
  fileId: string,
  bytes: Uint8Array,
  editGeneration: number,
): Promise<void> {
  await tauriInvoke("write_recovery_snapshot", {
    fileId,
    bytes: Array.from(bytes),
    editGeneration,
  });
}

export async function listRecoverySnapshots(): Promise<RecoveryListing[]> {
  return tauriInvoke<RecoveryListing[]>("list_recovery_snapshots");
}

export async function readRecoverySnapshot(
  snapshotId: string,
): Promise<Uint8Array> {
  const bytes = await tauriInvoke<number[]>("read_recovery_snapshot", {
    snapshotId,
  });
  return Uint8Array.from(bytes);
}

export async function dismissRecoverySnapshot(
  snapshotId: string,
): Promise<void> {
  await tauriInvoke("dismiss_recovery_snapshot", { snapshotId });
}

export async function listRecents(): Promise<RecentEntryDto[]> {
  return tauriInvoke<RecentEntryDto[]>("list_recents");
}

export async function forgetRecent(path: string): Promise<void> {
  await tauriInvoke("forget_recent", { path });
}

export async function findOpenSession(path: string): Promise<string | null> {
  return tauriInvoke<string | null>("find_open_session", { path });
}

export async function adoptDiskBaseline(fileId: string): Promise<void> {
  await tauriInvoke("adopt_disk_baseline", { fileId });
}

export async function blankDocxTemplate(): Promise<Uint8Array> {
  const bytes = await tauriInvoke<number[]>("blank_docx_template");
  return Uint8Array.from(bytes);
}

export async function takePendingOpenPaths(): Promise<string[]> {
  return tauriInvoke<string[]>("take_pending_open_paths");
}

export async function closeFileSession(fileId: string): Promise<void> {
  await tauriInvoke("close_file_session", { fileId });
}

export async function exitApp(): Promise<void> {
  await tauriInvoke("exit_app");
}

export async function pickSavePath(
  suggestedName: string,
  extension: string,
): Promise<string | null> {
  const path = await tauriInvoke<string | null>("pick_save_path", {
    suggestedName,
    extension,
  });
  return path;
}

export async function writeBytesToPath(
  path: string,
  bytes: Uint8Array,
): Promise<void> {
  await tauriInvoke("write_bytes_to_path", {
    path,
    bytes: Array.from(bytes),
  });
}

export interface MarkdownAssetDto {
  ok: boolean;
  kind: "remote" | "data" | "local" | "invalid";
  loadUrl: string;
  code: "ok" | "missing" | "invalid";
}

export async function resolveMarkdownAsset(
  fileId: string,
  src: string,
): Promise<MarkdownAssetDto> {
  return tauriInvoke<MarkdownAssetDto>("resolve_markdown_asset", {
    fileId,
    src,
  });
}

export async function writeAssetRelative(
  fileId: string,
  relativePath: string,
  bytes: Uint8Array,
): Promise<void> {
  await tauriInvoke("write_asset_relative", {
    fileId,
    relativePath,
    bytes: Array.from(bytes),
  });
}

export async function takeEditorHandoff(): Promise<string | null> {
  return tauriInvoke<string | null>("take_editor_handoff");
}

export async function editorReady(): Promise<void> {
  await tauriInvoke("editor_ready");
}

export async function editorPainted(fileId: string): Promise<void> {
  await tauriInvoke("editor_painted", { fileId });
}

export async function editorHandoffFailed(fileId: string): Promise<void> {
  await tauriInvoke("editor_handoff_failed", { fileId });
}
