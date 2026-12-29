import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = 4318;

// Runs against dist/. Build it first, with SITE_TEST=on.
export default defineConfig({
  testDir: ".",
  outputDir: join(import.meta.dirname, "../.build/playwright"),
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  workers: 2,
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${PORT}`, reducedMotion: "reduce" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 5"], viewport: { width: 360, height: 780 } } },
  ],
  webServer: {
    command: `node tools/serve.mts --port ${PORT}`,
    cwd: join(import.meta.dirname, ".."),
    url: `http://127.0.0.1:${PORT}/`,
    // a server from another worktree would show a different build
    reuseExistingServer: false,
  },
});
