import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

const port = Number(process.env.SHERPAI_GEODATA_WEB_PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("Use test-postgis.py --web to allocate a test port.");
const url = `http://127.0.0.1:${port}`;

export default defineConfig({
  ...config,
  use: { ...config.use, baseURL: url },
  webServer: {
    ...config.webServer,
    command: `npm run start -- --hostname 127.0.0.1 --port ${port}`,
    url,
    reuseExistingServer: false,
  },
});
