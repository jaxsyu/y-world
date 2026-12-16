const perfEnabled = import.meta.env.VITE_YWORLD_PERF === "1";

/** Milliseconds since navigation start. No-op unless the frontend was built with VITE_YWORLD_PERF=1. */
export function perfMark(phase: string): void {
  if (!perfEnabled) {
    return;
  }
  const navMs = Math.round(performance.now());
  performance.mark(`yworld:${phase}`);
  void import("@/services/ipc").then(({ tauriInvoke }) => {
    void tauriInvoke("perf_record", { phase, navMs }).catch(() => {});
  });
}

perfMark("script_start");
