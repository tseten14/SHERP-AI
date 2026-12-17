import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { companionEnvironment } from "./companion-boundary.mjs";

const root = new URL("../", import.meta.url);
const products = new URL("products/", root);
const groups = new Map();
const useProcessGroups = process.platform !== "win32";
let stopping = false;

function stopGroup(group, signal = "SIGTERM") {
  for (const child of group) {
    try {
      if (useProcessGroups) process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch (error) {
      if (error.code !== "ESRCH") console.error(error.message);
    }
  }
}

function stop(signal) {
  if (stopping) return;
  stopping = true;
  for (const group of groups.values()) stopGroup(group, signal);
}

function start(group, directory, command, args, env = {}) {
  const child = spawn(command, args, {
    cwd: fileURLToPath(new URL(directory, products)),
    env: { ...companionEnvironment(process.env), ...env },
    stdio: "inherit",
    detached: useProcessGroups,
  });
  if (child.pid) group.add(child);
  const exited = once(child, "exit");
  child.once("close", () => group.delete(child));
  return exited;
}

function vite(start, directory, port, env) {
  return start(
    directory,
    "npm",
    ["run", "dev", "--", "--host", "127.0.0.1", "--port", port, "--strictPort"],
    env,
  );
}

function uvicorn(start, directory, python, port) {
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

// Standalone ports must match the local targets in companion-apps.ts.
// Geo-Video has a separate launcher so this default set can run without it.
const tools = {
  a2: (start) =>
    start("vision/a2-footprints", "npm", ["run", "dev", "--", "--port", "8181"], {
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
  satellite: (start) =>
    Promise.race([
      uvicorn(start, "vision/cv-scan-satellite/backend", "venv/bin/python", "8100"),
      vite(start, "vision/cv-scan-satellite/frontend", "8182", {
        CV_SCAN_API_PORT: "8100",
      }),
    ]),
  thermal: (start) =>
    Promise.race([
      uvicorn(
        start,
        "climate/thermalpredict-ai/backend",
        "../.venv/bin/python",
        "8101",
      ),
      vite(start, "climate/thermalpredict-ai/frontend", "8183", {
        THERMALPREDICT_API_PORT: "8101",
      }),
    ]),
  traffic: async (start) => {
    const [code] = await start("mobility/traffic-geoai", "npm", [
      "run",
      "build:companion",
    ]);
    if (stopping) return [null];
    if (code !== 0) throw new Error("Traffic GeoAI build failed");
    return start("mobility/traffic-geoai", "npm", ["start"], { PORT: "8184" });
  },
  ndc: (start) =>
    start("climate/ndc-data-explorer", "node", ["scripts/dev_sherpai.mjs"]),
  roadmate: (start) =>
    vite(start, "mobility/autonomy-roadmate", "8185", { ROADMATE_BASE_PATH: "/" }),
};

const [option, ...args] = process.argv.slice(2);
const web = option === "--start-web" ? "start" : null;
const requested = web ? [] : process.argv.slice(2);
const selected = requested.length
  ? [...new Set(requested)]
  : Object.keys(tools);

async function launch(name, run) {
  const group = new Set();
  groups.set(name, group);
  try {
    const [code, signal] = await run(start.bind(null, group));
    if (stopping) return;
    if (name === "SHERP-AI") {
      process.exitCode = code ?? 1;
    } else {
      throw new Error("exited with " + (signal ?? "status " + code));
    }
  } catch (error) {
    if (!stopping) {
      console.error(name + ": " + error.message);
      if (!web || name === "SHERP-AI") process.exitCode = 1;
    }
  } finally {
    stopGroup(group);
    groups.delete(name);
    if (name === "SHERP-AI") stop();
  }
}

if (selected.some((name) => !Object.hasOwn(tools, name))) {
  console.error("Choose from " + Object.keys(tools).join(", "));
  process.exitCode = 1;
} else {
  process.once("SIGINT", () => stop("SIGINT"));
  process.once("SIGTERM", () => stop("SIGTERM"));

  const running = selected.map((name) => launch(name, tools[name]));
  if (web) {
    running.push(
      launch("SHERP-AI", (start) =>
        start("..", "npm", [
          "run",
          web,
          "--workspace=@sherpai/web",
          "--",
          ...args,
        ]),
      ),
    );
  }
  await Promise.all(running);
}
