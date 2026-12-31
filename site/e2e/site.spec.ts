import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PLUGIN = "/plugins/stylelint/";
// every plugin's page, because each README can break its own
const sitemap = readFileSync(join(import.meta.dirname, "../dist/sitemap.xml"), "utf8");
const PAGES = [...[...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => new URL(match[1] ?? "").pathname), "/does-not-exist/"];

for (const path of PAGES) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`${path} works in ${colorScheme} mode`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        // the browser reports the 404 page's own status as an error
        if (message.type() === "error" && !message.text().includes("status of 404")) errors.push(message.text());
      });
      await page.emulateMedia({ colorScheme });
      await page.goto(path);
      await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^js$/);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, "nothing is wider than the screen").toBeLessThanOrEqual(0);
      const ids = await page.evaluate(() => [...document.querySelectorAll("[id]")].map((element) => element.id));
      expect(ids.filter((id, i) => ids.indexOf(id) !== i), "no id is used twice").toEqual([]);
      const dead = await page.evaluate(() =>
        [...document.querySelectorAll('a[href^="#"]')].map((link) => link.getAttribute("href") ?? "").filter((href) => !document.getElementById(href.slice(1))),
      );
      expect(dead, "every link within the page has a target").toEqual([]);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"]).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}

test("searches, and opens a plugin from the result", async ({ page }) => {
  await page.goto("/");
  const search = page.getByRole("searchbox");
  await search.fill("no such plugin");
  await expect(page.getByRole("status")).toHaveText("0 plugins");
  await search.fill("SCSS lint");
  await expect(page).toHaveURL(/\?q=SCSS\+lint$/);
  await page.getByRole("link", { name: "Stylelint", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${PLUGIN}$`));
  await page.goBack();
  await expect(search).toHaveValue("SCSS lint");
});

test("copies the install command and the agent prompt", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(PLUGIN);
  await page.getByRole("button", { name: "Copy install command" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("npm install --save-dev @andrewconnell/heft-stylelint-plugin");
  await page.getByRole("tab", { name: "Agent" }).click();
  await page.getByRole("tabpanel").getByRole("button", { name: "Copy agent prompt" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`${PLUGIN}llms.txt`);
});

test("shows the runbook, and copies it and the agent prompt", async ({ page, context, request }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(PLUGIN);
  await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Agent runbook" }).click();
  const runbook = page.getByRole("region", { name: "Agent runbook" });
  await expect(runbook.getByRole("heading", { name: "Agent runbook" })).toBeInViewport();
  await runbook.getByRole("button", { name: "Copy agent prompt" }).click();
  await expect(runbook.getByRole("button", { name: "Copy agent prompt" })).toContainText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`${PLUGIN}llms.txt and follow it`);
  await runbook.getByRole("button", { name: "Copy runbook" }).click();
  const file = await (await request.get(`${PLUGIN}llms.txt`)).text();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(file);
});

test("the runbook is where the agent prompt says", async ({ request }) => {
  const response = await request.get(`${PLUGIN}llms.txt`);
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain("@andrewconnell/heft-stylelint-plugin");
});

test("every file that llms.txt and the catalog name exists", async ({ request }) => {
  const index = await (await request.get("/llms.txt")).text();
  const { plugins } = (await (await request.get("/catalog.json")).json()) as { plugins: Record<string, string>[] };
  expect(plugins.length).toBeGreaterThan(0);
  const own = /https:\/\/heftplugins\.andrewconnell\.com[^\s)"<>`]*(?<![.,:;])/g;
  const pages = await Promise.all(["/index.md", ...plugins.flatMap(({ slug }) => ["index.md", "llms.txt"].map((file) => `/plugins/${slug}/${file}`))].map(async (path) => (await request.get(path)).text()));
  const urls = new Set([index, JSON.stringify(plugins), ...pages].flatMap((text) => text.match(own) ?? []));
  expect(urls.size).toBeGreaterThan(plugins.length * 3);
  for (const url of urls) expect((await request.get(new URL(url).pathname)).status(), url).toBe(200);
});

test("remembers a theme that someone picks", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await page.goto(PLUGIN);
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
});

test("option names stay on one line", async ({ page }) => {
  await page.goto(PLUGIN);
  const name = page.getByRole("cell", { name: "configFile", exact: true }).locator("code");
  expect(await name.evaluate((element) => element.getClientRects().length)).toBe(1);
});

test("reads fully without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Stylelint", exact: true })).toBeVisible();
  await expect(page.getByRole("searchbox")).toBeHidden();
  await page.goto(PLUGIN);
  await expect(page.getByRole("cell", { name: "failOn" })).toBeVisible();
  await expect(page.getByText("npm install --save-dev").first()).toBeVisible();
  await expect(page.getByText(`${PLUGIN}llms.txt and follow it`)).toBeVisible();
  const runbook = page.getByRole("region", { name: "Agent runbook" });
  await expect(runbook.getByRole("heading", { name: "Check first" })).toBeVisible();
  await expect(runbook.getByRole("heading", { name: "Hand back" })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  await context.close();
});
