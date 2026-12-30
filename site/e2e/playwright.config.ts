import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = 4318;
/** The copy of the site with analytics, for analytics.spec.ts. */
export const ANALYTICS_PORT = 4319;

const serve = (port: number, dir: string) => ({
  command: `node tools/serve.mts --port ${port} --dir ${dir}`,
  cwd: join(import.meta.dirname, ".."),
  url: `http://127.0.0.1:${port}/`,
  // a server from another worktree would show a different build
  reuseExistingServer: false,
});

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
    { name: "phone", testIgnore: "analytics.spec.ts", use: { ...devices["Pixel 5"], viewport: { width: 360, height: 780 } } },
  ],
  webServer: [serve(PORT, "dist"), serve(ANALYTICS_PORT, ".build/analytics-dist")],
});
