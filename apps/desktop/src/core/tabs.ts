import type { OpenedFileDto } from "./format";

/** When Rust reuses an existing session for the same path, activate existing tab instead of duplicating. */
export function mergeOpenedFiles(
  existing: { fileId: string }[],
  incoming: OpenedFileDto[],
): { merged: OpenedFileDto[]; activateFileId: string | null } {
  if (incoming.length === 0) {
    return { merged: [], activateFileId: null };
  }
  const known = new Set(existing.map((f) => f.fileId));
  const merged: OpenedFileDto[] = [];
  let activateFileId: string | null = null;

  for (const dto of incoming) {
    if (known.has(dto.fileId)) {
      activateFileId = dto.fileId;
      continue;
    }
    merged.push(dto);
    activateFileId = dto.fileId;
    known.add(dto.fileId);
  }

  return { merged, activateFileId };
}