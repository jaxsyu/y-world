import type { OpenedFileDto } from "@/core/format";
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
  conflict?: "sourceChanged" | "sourceMissing" | null;
}

export async function pickOpenFiles(): Promise<OpenedFileDto[]> {
  return tauriInvoke<OpenedFileDto[]>("pick_open_files");
}

export async function registerPaths(paths: string[]): Promise<OpenedFileDto[]> {
  return tauriInvoke<OpenedFileDto[]>("register_paths", { paths });
}

export async function readFileBytes(fileId: string): Promise<Uint8Array> {
  const bytes = await tauriInvoke<number[]>("read_file_bytes", { fileId });
  return Uint8Array.from(bytes);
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