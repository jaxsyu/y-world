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
  format: RustDocumentFormat;
  sizeBytes: number;
  fingerprint: FileFingerprint;
}

export function toOpenedFile(dto: OpenedFileDto): OpenedFile {
  return {
    fileId: dto.fileId,
    displayName: dto.displayName,
    format: dto.format,
    sizeBytes: dto.sizeBytes,
  };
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