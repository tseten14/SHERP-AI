import {
  roamRoute,
  cityRoute,
  gameRoute,
  gamingRequest,
} from "../products/simulation/gaming-simulation/scripts/launcher.mjs";
import { stopGame } from "../products/simulation/gaming-simulation/scripts/session.mjs";
import { existingMongoSocket } from "./local-mongo.mjs";
import {
  authorizeUpgrade,
  companionEnvironment,
  mountedCookies,
  stripHostCookie,
} from "./companion-boundary.mjs";
import { startMappingServices } from "./dev-mapping.mjs";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import next from "next";
import { companionMount } from "../apps/web/src/lib/companion-mount.mjs";
import { geoVideoReady } from "../apps/web/src/lib/geo-video-readiness.mjs";
import {
  GATE_COOKIE,
  gateTokenValid,
  readCookie,
} from "../apps/web/src/lib/site-gate.mjs";

const { values: flags } = parseArgs({
  options: {
    "game-only": { type: "boolean", default: false },
    hostname: { type: "string", short: "H", default: "127.0.0.1" },
    port: { type: "string", short: "p", default: process.env.PORT || "3000" },
    help: { type: "boolean", short: "h" },
  },
});
if (flags.help) {
  console.log(
    "npm run dev -- [--port <port>] [--hostname 127.0.0.1|localhost]",
  );
  process.exit(0);
}

const host = flags.hostname;
const port = Number(flags.port);
if (
  !["127.0.0.1", "localhost"].includes(host) ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535
) {
  throw Error(
    "Use a loopback hostname (127.0.0.1 or localhost) and a valid port.",
  );
}

// Standalone Next.js forwards local launch requests to this loopback service.
// Return before loading the site environment, databases and companion workers.
if (flags["game-only"]) {
  const local = createServer((req, res) => {
    if (!["localhost", "127.0.0.1"].some((name) => req.headers.host === name + ":" + port)) {
      res.writeHead(403).end();
    } else if (req.url === "/" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" });
      res.end('<!doctype html><html lang="en"><title>SherpAI local games</title><main><h1>SherpAI</h1><a href="/local-games/gaming-simulation">Gaming Simulation</a></main></html>');
    } else if (req.url === gameRoute || req.url === cityRoute || req.url === roamRoute) {
      gamingRequest(req, res).catch(() => res.writeHead(500).end());
    } else {
      res.writeHead(404).end();
    }
  });
  local.listen(port, host);
  await once(local, "listening");
  console.log("SherpAI local games at http://" + host + ":" + port);
  const closeLauncher = () => {
    stopGame();
    local.close();
  };
  process.once("SIGTERM", closeLauncher);
  process.once("SIGINT", closeLauncher);
  await once(local, "close");
  process.exit(0);
}

const root = fileURLToPath(new URL("../", import.meta.url));
const products = join(root, "products");
// macOS has a 104-byte limit on Unix socket paths.
const runtime = await mkdtemp(
  join(process.platform === "darwin" ? "/tmp" : tmpdir(), "sherpai-"),
);
const origins = ["127.0.0.1", "localhost"].map(
  (name) => `http://${name}:${port}`,
);
const origin = `http://${host}:${port}`;
process.env.SHERPAI_DEV_ORIGIN = origin;
process.env.NODE_ENV = "development";
// Take the shared worker environment before reading the site's .env files.
// Add model credentials back only for the worker that downloads the weights.
const workerEnv = companionEnvironment(process.env);
const modelCredentialKeys = ["HF_TOKEN", "HUGGING_FACE_HUB_TOKEN", "HUGGINGFACE_HUB_TOKEN"];
for (const key of modelCredentialKeys) delete workerEnv[key];

const web = join(root, "apps/web");

function loadEnvFile(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 1) continue;
    const key = trimmed.slice(0, separator).trim();
    if (process.env[key] !== undefined) continue;
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    )
      value = value.slice(1, -1);
    process.env[key] = value;
  }
}

loadEnvFile(join(web, ".env"));
loadEnvFile(join(web, ".env.local"));
const sam3Env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => key.startsWith("SAM3_") || modelCredentialKeys.includes(key),
  ),
);
// Match the Next CLI workspace cwd when loading next.config.ts.
process.chdir(web);
// Turbopack can repeatedly reload the shell on an HMR hash mismatch in this
// custom development server. Use Webpack Fast Refresh for the integrated app.
process.env.SHERPAI_NATIVE_GAME_LAUNCHER = "mounted";
const nextApp = next({
  dev: true,
  webpack: true,
  dir: web,
  hostname: host,
  port,
});
const handleNext = nextApp.getRequestHandler();
const frontends = new Map();
let webReady = false;
let exploreMapPreparation;
const children = new Set();
let stopping = false;

