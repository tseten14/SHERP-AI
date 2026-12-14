import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { seedMapArchive } from "./seed-map-archive.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const local = join(root, ".local-db");
const cluster = join(local, "postgres");
const socket = join(local, "socket");
const port = "55491"; // Socket suffix. This server has no TCP listener.
const owner = "sherp_map_owner";
const name = "sherp_map";
const brew = [
  "/opt/homebrew/opt/postgresql@17/bin",
  "/usr/local/opt/postgresql@17/bin",
];
const pgBin =
  process.env.PG_BIN ?? brew.find((path) => existsSync(join(path, "pg_ctl")));
const command = (tool: string) => (pgBin ? join(pgBin, tool) : tool);

function run(tool: string, args: string[]) {
  execFileSync(command(tool), args, { cwd: root, stdio: "inherit" });
}

function status() {
  return (
    existsSync(join(cluster, "PG_VERSION")) &&
    spawnSync(command("pg_ctl"), ["-s", "-D", cluster, "status"], {
      stdio: "ignore",
    }).status === 0
  );
}

function url(role: string) {
  return `postgresql://${role}@localhost/${name}?host=${encodeURIComponent(socket)}&port=${port}`;
}

const env = {
  MAP_DATABASE_URL: url("sherp_map_app"),
  MAP_PIPELINE_DATABASE_URL: url(owner),
  MAP_TILE_DATABASE_URL: url("sherp_map_tiles"),
};

async function start() {
  await mkdir(socket, { recursive: true, mode: 0o700 });
  // Local trust authentication relies on a private socket directory and disabled TCP.
  await chmod(local, 0o700);
  await chmod(socket, 0o700);
  if (!existsSync(join(cluster, "PG_VERSION"))) {
    run("initdb", [
      "-D",
      cluster,
      "-U",
      owner,
      "--no-locale",
      "--encoding=UTF8",
      "--auth-local=trust",
      "--auth-host=reject",
    ]);
  }
  if (!status()) {
    const quoted = "'" + socket.replaceAll("'", "'\\''") + "'";
    run("pg_ctl", [
      "-D",
      cluster,
      "-l",
      join(local, "postgres.log"),
      "-w",
      "start",
      "-o",
      `-c listen_addresses='' -k ${quoted} -p ${port}`,
    ]);
  }

  const admin = postgres({
    host: socket,
    port: Number(port),
    user: owner,
    database: "postgres",
    max: 1,
  });
  try {
    if (!(await admin`SELECT 1 FROM pg_database WHERE datname=${name}`).length)
      await admin`CREATE DATABASE ${admin(name)}`;
  } finally {
    await admin.end();
  }

  const psql = [
    "-X",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    "-h",
    socket,
    "-p",
    port,
    "-U",
    owner,
    "-d",
    name,
  ];
  run("psql", [
    ...psql,
    "--single-transaction",
    "-f",
    join(root, "apps/web/map-data/schema.sql"),
    "-f",
    join(root, "data-pipeline/catalog.sql"),
    "-f",
    join(root, "data-pipeline/local-serving.sql"),
    "-v",
    "tile_role=sherp_map_tiles",
    "-f",
    join(root, "services/tiles/read-role.sql"),
  ]);

  const sql = postgres(env.MAP_PIPELINE_DATABASE_URL, {
    max: 1,
    connect_timeout: 4,
  });
  try {
    if (!(await sql`SELECT 1 FROM public.map_catalog WHERE id=1`).length) {
      execFileSync(
        process.execPath,
        [join(root, "apps/web/scripts/prepare-map.mjs")],
        { cwd: root, stdio: "inherit" },
      );
      await seedMapArchive(
        sql,
        join(root, "apps/web/map-data/ann-arbor.mbtiles"),
        local,
      );
    }
  } finally {
    await sql.end();
  }
  await writeFile(
    join(local, ".env"),
    Object.entries(env)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(""),
    { mode: 0o600 },
  );
  console.log("Local map PostGIS ready in .local-db/.");
}

const [action, ...args] = process.argv.slice(2);
switch (action) {
  case "start":
    await start();
    break;
  case "stop":
    if (status()) run("pg_ctl", ["-D", cluster, "-w", "-m", "fast", "stop"]);
    else console.log("Local map PostGIS is stopped.");
    break;
  case "status":
    console.log(
      status()
        ? "Local map PostGIS is running."
        : "Local map PostGIS is stopped.",
    );
    break;
  case "dev":
  case "web":
    await start();
    process.exitCode = await new Promise<number>((resolve, reject) => {
      spawn(
        process.execPath,
        [
          ...(action === "dev"
            ? ["scripts/dev-server.mjs"]
            : ["scripts/dev-companions.mjs", "--start-web"]),
          "--hostname",
          "127.0.0.1",
          ...args,
        ],
        {
          cwd: root,
          env: { ...process.env, MAP_DATABASE_URL: env.MAP_DATABASE_URL },
          stdio: "inherit",
        },
      )
        .on("error", reject)
        .on("exit", (code) => resolve(code ?? 1));
    });
    break;
  default:
    throw Error(
      "Usage: node data-pipeline/local-db.ts <start|stop|status|dev|web>",
    );
}
