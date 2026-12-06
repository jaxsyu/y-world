import type { OpenInput } from "@embedpdf/react/runtime";
import { DocumentGate, Viewer } from "@embedpdf/react/runtime";
import { AnnotationLayer, annotationPlugin } from "@embedpdf/react/annotation";
import { RenderLayer, renderPlugin } from "@embedpdf/react/render";
import { Stage, stagePlugin } from "@embedpdf/react/stage";
import {
  SelectionClipboard,
  SelectionLayer,
  selectionPlugin,
} from "@embedpdf/react/selection";
import { searchPlugin } from "@embedpdf/react/search";
import { interactionPlugin } from "@embedpdf/react/interaction";
import { localEngine } from "@embedpdf/engine";
import { useMemo } from "react";
import type { OpenedFile } from "@/core/document-engine";
import { PdfExportButton } from "./pdf-export-button";

const engine = localEngine();
const plugins = [
  stagePlugin(),
  renderPlugin(),
  interactionPlugin(),
  selectionPlugin(),
  searchPlugin(),
  annotationPlugin(),
];

interface PdfSpikeProps {
  file: OpenedFile;
  bytes: Uint8Array;
  onSaveIncremental?: (bytes: Uint8Array) => void;
}

export function PdfSpike({ file, bytes, onSaveIncremental }: PdfSpikeProps) {
  const initialDocuments = useMemo(
    () => [
      {
        source: async (): Promise<OpenInput> => ({
          kind: "bytes" as const,
          id: file.fileId,
          bytes,
        }),
      },
    ],
    [file.fileId, bytes],
  );

  return (
    <div className="pdf-spike">
      <Viewer
        key={file.fileId}
        engine={engine}
        plugins={plugins}
        initialDocuments={initialDocuments}
      >
        <PdfToolbar onSaveIncremental={onSaveIncremental} />
        <div className="pdf-stage-wrap">
          <DocumentGate fallback={<p>正在打开 PDF…</p>}>
            <SelectionClipboard />
            <Stage style={{ height: "100%" }}>
              {() => (
                <>
                  <RenderLayer />
                  <SelectionLayer />
                  <AnnotationLayer />
                </>
              )}
            </Stage>
          </DocumentGate>
        </div>
      </Viewer>
    </div>
  );
}

function PdfToolbar({
  onSaveIncremental,
}: {
  onSaveIncremental?: (bytes: Uint8Array) => void;
}) {
  return (
    <div className="pdf-toolbar">
      <PdfExportButton onBytes={onSaveIncremental} />
      <span className="muted">
        在文字上按住拖动即可选中（蓝底高亮）；双击选词。批注工具 M0 待接。
      </span>
    </div>
  );
}