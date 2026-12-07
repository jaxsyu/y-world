import type { OpenedFile } from "./document-engine";

export type RustDocumentFormat = "markdown" | "docx" | "pdf" | "unknown";

export interface FileFingerprint {
  sizeBytes: number;
  modifiedAtNs?: number | null;
  sha256: string;
}

export interface OpenedFileDto {
  fileId: string;
  displayName: string;
  /** Parent folder name for labels. Not used for file access. */
  parentName?: string;
  format: RustDocumentFormat;
  sizeBytes: number;
  fingerprint: FileFingerprint;
}

export function toOpenedFile(dto: OpenedFileDto): OpenedFile {
  return {
    fileId: dto.fileId,
    displayName: dto.displayName,
    parentName: dto.parentName ?? "",
    format: dto.format,
    sizeBytes: dto.sizeBytes,
  };
}

export function formatFromPath(path: string): RustDocumentFormat {
  const name = path.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (ext === "md" || ext === "markdown") {
    return "markdown";
  }
  if (ext === "docx") {
    return "docx";
  }
  if (ext === "pdf") {
    return "pdf";
  }
  return "unknown";
}

export function formatLabel(format: OpenedFile["format"]): string {
  switch (format) {
    case "markdown":
      return "Markdown";
    case "docx":
      return "DOCX";
    case "pdf":
      return "PDF";
    default:
      return "Unknown";
  }
}