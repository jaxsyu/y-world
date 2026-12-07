export type EngineKind = "markdown" | "docx" | "pdf";

export type DocumentStatus =
  | "loading"
  | "clean"
  | "dirty"
  | "saving"
  | "conflict"
  | "recovering"
  | "error"
  | "closing";

export interface DocumentCapabilities {
  canSearch: boolean;
  canGetOutline: boolean;
  canSelectText: boolean;
  canEditText: boolean;
  canAnnotate: boolean;
  canExport: boolean;
  canManagePages: boolean;
}

export interface OutlineItem {
  title: string;
  level: number;
  /** Engine-specific navigation key (docx nodeId, pdf outline index, …). */
  target?: string;
}

export interface SelectionInfo {
  text: string;
}

export interface SaveResult {
  ok: boolean;
  stillDirty: boolean;
}

export interface OpenedFile {
  fileId: string;
  displayName: string;
  parentName: string;
  format: "markdown" | "docx" | "pdf" | "unknown";
  sizeBytes: number;
}

export interface DocumentEngine {
  readonly kind: EngineKind;
  open(container: HTMLElement, file: OpenedFile): Promise<void>;
  activate(): Promise<void>;
  deactivate(): Promise<void>;
  dispose(): Promise<void>;
  getCapabilities(): DocumentCapabilities;
  getStatus(): DocumentStatus;
  isDirty(): boolean;
  save(): Promise<SaveResult>;
  getOutline(): Promise<OutlineItem[]>;
  getText(scope: "all" | "selection"): Promise<string>;
  getSelection(): SelectionInfo | null;
}