// Startup timings for the default app. Taken from the measurement script on
// feature/preview-mode (7ab6420) without the preview spike runner.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const repo = path.resolve(import.meta.dirname, "../../..");
const desktop = path.resolve(import.meta.dirname, "..");
const runs = Number(process.env.YWORLD_BASELINE_RUNS || 5);
const parkWindows = process.env.YWORLD_BASELINE_PARK !== "0";
const only = process.env.YWORLD_BASELINE_ONLY || "";
const timeoutMs = {
  small: 45000,
  regular: 45000,
  complex: 60000,
  large: 120000,
  local: 90000,
  empty: 30000,
};

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) {
    return null;
  }
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

function summary(values) {
  if (values.length === 0) {
    return null;
  }
  return {
    n: values.length,
    min: Math.min(...values),
    median: median(values),
    max: Math.max(...values),
  };
}

async function findBinary() {
  if (process.env.YWORLD_APP_BINARY) {
    return process.env.YWORLD_APP_BINARY;
  }
  const roots = [
    path.join(repo, "target/release/bundle/macos"),
    path.join(desktop, "src-tauri/target/release/bundle/macos"),
  ];
  let root = null;
  for (const candidate of roots) {
    try {
      await stat(candidate);
      root = candidate;
      break;
    } catch {
      root = null;
    }
  }
  if (!root) {
    throw new Error("release app bundle was not found");
  }
  const apps = (await readdir(root)).filter((name) => name.endsWith(".app"));
  if (apps.length !== 1) {
    throw new Error(`expected one app bundle, found ${apps.length}`);
  }
  const macOs = path.join(root, apps[0], "Contents/MacOS");
  const bins = await readdir(macOs);
  if (bins.length !== 1) {
    throw new Error(`expected one executable, found ${bins.length}`);
  }
  return path.join(macOs, bins[0]);
}

async function makeSamples() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "yworld-baseline-"));
  const small = path.join(repo, "fixtures/sample.md");
  const regular = path.join(repo, "fixtures/sample-gfm.md");
  const complexSource = await readFile(
    path.join(repo, "fixtures/markdown-html-mermaid.md"),
  );
  const complex = path.join(dir, "complex.md");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  await writeFile(path.join(dir, "pixel.png"), png);
  await writeFile(
    complex,
    `${complexSource.toString("utf8")}

| 列 | 值 |
| --- | --- |
| A | 1 |

\`\`\`js
const answer = 42;
\`\`\`

$$
E = mc^2
$$

![像素](./pixel.png)
`,
  );
  const paragraph = "这是用于测量的重复段落，不含用户文档。\n\n";
  let largeBody = "";
  let headings = 0;
  while (Buffer.byteLength(largeBody) < 1_000_000) {
    headings += 1;
    largeBody += `## 第 ${headings} 节\n\n${paragraph.repeat(20)}`;
  }
  const large = path.join(dir, "large.md");
  await writeFile(large, largeBody);

  let local = null;
  const localDir = path.join(repo, "tests/fixtures/markdown");
  try {
    const names = await readdir(localDir);
    const markdown = [];
    for (const name of names) {
      if (!name.endsWith(".md") && !name.endsWith(".markdown")) {
        continue;
      }
      const full = path.join(localDir, name);
      const info = await stat(full);
      if (info.size > 0) {
        markdown.push({ full, size: info.size });
      }
    }
    markdown.sort((a, b) => a.size - b.size);
    local = markdown[Math.floor(markdown.length / 2)] ?? null;
  } catch {
    local = null;
  }

  async function describe(file) {
    const bytes = (await stat(file)).size;
    const text = await readFile(file, "utf8");
    const headingCount = text.split("\n").filter((line) => /^#{1,6} /.test(line)).length;
    return { file, bytes, headingCount };
  }

  return {
    dir,
    samples: {
      small: await describe(small),
      regular: await describe(regular),
      complex: await describe(complex),
      large: { ...(await describe(large)), headingCount: headings },
      local: local ? await describe(local.full) : null,
    },
  };
}

function parseLog(text) {
  const phases = {};
  for (const line of text.split("\n")) {
    const origin = /origin=(\w+)/.exec(line)?.[1];
    const phase = /phase=([a-z0-9_]+)/.exec(line)?.[1];
    const rust = /(?:^|\s)ms=(\d+)/.exec(line)?.[1] ?? /rust_ms=(\d+)/.exec(line)?.[1];
    const nav = /nav_ms=(\d+)/.exec(line)?.[1];
    if (!origin || !phase || phases[phase]) {
      continue;
    }
    phases[phase] = {
      rustMs: rust ? Number(rust) : null,
      navMs: nav ? Number(nav) : null,
    };
  }
  return phases;
}

