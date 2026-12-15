import { useEffect } from "react";
import { AppShell } from "@/components/AppShell";
import { perfMark } from "@/perf";

export function App() {
  useEffect(() => {
    perfMark("react_commit");
  }, []);
  return <AppShell />;
}