import { SuperDoc } from "superdoc";
import "superdoc/style.css";
import { applyDocumentFontAliases } from "../../src/features/docx/docx-font-aliases";
import { patchDocxEastAsiaThemeFonts } from "../../src/features/docx/docx-eastasia-theme-patch";
import { yworldDocxFonts } from "../../src/features/docx/docx-fonts";

declare global {
  interface Window {
    __docxHarness?: {
      ready: boolean;
      fontsSettled: boolean;
      report: unknown[];
      missing: string[];
      documentFonts: string[];
      pageCount: number | null;
    };
  }
}

const params = new URLSearchParams(location.search);
const fixture = params.get("fixture") ?? "自选项目模板-240603.docx";

const state = {
  ready: false,
  fontsSettled: false,
  report: [] as unknown[],
  missing: [] as string[],
  documentFonts: [] as string[],
  pageCount: null as number | null,
};

window.__docxHarness = state;

const rawBytes = await fetch(`/fixtures/${encodeURIComponent(fixture)}`).then(
  (r) => r.arrayBuffer(),
);
const bytes = patchDocxEastAsiaThemeFonts(new Uint8Array(rawBytes));

let instance: SuperDoc | null = null;

const syncFonts = async () => {
  if (!instance?.fonts) {
    return;
  }
  await applyDocumentFontAliases(instance);
  state.report = instance.fonts.getReport();
  state.missing = instance.fonts.getMissingFonts();
  state.documentFonts = instance.fonts.getDocumentFonts();
  state.fontsSettled = true;
};

instance = new SuperDoc({
  selector: "#editor",
  document: new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  }),
  documentMode: "viewing",
  viewOptions: { layout: "print" },
  zoom: { mode: "manual", initial: 100 },
  layoutEngineOptions: { flowMode: "paginated" },
  useLayoutEngine: true,
  fonts: yworldDocxFonts,
  onFontsChanged: () => {
    void syncFonts();
  },
  onPageCountKnown: (payload) => {
    state.pageCount = payload.pageCount;
  },
});

instance.on("ready", () => {
  void syncFonts().then(() => {
    state.ready = true;
  });
});