function rssOf(pid) {
  return new Promise((resolve) => {
    const child = spawn("ps", ["-o", "rss=", "-p", String(pid)], { stdio: ["ignore", "pipe", "ignore"] });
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

function parkProcess(pid, front) {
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

async function once(binary, file, label) {
  const front = await frontPid();
  const logFile = path.join(os.tmpdir(), `yworld-perf-${process.pid}-${label}-${Date.now()}.log`);
  const child = spawn(binary, file ? [file] : [], {
    env: { ...process.env, YWORLD_PERF: "1", YWORLD_PERF_LOG: logFile },
    stdio: "ignore",
  });
  const hider = parkWindows ? setInterval(() => parkProcess(child.pid, front), 200) : null;
  if (parkWindows) {
    parkProcess(child.pid, front);
  }
  const started = Date.now();
  const limit = timeoutMs[label] ?? 45000;
  let phases = {};
  while (Date.now() - started < limit) {
    try {
      phases = parseLog(await readFile(logFile, "utf8"));
    } catch {
      phases = {};
    }
    if (
      phases.first_screen ||
      phases.pdf_mounted ||
      phases.docx_mounted ||
      (label === "empty" && phases.ready && phases.webview_finished)
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const rssKb = await rssOf(child.pid);
  if (hider) {
    clearInterval(hider);
  }
  if (child.exitCode === null && !child.killed) {
    child.kill("SIGKILL");
  }
  if (child.exitCode === null) {
    await new Promise((resolve) => child.once("close", resolve));
  }
  await rm(logFile, { force: true });
  return {
    phases,
    rssKb,
    timedOut:
      !phases.first_screen &&
      !phases.pdf_mounted &&
      !phases.docx_mounted &&
      label !== "empty",
  };
}

async function measure(binary, file, label) {
  const cold = [];
  const warm = [];
  for (let index = 0; index < runs; index += 1) {
    cold.push(await once(binary, file, label));
    warm.push(await once(binary, file, label));
  }
  return { cold, warm };
}

function collect(rows, phase, field) {
  return rows
    .map((row) => row.phases[phase]?.[field])
    .filter((value) => typeof value === "number");
}

function pack(rows) {
  const phases = [
    "setup_start",
    "window_present",
    "setup_end",
    "webview_started",
    "webview_finished",
    "ready",
    "script_start",
    "react_commit",
    "file_read_start",
    "file_read_end",
    "first_screen",
    "pdf_import_start",
    "pdf_import_end",
    "pdf_mounted",
    "docx_import_start",
    "docx_import_end",
    "docx_mounted",
  ];
  const out = {};
  for (const phase of phases) {
    out[phase] = {
      rustMs: summary(collect(rows, phase, "rustMs")),
      navMs: summary(collect(rows, phase, "navMs")),
    };
  }
  return {
    phases: out,
    rssKb: summary(rows.map((row) => row.rssKb).filter((value) => typeof value === "number")),
    timeouts: rows.filter((row) => row.timedOut).length,
  };
}

const purge = await new Promise((resolve) => {
  const child = spawn("purge", [], { stdio: "ignore" });
  child.on("error", () => resolve(false));
  child.on("close", (code) => resolve(code === 0));
});

const binary = await findBinary();
if (process.env.YWORLD_BASELINE_FILE) {
  const label = only || "extra";
  timeoutMs[label] = Number(process.env.YWORLD_BASELINE_TIMEOUT_MS || 60000);
  const measured = await measure(binary, process.env.YWORLD_BASELINE_FILE, label);
  const output = {
    file: process.env.YWORLD_BASELINE_FILE,
    parkWindows,
    runs,
    results: {
      [label]: { cold: pack(measured.cold), warm: pack(measured.warm) },
    },
  };
  process.stdout.write(`${JSON.stringify(output)}\n`);
  process.exit(0);
}
const made = await makeSamples();
const results = {};
try {
  if (!only || only === "empty") {
    const empty = await measure(binary, null, "empty");
    results.empty = { cold: pack(empty.cold), warm: pack(empty.warm) };
  }
  for (const [label, sample] of Object.entries(made.samples)) {
    if (only && only !== label) {
      continue;
    }
    if (!sample) {
      results[label] = { skipped: true };
      continue;
    }
    const measured = await measure(binary, sample.file, label);
    results[label] = {
      bytes: sample.bytes,
      headingCount: sample.headingCount,
      cold: pack(measured.cold),
      warm: pack(measured.warm),
    };
  }
} finally {
  await rm(made.dir, { recursive: true, force: true });
}

const cpu = await new Promise((resolve) => {
  const child = spawn("sysctl", ["-n", "machdep.cpu.brand_string"], { stdio: ["ignore", "pipe", "ignore"] });
  let out = "";
  child.stdout.on("data", (chunk) => {
    out += chunk.toString();
  });
  child.on("close", () => resolve(out.trim()));
});

await mkdir(path.join(repo, "docs"), { recursive: true });
const output = {
  machine: cpu,
  arch: process.arch,
  node: process.version,
  purgeOk: purge,
  runs,
  results,
};
process.stdout.write(`${JSON.stringify(output)}\n`);
