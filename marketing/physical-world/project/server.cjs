const fs = require("node:fs"),
  crypto = require("node:crypto"),
  cp = require("node:child_process");
const root = process.env.ROOT,
  web = root + "/apps/web",
  src = process.env.SOURCE || root,
  cache = process.env.CACHE;
const password = crypto.randomBytes(20).toString("hex");
fs.writeFileSync(cache + "/local-password", password, { mode: 0o600 });
for (const file of [
  "ann-arbor-driving-2026-12-07.mbtiles",
  "ann-arbor-reality-plus-2km.scene.gz",
]) {
  const dst = web + "/map-data/" + file;
  if (!fs.existsSync(dst))
    fs.copyFileSync(src + "/apps/web/map-data/" + file, dst);
}
const child = cp.spawn(
  process.execPath,
  [
    root + "/node_modules/next/dist/bin/next",
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3576",
  ],
  {
    cwd: web,
    stdio: "inherit",
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      SHERPAI_GATE_USER: "film_editor",
      SHERPAI_GATE_PASSWORD: password,
      SHERPAI_GATE_SECRET: crypto.randomBytes(36).toString("hex"),
      SHERPAI_ACCOUNTS_DB: cache + "/accounts-" + process.pid + ".sqlite",
      SHERPAI_REAL_ESTATE_CITY_SNAPSHOT: src + "/.local-db/estate-city.sqlite",
    },
  },
);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
