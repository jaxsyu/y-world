import { create } from "zustand";
import type { OpenedFile } from "@/core/document-engine";
import type { OpenedFileDto } from "@/core/format";
import { toOpenedFile } from "@/core/format";

interface AppState {
  files: OpenedFile[];
  activeFileId: string | null;
  editGenerations: Record<string, number>;
  spikeNote: string | null;
  addOpened: (dtos: OpenedFileDto[]) => void;
  setActive: (fileId: string | null) => void;
  setEditGeneration: (fileId: string, gen: number) => void;
  setSpikeNote: (note: string | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  files: [],
  activeFileId: null,
  editGenerations: {},
  spikeNote: null,
  addOpened: (dtos) =>
    set((s) => {
      const next = [...s.files];
      const gens = { ...s.editGenerations };
      for (const dto of dtos) {
        if (!next.some((f) => f.fileId === dto.fileId)) {
          next.push(toOpenedFile(dto));
          gens[dto.fileId] = 0;
        }
      }
      return {
        files: next,
        activeFileId: next.at(-1)?.fileId ?? s.activeFileId,
        editGenerations: gens,
      };
    }),
  setActive: (fileId) => set({ activeFileId: fileId }),
  setEditGeneration: (fileId, gen) =>
    set((s) => ({
      editGenerations: { ...s.editGenerations, [fileId]: gen },
    })),
  setSpikeNote: (note) => set({ spikeNote: note }),
}));