function worker(label, directory, command, args, env = {}) {
  if (stopping) return;
  const child = spawn(command, args, {
    cwd: join(products, directory),
    env: { ...workerEnv, ...env },
    stdio: ["ignore", "inherit", "inherit"],
    detached: true,
  });
  children.add(child);
  child.once("error", (error) => console.error(`[${label}] ${error.message}`));
  child.once("exit", (code, signal) => {
    if (!stopping && (signal || code !== 0)) {
      console.error(`[${label}] exited (${signal ?? code})`);
    }
  });
  child.once("close", () => children.delete(child));
  return child;
}

function canConnect(options) {
  return new Promise((resolve) => {
    const socket = createConnection(options);
    const done = (ready) => {
      socket.destroy();
      resolve(ready);
    };
    socket.setTimeout(500, () => done(false));
    socket.once("error", () => done(false));
    socket.once("connect", () => done(true));
  });
}

// Auto-start only the cluster belonging to this checkout. A configured
// external database has its own lifecycle, even when it runs on localhost.
async function prepareMapDatabase(connection = process.env.MAP_DATABASE_URL) {
  const configured = URL.parse(connection || "");
  const socket = join(root, ".local-db", "socket");
  if (configured?.searchParams.get("host") !== socket) return;
  const port = configured.searchParams.get("port");
  if (await canConnect({ path: join(socket, `.s.PGSQL.${port}`) })) return;
  const child = worker("Map PostGIS", "..", process.execPath, [
    "data-pipeline/local-db.ts",
    "start",
  ]);
  if (!child) return;
  const [code] = await once(child, "exit");
  if (code !== 0) console.error("[Map PostGIS] Map data may be unavailable.");
}

async function trafficDatabaseUrl() {
  if (process.env.MONGO_URL) return process.env.MONGO_URL;
  const configuredPath = process.env.TRAFFIC_MONGO_DB_PATH;
  if (!configuredPath && (await canConnect({ port: 27017, host: "localhost" })))
    return;

  // Reuse the data directory from the documented Homebrew setup when available.
  const homes = ["/opt/homebrew", "/usr/local"];
  const defaultHome =
    process.platform === "darwin" &&
    homes.find(
      (home) =>
        existsSync(join(home, "bin/mongod")) &&
        existsSync(join(home, "var/mongodb/WiredTiger")),
    );
  const data =
    configuredPath || (defaultHome && join(defaultHome, "var/mongodb"));
  if (!data) return;
  const existing = await existingMongoSocket(data, canConnect);
  if (existing) return `mongodb://${encodeURIComponent(existing)}/cmps369`;
  const socket = join(runtime, "mongo.sock");
  const log = join(runtime, "mongo.log");
  const mongo = worker(
    `Traffic MongoDB (log: ${log})`,
    "mobility/traffic-geoai",
    defaultHome ? join(defaultHome, "bin/mongod") : "mongod",
    [
      "--dbpath",
      data,
      "--bind_ip",
      socket,
      "--nounixsocket", // Keep only the explicitly bound socket.
      "--logpath",
      log,
    ],
  );
  for (
    let attempt = 0;
    mongo && mongo.exitCode === null && attempt < 50;
    attempt++
  ) {
    if (await canConnect({ path: socket }))
      return `mongodb://${encodeURIComponent(socket)}/cmps369`;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const concurrent = await existingMongoSocket(data, canConnect);
  if (concurrent) return `mongodb://${encodeURIComponent(concurrent)}/cmps369`;
  console.error(
    "[Traffic contacts] MongoDB socket unavailable. Check MONGO_URL or TRAFFIC_MONGO_DB_PATH.",
  );
  return undefined;
}

const a2 = companionMount("a2-footprints");
const satellite = companionMount("cv-scan-satellite");
const thermal = companionMount("thermalpredict-ai");
const traffic = companionMount("traffic-geoai");
const ndc = companionMount("ndc-data-explorer");
const roadmate = companionMount("autonomy-roadmate");
const sockets = {
  a2: join(runtime, "a2"),
  sam: join(runtime, "sam"),
  satellite: join(runtime, "sat"),
  thermal: join(runtime, "heat"),
  traffic: join(runtime, "traffic"),
  ndc: join(runtime, "ndc"),
};

let reviewKey;
const apiRoutes = [
  [a2, sockets.a2, "/api", () => reviewKey && { "x-api-key": reviewKey }],
  [satellite, sockets.satellite, ""],
  [thermal, sockets.thermal, "/api"],
  [traffic, sockets.traffic, "/api"],
  [ndc, sockets.ndc, "/api"],
];

const mounts = [...apiRoutes.map(([mount]) => mount), roadmate];

function sendError(res, code, message) {
  if (res.headersSent) return res.destroy();
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify({ detail: message }));
}

