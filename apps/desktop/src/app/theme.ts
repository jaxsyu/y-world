import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type ThemeMode = "light" | "dark" | "system";

const STORAGE_KEY = "yworld-theme";

export function loadThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "light" || v === "dark" || v === "system") {
      return v;
    }
  } catch {
    /* ignore */
  }
  return "system";
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
}

export function resolveTheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "light" || mode === "dark") {
    return mode;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function useResolvedTheme(mode: ThemeMode): "light" | "dark" {
  const [resolved, setResolved] = useState<"light" | "dark">(() =>
    resolveTheme(mode),
  );
  useEffect(() => {
    const update = () => setResolved(resolveTheme(mode));
    update();
    if (mode !== "system") {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [mode]);
  return resolved;
}

export function applyTheme(mode: ThemeMode): "light" | "dark" {
  const resolved = resolveTheme(mode);
  document.documentElement.dataset.theme = resolved;
  const windowTheme = mode === "system" ? null : resolved;
  try {
    void getCurrentWindow()
      .setTheme(windowTheme)
      .catch(() => {
        /* IPC unavailable outside the Tauri webview */
      });
  } catch {
    /* getCurrentWindow throws when Tauri internals are absent */
  }
  return resolved;
}