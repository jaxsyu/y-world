import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const repo = path.resolve(import.meta.dirname, "../../..");
const bundled = process.env.YWORLD_SPIKE_APP;
const app = bundled && bundled.endsWith(".app")
  ? bundled
  : path.join(repo, "target/release/bundle/macos/Yworld.app");
const binary = path.join(app, "Contents/MacOS/yworld-desktop");
const sample = path.join(repo, "fixtures/sample.md");

function frontPid() {
  return new Promise((resolve) => {
    const child = spawn(
      "osascript",
      ["-e", 'tell application "System Events" to unix id of first process whose frontmost is true'],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk.toString();
    });
    child.on("close", () => {
      const value = Number(out.trim());
      resolve(Number.isFinite(value) ? value : null);
    });
  });
}

function park(pid, front) {
  const restore = front
    ? `try
    set frontmost of (first process whose unix id is ${front}) to true
  end try`
    : "";
  const child = spawn(
    "osascript",
    [
      "-e",
      `tell application "System Events"
  try
    set proc to first process whose unix id is ${pid}
    repeat with w in windows of proc
      set position of w to {-4000, -4000}
    end repeat
  end try
  ${restore}
end tell`,
    ],
    { stdio: "ignore" },
  );
  child.unref();
}

function launch(extraEnv, args) {
  const logFile = path.join(os.tmpdir(), `yworld-spike-${process.pid}-${Date.now()}.log`);
  const child = spawn(binary, args, {
    env: {
      ...process.env,
      YWORLD_PREVIEW_SPIKE: "1",
      YWORLD_SPIKE_LOG: logFile,
      ...extraEnv,
    },
    stdio: "ignore",
  });
  return { child, logFile };
}

async function readLog(logFile) {
  try {
    return await readFile(logFile, "utf8");
  } catch {
    return "";
  }
}

async function waitFor(logFile, predicate, timeoutMs) {
  const started = Date.now();
  let text = "";
  while (Date.now() - started < timeoutMs) {
    text = await readLog(logFile);
    if (predicate(text)) {
      return text;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return text;
}

async function closeWindows(pid) {
  await new Promise((resolve) => {
    const child = spawn(
      "osascript",
      [
        "-e",
        `tell application "System Events"
  try
    set proc to first process whose unix id is ${pid}
    repeat with w in windows of proc
      click (first button of w whose subrole is "AXCloseButton")
    end repeat
  end try
end tell`,
      ],
      { stdio: "ignore" },
    );
    child.on("close", resolve);
  });
}

async function runCase(name, extraEnv, args, observe) {
  const front = await frontPid();
  const { child, logFile } = launch(extraEnv, args);
  const timer = setInterval(() => park(child.pid, front), 200);
  try {
    const result = await observe(child, logFile);
    return { name, ...result, log: await readLog(logFile) };
  } finally {
    clearInterval(timer);
    if (child.exitCode === null) {
      child.kill("SIGKILL");
      await new Promise((resolve) => child.once("close", resolve));
    }
    await rm(logFile, { force: true });
  }
}

function linesOf(text) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function appPids() {
  return new Promise((resolve) => {
    const child = spawn("pgrep", ["-x", "yworld-desktop"], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk.toString();
    });
    child.on("close", () => {
      resolve(
        out
          .split("\n")
          .map((line) => Number(line.trim()))
          .filter((value) => Number.isFinite(value)),
      );
    });
  });
}

const before = new Set(await appPids());
const cases = [];

cases.push(
  await runCase("no-file", {}, [], async (child, logFile) => {
    const text = await waitFor(logFile, (value) => value.includes("no_window_at_ready"), 8000);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const after = await readLog(logFile);
    const alive = child.exitCode === null;
    spawn("open", ["-g", app], { stdio: "ignore" });
    const reopened = await waitFor(
      logFile,
      (value) => value.includes("reopen ") || value.includes("main_window_created"),
      5000,
    );
    return {
      aliveBeforeReopen: alive,
      createdMainBeforeReopen: after.includes("main_window_created"),
      reopenLog: linesOf(reopened).filter((line) => /reopen|main_window|ready|no_window/.test(line)),
    };
  }),
);

cases.push(
  await runCase("argv-open", {}, [sample], async (_child, logFile) => {
    const text = await waitFor(logFile, (value) => value.includes("preview_shown"), 15000);
    spawn("open", ["-g", app, sample], { stdio: "ignore" });
    const focused = await waitFor(logFile, (value) => value.includes("preview_focus") || value.includes("opened "), 5000);
    return {
      lines: linesOf(focused).filter((line) =>
        /ready|opened |preview_|report |main_/.test(line),
      ),
    };
  }),
);

cases.push(
  await runCase("handoff", { YWORLD_SPIKE_HANDOFF: "1" }, [sample], async (child, logFile) => {
    const text = await waitFor(logFile, (value) => value.includes("handoff_confirmed") || value.includes("handoff_"), 20000);
    await new Promise((resolve) => setTimeout(resolve, 500));
    return {
      alive: child.exitCode === null,
      lines: linesOf(await readLog(logFile)).filter((line) => /handoff_|main_|preview_shown|report /.test(line)),
    };
  }),
);

cases.push(
  await runCase(
    "handoff-fail",
    { YWORLD_SPIKE_HANDOFF_FAIL: "1" },
    [sample],
    async (child, logFile) => {
      const text = await waitFor(logFile, (value) => value.includes("handoff_rejected"), 15000);
      await new Promise((resolve) => setTimeout(resolve, 400));
      return {
        alive: child.exitCode === null,
        createdMain: text.includes("main_window_created"),
        lines: linesOf(await readLog(logFile)).filter((line) => /handoff_|main_|preview_shown/.test(line)),
      };
    },
  ),
);

cases.push(
  await runCase("asset", { YWORLD_SPIKE_ASSET: "1" }, [], async (_child, logFile) => {
    const text = await waitFor(
      logFile,
      (value) => value.includes("kind=asset_custom") && value.split("kind=asset_custom").length > 2,
      15000,
    );
    return {
      lines: linesOf(text).filter((line) => /asset_|report /.test(line)),
    };
  }),
);

cases.push(
  await runCase("opened", {}, [], async (child, logFile) => {
    await waitFor(logFile, (value) => value.includes("ready"), 8000);
    spawn("open", ["-g", app, sample], { stdio: "ignore" });
    const text = await waitFor(logFile, (value) => value.includes("opened ") || value.includes("preview_shown"), 8000);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const finalText = await readLog(logFile);
    await closeWindows(child.pid);
    const closed = await waitFor(logFile, (value) => value.includes("exit"), 4000);
    return {
      lines: linesOf(finalText).filter((line) => /opened |preview_|ready|no_window/.test(line)),
      afterClose: linesOf(closed).filter((line) => /exit/.test(line)),
      stillAlive: child.exitCode === null,
    };
  }),
);

const missing = await mkdtemp(path.join(os.tmpdir(), "yworld-spike-missing-"));
const missingFile = path.join(missing, "missing.md");
cases.push(
  await runCase("missing-file", {}, [missingFile], async (_child, logFile) => {
    const text = await waitFor(logFile, (value) => value.includes("preview_shown") || value.includes("open_skip"), 8000);
    await rm(missing, { recursive: true, force: true });
    return { lines: linesOf(text).filter((line) => /open_skip|preview_/.test(line)) };
  }),
);

process.stdout.write(`${JSON.stringify({ cases }, null, 2)}\n`);
for (const pid of await appPids()) {
  if (!before.has(pid)) {
    process.kill(pid, "SIGKILL");
  }
}