function removeHopHeaders(headers) {
  const nominated = String(headers.connection || "")
    .split(",")
    .map((name) => name.trim().toLowerCase());
  for (const name of [
    ...nominated,
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
  ]) {
    delete headers[name];
  }
}

function proxyApi(req, res, mount, socketPath, path, prefix, extraHeaders) {
  // Keep request and response streaming for inference uploads, jobs, and exports.
  const headers = { ...req.headers, ...extraHeaders };
  removeHopHeaders(headers);
  delete headers.forwarded;
  for (const name of Object.keys(headers)) {
    if (name.startsWith("x-forwarded-")) delete headers[name];
  }
  const upstream = request(
    { socketPath, path, method: req.method, headers },
    (response) => {
      const headers = response.headers;
      removeHopHeaders(headers);
      if (headers["set-cookie"]) {
        const cookies = mountedCookies(headers["set-cookie"], mount);
        if (cookies.length) headers["set-cookie"] = cookies;
        else delete headers["set-cookie"];
      }
      if (headers.location) {
        const location = URL.parse(headers.location);
        const internal =
          location && origins.includes(location.origin)
            ? location.pathname + location.search
            : headers.location;
        if (internal.startsWith("/") && !internal.startsWith("//")) {
          headers.location = mount + (prefix ? "" : "api/") + internal.slice(1);
        }
      }
      res.writeHead(response.statusCode, headers);
      response.on("error", () => res.destroy());
      response.pipe(res);
    },
  );
  upstream.on("error", () =>
    sendError(
      res,
      503,
      "The tool API is unavailable. Check the development terminal.",
    ),
  );
  res.on("close", () => upstream.destroy());
  req.on("error", () => upstream.destroy());
  req.pipe(upstream);
}

function allowedHost(req) {
  return origins.some((allowed) => allowed === `http://${req.headers.host}`);
}

function wantsDocument(req) {
  return (
    (req.method === "GET" || req.method === "HEAD") &&
    String(req.headers.accept ?? "").includes("text/html")
  );
}

function denyGate(req, res) {
  if (wantsDocument(req)) {
    const next = encodeURIComponent(req.url ?? "/");
    res.writeHead(302, {
      Location: `/login?next=${next}`,
      "Cache-Control": "no-store",
    });
    res.end();
    return;
  }
  sendError(res, 401, "Sign in required.");
}

function gateSession(req) {
  try {
    return readCookie(req.headers.cookie, GATE_COOKIE);
  } catch {
    return "";
  }
}

async function signedIn(req) {
  return gateTokenValid(gateSession(req));
}

function prepareExploreMap(session) {
  // Compiling the map for the first time can trigger Fast Refresh on the homepage.
  exploreMapPreparation ??= fetch(new URL("/map", origin), {
    headers: {
      Accept: "text/html",
      Cookie: `${GATE_COOKIE}=${session}`,
    },
    redirect: "manual",
    signal: AbortSignal.timeout(30000),
  })
    .then(async (response) => {
      await response.arrayBuffer();
      if (!response.ok) throw Error(`Explore Map returned ${response.status}.`);
    })
    .catch((error) => {
      console.warn(`Explore Map could not be prepared: ${error.message}`);
      exploreMapPreparation = undefined;
    });
  return exploreMapPreparation;
}

const server = createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    console.error(error);
    sendError(res, 500, "SherpAI request failed.");
  });
});

