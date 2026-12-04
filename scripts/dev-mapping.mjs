import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";

const loopback = "127.0.0.1";
const geoPort = 8767;
const modelPort = 8768;
const localRole = "sherp_geodata_app";

async function prepareGeoDataSchema(root, worker, prepareMapDatabase) {
  const envFile = join(root, ".local-db", ".env");
  if (!existsSync(envFile))
    throw Error("Start the local PostGIS database with npm run db:start.");
  const ownerUrl = readFileSync(envFile, "utf8")
    .match(/^MAP_PIPELINE_DATABASE_URL=(.+)$/m)?.[1]
    ?.trim();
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
  const schema = join(root, "products/geodata-engine/backend");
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
  if (geo && map) return;
  if ((geo || map) && !token)
    throw Error(
      "Set SHERPAI_MAPPING_TOKEN when using a configured mapping service.",
    );

  const interpreter =
    process.env.SHERPAI_MAPPING_PYTHON ??
    join(root, "products/geodata-engine/.venv/bin/python");
  if (!existsSync(interpreter))
    throw Error(
      "Install the mapping dependencies in products/geodata-engine/.venv to start GeoData and MapDiff locally.",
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
    if (await canConnect({ host: loopback, port: geoPort }))
      throw Error(
        "GeoData's local port is already in use. Configure its URL and token to use an existing service.",
      );
    const database =
      process.env.SHERPAI_GEODATA_DATABASE_URL ||
      (await prepareGeoDataSchema(root, worker, prepareMapDatabase));
    worker(
      "GeoData Engine",
      "geodata-engine",
      interpreter,
      [
        "-m",
        "uvicorn",
        "geodata_engine.api:app",
        "--host",
        loopback,
        "--port",
        String(geoPort),
      ],
      {
        PYTHONPATH: [
          contracts,
          join(root, "products/geodata-engine/backend"),
        ].join(delimiter),
        PYSPARK_PYTHON: interpreter,
        ...(jdk && { JAVA_HOME: jdk }),
        SHERPAI_GEODATA_DATABASE_URL: database,
        SHERPAI_MAPPING_TOKEN: serviceToken,
      },
    );
    process.env.SHERPAI_GEODATA_URL = `http://${loopback}:${geoPort}`;
  }

  process.env.SHERPAI_MAPPING_TOKEN = serviceToken;
  if (!map) {
    if (await canConnect({ host: loopback, port: modelPort }))
      throw Error(
        "MapDiff's local port is already in use. Configure its URL and token to use an existing service.",
      );
    worker(
      "MapDiff AI",
      "mapdiff-ai",
      interpreter,
      [
        "-m",
        "uvicorn",
        "mapdiff_ai.api:app",
        "--host",
        loopback,
        "--port",
        String(modelPort),
      ],
      {
        PYTHONPATH: [contracts, join(root, "products/mapdiff-ai")].join(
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
    process.env.SHERPAI_MAPDIFF_URL = `http://${loopback}:${modelPort}`;
  }
}
