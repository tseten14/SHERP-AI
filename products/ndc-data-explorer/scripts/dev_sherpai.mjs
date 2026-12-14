/* Run the standalone explorer on ports reserved for SherpAI companions. */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const webPort = "8086";
const child = spawn("npm", ["run", "dev:servers"], {
  cwd: fileURLToPath(new URL("../", import.meta.url)),
  env: {
    ...process.env,
    API_BIND_HOST: host,
    API_PORT: "8789",
    NDC_WEB_HOST: host,
    NDC_WEB_PORT: webPort,
    FRONTEND_ORIGIN: `http://${host}:${webPort},http://localhost:${webPort}`,
  },
  stdio: "inherit",
});

child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => { process.exitCode = code ?? 1; });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => child.kill(signal));
}