async function handleRequest(req, res) {
  if (!allowedHost(req))
    return sendError(res, 403, "Use the local SherpAI URL.");
  if (!req.url?.startsWith("/") || req.url.startsWith("//")) {
    return sendError(res, 400, "Use a relative request path.");
  }
  const { pathname, search } = new URL(req.url, origin);
  // Check the original spelling before dispatch. URL normalization can move
  // a path across a mount boundary by resolving a dot segment.
  if (pathname !== req.url.split("?")[0]) {
    return sendError(res, 400, "Invalid request path.");
  }
  if (pathname === gameRoute || pathname === cityRoute || pathname === roamRoute) {
    if (!(await signedIn(req))) return denyGate(req, res);
    return gamingRequest(req, res);
  }
  // Mounted tools bypass the Next.js proxy, so check the same session before dispatch.
  if (pathname.startsWith("/local-tools/")) {
    if (!(await signedIn(req))) return denyGate(req, res);
    stripHostCookie(req);
    // Roadmate serves TanStack server functions from the same full-stack Vite
    // mount as its framework assets. Validate requests before its SSR handler.
    if (
      pathname.startsWith(roadmate) &&
      req.method !== "GET" &&
      req.method !== "HEAD" &&
      ((req.headers.origin && !origins.includes(req.headers.origin)) ||
        req.headers["sec-fetch-site"] === "cross-site")
    ) {
      return sendError(res, 403, "Untrusted browser request.");
    }
    const api = apiRoutes.find(
      ([mount]) =>
        pathname === mount + "api" || pathname.startsWith(mount + "api/"),
    );
    if (api) {
      if (req.headers.origin && !origins.includes(req.headers.origin)) {
        return sendError(res, 403, "Untrusted browser origin.");
      }
      if (req.headers["sec-fetch-site"] === "cross-site") {
        return sendError(res, 403, "Untrusted browser request.");
      }
      const [mount, socket, prefix, extraHeaders] = api;
      const path = prefix + pathname.slice(mount.length + 3);
      return proxyApi(
        req,
        res,
        mount,
        socket,
        (path || "/") + search,
        prefix,
        extraHeaders?.(),
      );
    }
    for (const [mount, vite] of frontends) {
      if (pathname.startsWith(mount)) {
        res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
        return vite.middlewares(req, res, () =>
          sendError(res, 404, "Page not found."),
        );
      }
    }
    const tool = mounts.find((mount) => pathname === mount.slice(0, -1));
    if (tool) {
      res.writeHead(308, { Location: tool + search });
      return res.end();
    }
    return sendError(res, 503, "The tool is starting or unavailable.");
  }
  if (!webReady) return sendError(res, 503, "SherpAI is starting.");
  if (pathname === "/" && wantsDocument(req)) {
    const session = gateSession(req);
    if (await gateTokenValid(session)) await prepareExploreMap(session);
  }
  return handleNext(req, res);
}

// Vite registers upgrade listeners here. Only the public server listens on a port.
const hotReload = createServer();
server.prependListener("upgrade", (req, socket, head) => {
  if (
    !allowedHost(req) ||
    (req.headers.origin && !origins.includes(req.headers.origin))
  ) {
    socket.destroy();
    return;
  }
  const path = req.url?.split("?")[0] ?? "";
  if (!path.startsWith("/local-tools/")) return;
  if (
    !frontends.has(path) ||
    !["vite-hmr", "vite-ping"].includes(req.headers["sec-websocket-protocol"])
  ) return socket.destroy();
  void authorizeUpgrade(req, socket, signedIn, () => {
    hotReload.emit("upgrade", req, socket, head);
  });
});

function packageDir(dir) {
  let current = dir;
  while (!existsSync(join(current, "package.json"))) {
    const parent = dirname(current);
    if (parent === current) return dir;
    current = parent;
  }
  return current;
}

async function frontend(directory, base) {
  try {
    const dir = join(products, directory);
    const resolve = createRequire(join(packageDir(dir), "package.json"));
    const viteModule = pathToFileURL(
      join(dirname(resolve.resolve("vite/package.json")), "dist/node/index.js"),
    );
    const { createServer: createVite, loadEnv } = await import(viteModule.href);
    if (stopping) return;
    if (base === a2)
      reviewKey = loadEnv("development", dirname(dir), "").REVIEW_API_KEY;
    const vite = await createVite({
      root: dir,
      base,
      server: {
        middlewareMode: true,
        hmr: { server: hotReload, clientPort: port },
      },
    });
    if (stopping) return vite.close();
    frontends.set(base, vite);
  } catch (error) {
    console.error(`[${directory}] ${error.message}`);
  }
}

async function shutdown(code) {
  if (stopping) return;
  stopping = true;
  stopGame();
  server.close();
  server.closeAllConnections();
  // Each detached worker owns a process group. Signal its descendants too,
  // while leaving independently started services out of this shutdown.
  for (const child of children) {
    if (!child.pid) continue;
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch (error) {
      if (error.code !== "ESRCH") console.error(error.message);
    }
  }
  await Promise.race([
    Promise.allSettled([
      ...[...children].map((child) => once(child, "close")),
      ...[...frontends.values()].map((vite) => vite.close()),
      nextApp.close(),
    ]),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  for (const child of children) {
    if (child.pid) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") console.error(error.message);
      }
    }
  }
  await rm(runtime, { recursive: true, force: true });
  process.exit(code);
}

