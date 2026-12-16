import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { connectDock } from "./dock";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

it("drains cold and warm Dock actions in order, even if mounted twice", async () => {
  const stop = vi.fn();
  const create = vi.fn().mockResolvedValue(undefined);
  vi.mocked(listen).mockResolvedValue(stop);
  vi.mocked(invoke)
    .mockResolvedValueOnce(["new"])
    .mockResolvedValueOnce(["bad", "open", "new"]);
  connectDock(create)();
  const dispose = connectDock(create);
  await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  expect(invoke).toHaveBeenCalledTimes(1);
  const wake = vi.mocked(listen).mock.calls[1]![1];
  wake({ event: "dock-action", id: 1, payload: null });
  await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  dispose();
  expect(stop).toHaveBeenCalledTimes(2);
});
