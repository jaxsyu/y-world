import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  webServer: {
    command: "pnpm exec vite --config vite.e2e.config.ts",
    port: 5199,
    reuseExistingServer: !process.env.CI,
  },
  use: {
    trace: "on-first-retry",
    baseURL: "http://127.0.0.1:5199",
  },
});