process.once("SIGINT", () => void shutdown(0));
process.once("SIGTERM", () => void shutdown(0));

try {
  server.listen(port, host);
  await once(server, "listening");
  // Next can exit while acquiring its checkout lock. Prepare it before
  // spawning detached workers that would outlive that exit.
  await nextApp.prepare();
  // An existing player owns its recordings and lifecycle. Start our own
  // worker only when the port is free, while Next and the other tools load.
  if (!(await canConnect({ host: "127.0.0.1", port: 8186 }))) {
    worker("Geo-Video", "vision/geo-video", "bash", ["dev.sh"], { ...sam3Env });
  } else if (await geoVideoReady("http://127.0.0.1:8186")) {
    console.log("[Geo-Video] Using the existing player on port 8186.");
  } else {
    console.error("[Geo-Video] Port 8186 is in use and the Geo-Video capabilities endpoint did not respond.");
  }
  worker("SAM 3", "vision/a2-footprints", "bash", ["scripts/dev/dev-model.sh"], {
    ...sam3Env,
    SAM3_SOCKET: sockets.sam,
  });
  await import("../apps/web/scripts/prepare-map.mjs");
  await prepareMapDatabase();
  try {
    await startMappingServices({ root, worker, canConnect, prepareMapDatabase });
  } catch (error) {
    console.warn(`[Mapping] ${error.message}`);
  }
  webReady = true;

  worker(
    "A2 Review",
    "vision/a2-footprints",
    "bash",
    ["scripts/dev/dev.sh"],
    {
      REVIEW_API_SOCKET: sockets.a2,
      SAM3_SOCKET: sockets.sam,
      // SAM 3.1 runs in CV Scan. The SAM worker only accepts engine=sam3.
      CVSCAN_SOCKET: sockets.satellite,
      CORS_ORIGINS: [...origins, process.env.CORS_ORIGINS]
        .filter(Boolean)
        .join(","),
    },
  );
  worker(
    "CV Scan Satellite",
    "vision/cv-scan-satellite/backend",
    "venv/bin/python",
    ["-m", "uvicorn", "main:app", "--uds", sockets.satellite],
    { SAM3_SHARED_SOCKET: sockets.sam },
  );
  worker("ThermalPredict", "climate/thermalpredict-ai/backend", "../.venv/bin/python", [
    "-m",
    "uvicorn",
    "main:app",
    "--uds",
    sockets.thermal,
  ]);
  const mongoUrl = await trafficDatabaseUrl();
  worker(
    "Traffic GeoAI",
    "mobility/traffic-geoai/backend",
    process.execPath,
    ["index.js"],
    {
      TRAFFIC_API_SOCKET: sockets.traffic,
      ...(mongoUrl && { MONGO_URL: mongoUrl }),
    },
  );
  worker(
    "NDC",
    "climate/ndc-data-explorer",
    process.execPath,
    ["--watch", "--watch-preserve-output", "--import", "tsx", "backend/server.js"],
    {
      NDC_API_SOCKET: sockets.ndc,
      FRONTEND_ORIGIN: origins.join(","),
    },
  );

  console.log(`\nSherpAI running at ${origin}`);
  console.log(
    "Analysis tools: A2, CV Scan, Geo-Video, ThermalPredict, Traffic GeoAI, NDC, Autonomy Roadmate.\n",
  );
  // Traffic Insights has a nested base and must be matched before contact pages.
  await frontend("mobility/traffic-geoai/frontend/traffic", traffic + "traffic/");
  await Promise.all([
    frontend("vision/a2-footprints/frontend", a2),
    frontend("vision/cv-scan-satellite/frontend", satellite),
    frontend("climate/thermalpredict-ai/frontend", thermal),
    frontend("mobility/traffic-geoai/frontend/contacts", traffic),
    frontend("climate/ndc-data-explorer/frontend", ndc),
    frontend("mobility/autonomy-roadmate", roadmate),
  ]);
  for (const mount of mounts) {
    console.log(
      `[${mount}] ${frontends.has(mount) ? "ready" : "did not start"}`,
    );
  }
} catch (error) {
  console.error(
    error.code === "EADDRINUSE"
      ? `Port ${port} is already in use. Stop the previous server or pass --port.`
      : error,
  );
  await shutdown(1);
}
