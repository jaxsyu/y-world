import type {
  DocumentCapabilities,
  DocumentEngine,
  DocumentStatus,
  EngineKind,
  OpenedFile,
  OutlineItem,
  SaveResult,
  SelectionInfo,
} from "./document-engine";

const INERT_CAPABILITIES: DocumentCapabilities = {
  canSearch: false,
  canGetOutline: false,
  canSelectText: false,
  canEditText: false,
  canAnnotate: false,
  canExport: false,
  canManagePages: false,
};

/** Minimal default for engines not yet fully implementing DocumentEngine. */
export abstract class DocumentEngineFacade implements DocumentEngine {
  abstract readonly kind: EngineKind;
  protected status: DocumentStatus = "loading";
  protected dirty = false;

  abstract open(container: HTMLElement, file: OpenedFile): Promise<void>;
  async activate(): Promise<void> {}
  async deactivate(): Promise<void> {}
  async dispose(): Promise<void> {}

  getCapabilities(): DocumentCapabilities {
    return INERT_CAPABILITIES;
  }

  getStatus(): DocumentStatus {
    return this.status;
  }

  isDirty(): boolean {
    return this.dirty;
  }

  protected setDirty(next: boolean): void {
    this.dirty = next;
    this.status = next ? "dirty" : "clean";
  }

  async save(): Promise<SaveResult> {
    return { ok: false, stillDirty: this.dirty };
  }

  async getOutline(): Promise<OutlineItem[]> {
    return [];
  }

  async getText(): Promise<string> {
    return "";
  }

  getSelection(): SelectionInfo | null {
    return null;
  }
}