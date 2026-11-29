import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const products = new URL("../products/", import.meta.url);
const processes = new Set();
const useProcessGroups = process.platform !== "win32";
let stopping = false;

function stop(signal = "SIGTERM") {
  if (stopping) return;
  stopping = true;
  for (const child of processes) {
    try {
      if (useProcessGroups) process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch (error) {
      if (error.code !== "ESRCH") console.error(error.message);
    }
  }
}

function start(directory, command, args, env = {}) {
  const child = spawn(command, args, {
    cwd: fileURLToPath(new URL(directory, products)),
    env: { ...process.env, ...env },
    stdio: "inherit",
    detached: useProcessGroups,
  });
  if (child.pid) processes.add(child);
  child.once("exit", () => processes.delete(child));
  return once(child, "exit");
}

function vite(directory, port, env) {
  return start(
    directory,
    "npm",
    ["run", "dev", "--", "--host", "127.0.0.1", "--port", port, "--strictPort"],
    env,
  );
}

function uvicorn(directory, python, port) {
  return start(directory, python, [
    "-m",
    "uvicorn",
    "main:app",
    "--host",
    "127.0.0.1",
    "--port",
    port,
  ]);
}

const tools = {
  a2: () =>
    start("a2-footprints", "npm", ["run", "dev", "--", "--port", "8181"], {
      REVIEW_API_PORT: "8111",
      SAM3_PORT: "8112",
      CVSCAN_API_URL: process.env.CVSCAN_API_URL || "http://127.0.0.1:8112",
      CORS_ORIGINS: [
        "http://127.0.0.1:8181",
        "http://localhost:8181",
        process.env.CORS_ORIGINS,
      ]
        .filter(Boolean)
        .join(","),
    }),
  satellite: () =>
    Promise.race([
      uvicorn("cv-scan-satellite/backend", "venv/bin/python", "8100"),
      vite("cv-scan-satellite/frontend", "8182", { CV_SCAN_API_PORT: "8100" }),
    ]),
  thermal: () =>
    Promise.race([
      uvicorn("thermalpredict-ai/backend", "../.venv/bin/python", "8101"),
      vite("thermalpredict-ai/frontend", "8183", {
        THERMALPREDICT_API_PORT: "8101",
      }),
    ]),
  traffic: async () => {
    const [code] = await start("traffic-geoai", "npm", [
      "run",
      "build:companion",
    ]);
    if (stopping) return [null];
    if (code !== 0) throw new Error("Traffic GeoAI build failed");
    return start("traffic-geoai", "npm", ["start"], { PORT: "8184" });
  },
  ndc: () => start("ndc-data-explorer", "node", ["scripts/dev_sherpai.mjs"]),
};

const requested = process.argv.slice(2);
const selected = requested.length
  ? [...new Set(requested)]
  : Object.keys(tools);
if (selected.some((name) => !Object.hasOwn(tools, name))) {
  console.error("Choose from " + Object.keys(tools).join(", "));
  process.exitCode = 1;
} else {
  process.once("SIGINT", () => stop("SIGINT"));
  process.once("SIGTERM", () => stop("SIGTERM"));
  try {
    await Promise.all(
      selected.map(async (name) => {
        const [code] = await tools[name]();
        if (!stopping) throw new Error(name + " exited with status " + code);
      }),
    );
  } catch (error) {
    if (!stopping) {
      console.error(error.message);
      process.exitCode = 1;
      stop();
    }
  }
}
