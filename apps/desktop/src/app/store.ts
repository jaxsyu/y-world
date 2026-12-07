import { create } from "zustand";
import type { DocumentStatus, OutlineItem } from "@/core/document-engine";
import type { OpenedFile } from "@/core/document-engine";
import type { OpenedFileDto } from "@/core/format";
import { toOpenedFile } from "@/core/format";
import { dropMarkdownTabState } from "@/core/markdown-tab-cache";
import { mergeOpenedFiles } from "@/core/tabs";

export interface TabState {
  fileId: string;
  dirty: boolean;
  status: DocumentStatus;
}

interface AppState {
  files: OpenedFile[];
  tabs: TabState[];
  activeFileId: string | null;
  editGenerations: Record<string, number>;
  sidebarPanel: "recents" | "outline" | "find" | "thumbnails";
  focusMode: boolean;
  findQuery: string;
  outlineNavigate: ((item: OutlineItem) => void) | null;
  addOpened: (dtos: OpenedFileDto[]) => void;
  setActive: (fileId: string | null) => void;
  closeTab: (fileId: string) => string | null;
  setTabDirty: (fileId: string, dirty: boolean) => void;
  setTabStatus: (fileId: string, status: DocumentStatus) => void;
  setEditGeneration: (fileId: string, gen: number) => void;
  setSidebarPanel: (panel: AppState["sidebarPanel"]) => void;
  setFindQuery: (query: string) => void;
  setOutlineNavigate: (handler: ((item: OutlineItem) => void) | null) => void;
  setFocusMode: (on: boolean) => void;
}

function ensureTab(tabs: TabState[], fileId: string): TabState[] {
  if (tabs.some((t) => t.fileId === fileId)) {
    return tabs;
  }
  return [...tabs, { fileId, dirty: false, status: "clean" }];
}

export const useAppStore = create<AppState>((set, get) => ({
  files: [],
  tabs: [],
  activeFileId: null,
  editGenerations: {},
  sidebarPanel: "recents",
  findQuery: "",
  outlineNavigate: null,
  focusMode: false,

  addOpened: (dtos) =>
    set((s) => {
      const { merged, activateFileId } = mergeOpenedFiles(s.files, dtos);
      if (merged.length === 0 && activateFileId) {
        return { activeFileId: activateFileId };
      }
      const nextFiles = [...s.files, ...merged.map(toOpenedFile)];
      const gens = { ...s.editGenerations };
      let nextTabs = [...s.tabs];
      for (const dto of merged) {
        gens[dto.fileId] = 0;
        nextTabs = ensureTab(nextTabs, dto.fileId);
      }
      for (const dto of dtos) {
        nextTabs = ensureTab(nextTabs, dto.fileId);
      }
      return {
        files: nextFiles,
        tabs: nextTabs,
        activeFileId: activateFileId ?? s.activeFileId,
        editGenerations: gens,
      };
    }),

  setActive: (fileId) => set({ activeFileId: fileId }),

  closeTab: (fileId) => {
    const state = get();
    const tabIndex = state.tabs.findIndex((t) => t.fileId === fileId);
    if (tabIndex < 0) {
      return state.activeFileId;
    }
    const nextTabs = state.tabs.filter((t) => t.fileId !== fileId);
    const nextFiles = state.files.filter((f) => f.fileId !== fileId);
    const restGens = { ...state.editGenerations };
    delete restGens[fileId];
    dropMarkdownTabState(fileId);
    let nextActive = state.activeFileId;
    if (state.activeFileId === fileId) {
      const neighbor = nextTabs[tabIndex] ?? nextTabs[tabIndex - 1];
      nextActive = neighbor?.fileId ?? null;
    }
    set({
      tabs: nextTabs,
      files: nextFiles,
      activeFileId: nextActive,
      editGenerations: restGens,
    });
    return nextActive;
  },

  setTabDirty: (fileId, dirty) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.fileId === fileId
          ? { ...t, dirty, status: dirty ? "dirty" : "clean" }
          : t,
      ),
    })),

  setTabStatus: (fileId, status) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.fileId === fileId ? { ...t, status } : t)),
    })),

  setEditGeneration: (fileId, gen) =>
    set((s) => ({
      editGenerations: { ...s.editGenerations, [fileId]: gen },
    })),

  setSidebarPanel: (panel) => set({ sidebarPanel: panel }),
  setFindQuery: (query) => set({ findQuery: query }),
  setOutlineNavigate: (handler) => set({ outlineNavigate: handler }),
  setFocusMode: (on) => set({ focusMode: on }),
}));