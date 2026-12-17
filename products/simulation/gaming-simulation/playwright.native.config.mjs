import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "site-native.spec.mjs",
  workers: 1,
  timeout: 180000,
  use: {
    baseURL: process.env.SHERPAI_PUBLIC_ORIGIN,
    headless: true,
    launchOptions: { args: ["--mute-audio"] },
    actionTimeout: 10000,
    viewport: { width: 1440, height: 960 },
    reducedMotion: "reduce",
  },
});
