import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { delimiter, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const loopback = "127.0.0.1";
const geoPort = 8767;
const modelPort = 8768;
const localRole = "sherp_geodata_app";

async function availablePort(preferred, canConnect) {
  if (!(await canConnect({ host: loopback, port: preferred })))
    return preferred;
  const listener = createServer().listen(0, loopback);
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function waitForService(label, child, port, canConnect) {
  const deadline = Date.now() + 20_000;
  while (
    child?.pid &&
    child.exitCode === null &&
    child.signalCode === null &&
    Date.now() < deadline
  ) {
    if (await canConnect({ host: loopback, port })) return;
    await delay(100);
  }
  throw Error(label + " did not become ready.");
}

async function prepareGeoDataSchema(root, worker, prepareMapDatabase) {
  const envFile = join(root, ".local-db", ".env");
  if (!existsSync(envFile))
    throw Error("Start the local PostGIS database with npm run db:start.");
  const ownerUrl = readFileSync(envFile, "utf8")
    .match(/^MAP_PIPELINE_DATABASE_URL=(.+)$/m)?.[1]
    ?.trim();
  // Schema initialization uses the local owner socket. Only the restricted
  // runtime role returned at the end of this function reaches the API worker.
  const owner = URL.parse(ownerUrl ?? "");
  if (
    owner?.username !== "sherp_map_owner" ||
    owner.password ||
    owner.searchParams.get("host") !== join(root, ".local-db", "socket")
  ) {
    throw Error(
      "The GeoData schema requires the local map database owner socket.",
    );
  }
  await prepareMapDatabase(owner.href);
  const pgBin = [
    process.env.PG_BIN,
    "/opt/homebrew/opt/postgresql@17/bin",
    "/usr/local/opt/postgresql@17/bin",
  ].find((dir) => dir && existsSync(join(dir, "psql")));
  const schema = join(root, "products/mapping/geodata-engine/backend");
  const processHandle = worker(
    "GeoData schema",
    "..",
    pgBin ? join(pgBin, "psql") : "psql",
    [
      owner.href,
      "-X",
      "-q",
      "--single-transaction",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='${localRole}') THEN CREATE ROLE ${localRole} LOGIN; END IF; END $$;`,
      "-f",
      join(schema, "schema.sql"),
      "-v",
      `runtime_role=${localRole}`,
      "-f",
      join(schema, "runtime-role.sql"),
    ],
    { PGOPTIONS: "-c client_min_messages=warning" },
  );
  if (!processHandle || (await once(processHandle, "exit"))[0] !== 0) {
    throw Error("Could not initialize the local GeoData schema.");
  }
  owner.username = localRole;
  return owner.href;
}

export async function startMappingServices({
  root,
  worker,
  canConnect,
  prepareMapDatabase,
}) {
  const {
    SHERPAI_GEODATA_URL: geo,
    SHERPAI_MAPDIFF_URL: map,
    SHERPAI_MAPPING_TOKEN: token,
  } = process.env;
  // An existing service must already know the token. A fresh token can be
  // shared automatically only when this launcher starts both services.
  if ((geo || map) && !token)
    throw Error(
      "Set SHERPAI_MAPPING_TOKEN when using a configured mapping service.",
    );
  if (geo && map) return;

  const interpreter =
    process.env.SHERPAI_MAPPING_PYTHON ??
    join(root, "products/mapping/geodata-engine/.venv/bin/python");
  if (!existsSync(interpreter))
    throw Error(
      "Install the mapping dependencies in products/mapping/geodata-engine/.venv to start GeoData and MapDiff locally.",
    );
  const serviceToken = token || randomBytes(32).toString("hex");
  const contracts = join(root, "packages/mapping-contracts/python");
  const jdk =
    process.env.JAVA_HOME ||
    ["/opt/homebrew", "/usr/local"]
      .map((base) =>
        join(base, "opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"),
      )
      .find((home) => existsSync(join(home, "bin/java")));

  if (!geo) {
    const database =
      process.env.SHERPAI_GEODATA_DATABASE_URL ||
      (await prepareGeoDataSchema(root, worker, prepareMapDatabase));
    const port = await availablePort(geoPort, canConnect);
    const child = worker(
      "Data Ingestion Pipeline",
      "mapping/geodata-engine",
      interpreter,
      [
        "-m",
        "uvicorn",
        "geodata_engine.api:app",
        // Restart the driver when worker code changes. Spark otherwise imports
        // new Python modules in workers while the live driver keeps the old ones.
        "--reload",
        "--reload-dir",
        join(root, "products/mapping/geodata-engine/backend/geodata_engine"),
        "--reload-dir",
        contracts,
        "--host",
        loopback,
        "--port",
        String(port),
      ],
      {
        PYTHONPATH: [
          contracts,
          join(root, "products/mapping/geodata-engine/backend"),
        ].join(delimiter),
        PYSPARK_PYTHON: interpreter,
        ...(jdk && { JAVA_HOME: jdk }),
        SHERPAI_GEODATA_DATABASE_URL: database,
        SHERPAI_MAPPING_TOKEN: serviceToken,
      },
    );
    await waitForService("Data Ingestion Pipeline", child, port, canConnect);
    process.env.SHERPAI_GEODATA_URL = `http://${loopback}:${port}`;
  }

  process.env.SHERPAI_MAPPING_TOKEN = serviceToken;
  if (!map) {
    const port = await availablePort(modelPort, canConnect);
    const child = worker(
      "MapDiff AI",
      "mapping/mapdiff-ai",
      interpreter,
      [
        "-m",
        "uvicorn",
        "mapdiff_ai.api:app",
        "--host",
        loopback,
        "--port",
        String(port),
      ],
      {
        PYTHONPATH: [contracts, join(root, "products/mapping/mapdiff-ai")].join(
          delimiter,
        ),
        SHERPAI_GEODATA_URL: process.env.SHERPAI_GEODATA_URL,
        SHERPAI_MAPPING_TOKEN: serviceToken,
        ...(process.env.SHERPAI_MAPDIFF_ARTIFACT_DIR && {
          SHERPAI_MAPDIFF_ARTIFACT_DIR:
            process.env.SHERPAI_MAPDIFF_ARTIFACT_DIR,
        }),
        ...(process.env.SHERPAI_MAPDIFF_JOB_DB && {
          SHERPAI_MAPDIFF_JOB_DB: process.env.SHERPAI_MAPDIFF_JOB_DB,
        }),
      },
    );
    await waitForService("MapDiff AI", child, port, canConnect);
    process.env.SHERPAI_MAPDIFF_URL = `http://${loopback}:${port}`;
  }
}
