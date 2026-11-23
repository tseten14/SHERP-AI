import {defineConfig,devices} from "@playwright/test";
export default defineConfig({
  testDir:"./tests",
  fullyParallel:true,
  reporter:[["list"],["html",{open:"never"}]],
  use:{baseURL:"http://127.0.0.1:3001",trace:"retain-on-failure",screenshot:"only-on-failure",launchOptions:process.env.CI?{}:{channel:"chrome"}},
  projects:[{name:"chromium",use:{...devices["Desktop Chrome"]}}],
  webServer:{command:"npm run start -- --port 3001",url:"http://127.0.0.1:3001",reuseExistingServer:true,timeout:120000}
});
