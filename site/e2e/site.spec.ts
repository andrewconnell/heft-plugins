import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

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

test("lists the packages that are not Heft plugins apart, with a filter of their own", async ({ page, request }) => {
  await page.goto("/");
  const group = page.getByRole("region", { name: "Presets and tools" });
  const plugins = page.getByRole("region", { name: "Plugins", exact: true });
  await expect(group.getByRole("link", { name: "Jest Config SPFx", exact: true })).toBeVisible();
  await expect(plugins.getByRole("link", { name: "Stylelint", exact: true })).toBeVisible();
  await expect(plugins.getByRole("link", { name: "Jest Config SPFx", exact: true })).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText(/^\d+ plugins and \d+ presets? (or|and) tools?$/);
  // the group is below every plugin
  const [lastPlugin, heading] = await Promise.all([plugins.getByRole("listitem").last().boundingBox(), group.getByRole("heading", { level: 2 }).boundingBox()]);
  expect(heading?.y).toBeGreaterThan((lastPlugin?.y ?? 0) + (lastPlugin?.height ?? 0));

  const filters = page.getByRole("group", { name: "Category" }).getByRole("button");
  await expect(filters.last()).toHaveText("Presets and tools");
  await filters.last().click();
  await expect(page).toHaveURL(/\?category=presets-and-tools$/);
  await expect(plugins.getByRole("listitem")).toHaveCount(0);
  await expect(group.getByRole("link", { name: "Jest Config SPFx", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Webpack", exact: true }).click();
  await expect(group).toHaveCount(0);

  // the files for agents say the same: the group after the categories of the plugins
  const headings = async (path: string, depth: string): Promise<string[]> => [...(await (await request.get(path)).text()).matchAll(new RegExp(`^${depth} (.*)$`, "gm"))].map((match) => match[1] ?? "");
  expect((await headings("/llms.txt", "##")).slice(-3)).toEqual(["Presets and tools", "More", "About this site"]);
  expect(await headings("/index.md", "##")).toEqual(["Plugins", "Presets and tools", "FAQ"]);
  const catalog = (await (await request.get("/catalog.json")).json()) as { plugins: { slug: string; category: string }[] };
  const inGroup = catalog.plugins.map(({ category }) => category === "presets-and-tools");
  expect(inGroup).toEqual([...inGroup].sort());
  expect(catalog.plugins.find(({ slug }) => slug === "jest-config-spfx")?.category).toBe("presets-and-tools");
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

test("shows the runbook, and copies it and the agent prompt", async ({ page, context, request, isMobile }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(PLUGIN);
  const contents = page.getByRole("navigation", { name: "Table of contents" });
  if (isMobile) await contents.getByRole("button").click();
  await contents.getByRole("link", { name: "Agent runbook" }).click();
  const runbook = page.getByRole("region", { name: "Agent runbook" });
  await expect(runbook.getByRole("heading", { name: "Agent runbook" })).toBeInViewport();
  await runbook.getByRole("button", { name: "Copy agent prompt" }).click();
  await expect(runbook.getByRole("button", { name: "Copy agent prompt" })).toContainText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`${PLUGIN}llms.txt and follow it`);
  await runbook.getByRole("button", { name: "Copy runbook" }).click();
  const file = await (await request.get(`${PLUGIN}llms.txt`)).text();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(file);
});

/** The snippets on a page, from the data that it was built from. */
const snippets = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const found: string[] = [];
    JSON.parse(document.getElementById("page:data")?.textContent ?? "", (_, value) => {
      if (value?.type === "code" && "language" in value) found.push(value.value);
      return value;
    });
    return found;
  });

test("copies a snippet exactly, with numbers and wrapping on", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(PLUGIN);
  const values = await snippets(page);
  const blocks = page.locator(".code-block");
  await expect(blocks).toHaveCount(values.length);
  const i = values.findIndex((value) => value.split("\n").length > 5);
  const block = blocks.nth(i);
  await block.hover();
  await block.getByRole("button", { name: "Toggle line wrap" }).click();
  await block.getByRole("button", { name: "Copy code" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(values[i]);

  // and by hand
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await block.locator("pre").evaluate((element) => getSelection()?.selectAllChildren(element));
  await page.keyboard.press("ControlOrMeta+c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(values[i]);
});

test("shows the code buttons", async ({ page, isMobile }) => {
  await page.goto(PLUGIN);
  const block = page.locator(".code-block").first();
  const tools = block.locator(".code-tools");
  if (isMobile) {
    await expect(tools).toHaveCSS("opacity", "1");
    const [buttons, line] = await Promise.all([tools.boundingBox(), block.locator(".line").first().boundingBox()]);
    expect((buttons?.y ?? 0) + (buttons?.height ?? 0), "the buttons are above the code").toBeLessThanOrEqual(line?.y ?? 0);
    return;
  }
  await expect(tools).toHaveCSS("opacity", "0");
  await block.hover();
  await expect(tools).toHaveCSS("opacity", "1");
  await page.mouse.move(0, 0);
  await expect(tools).toHaveCSS("opacity", "0");
  await block.getByRole("button", { name: "Copy code" }).focus();
  await expect(tools).toHaveCSS("opacity", "1");
});

test("wraps long lines, and numbers each line", async ({ page }) => {
  await page.goto(PLUGIN);
  await page.setViewportSize({ width: 360, height: 780 });
  const tooWide = () => page.locator(".code-block pre").evaluateAll((all) => all.findIndex((pre) => pre.scrollWidth > pre.clientWidth));
  const block = page.locator(".code-block").nth(await tooWide());
  const fits = () => block.locator("pre").evaluate((pre) => pre.scrollWidth <= pre.clientWidth);
  expect(await fits()).toBe(false);
  await block.hover();
  await block.getByRole("button", { name: "Toggle line wrap" }).click();
  expect(await fits()).toBe(true);

  const number = () => block.locator(".line").first().evaluate((line) => getComputedStyle(line, "::before").content);
  expect(await number()).toContain("counter(line)");
  await block.getByRole("button", { name: "Toggle line numbers" }).click();
  expect(await number()).toBe("none");
});

test("the buttons of a code block show while the keyboard is on its code", async ({ page, isMobile }) => {
  test.skip(isMobile, "a touch screen always shows them");
  await page.goto(PLUGIN);
  const block = page.locator(".code-block").first();
  await block.getByRole("button").last().focus();
  await page.keyboard.press("Tab");
  await expect(block.locator("pre")).toBeFocused();
  await page.waitForTimeout(300);
  await expect(block.locator(".code-tools")).toHaveCSS("opacity", "1");
});

test.describe("contents list", () => {
  test.skip(({ isMobile }) => isMobile, "a phone has the card");

  const list = (page: Page) => page.getByRole("navigation", { name: "Table of contents" });
  const current = (page: Page) => list(page).locator('[aria-current="true"]');
  const progress = async (page: Page) => Number(await page.getByRole("progressbar", { name: "Reading progress" }).getAttribute("aria-valuenow"));
  const markerShows = (page: Page) => page.locator("[data-toc-rail-active]").evaluate((path) => getComputedStyle(path).opacity === "1" && (path.getAttribute("d") ?? "") !== "");

  test("follows the reader", async ({ page }) => {
    await page.goto(PLUGIN);
    await expect(current(page)).toHaveText("Install");
    expect(await progress(page)).toBe(0);
    await expect(list(page).getByRole("link", { name: "Check first" })).toBeHidden();
    await page.evaluate(() => document.getElementById("options")?.scrollIntoView());
    await expect(current(page)).toHaveText("Options");
    expect(await markerShows(page)).toBe(true);
    await expect.poll(() => progress(page)).toBeGreaterThan(0);
    expect(await progress(page)).toBeLessThan(100);
    await page.evaluate(() => document.getElementById("runbook:check-first")?.scrollIntoView());
    await expect(current(page)).toHaveText("Check first");
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => progress(page)).toBe(100);
    await expect(page.getByText("100%")).toBeVisible();
  });

  test("starts at the heading in the address, and follows Back", async ({ page }) => {
    await page.goto(`${PLUGIN}#page:runbook`);
    await expect(current(page)).toHaveText("Agent runbook");
    await expect(list(page).getByRole("link", { name: "Check first" })).toBeVisible();
    await list(page).getByRole("link", { name: "Options" }).click();
    await expect(page).toHaveURL(/#options$/);
    await expect(current(page)).toHaveText("Options");
    await page.goBack();
    await expect(current(page)).toHaveText("Agent runbook");
  });

  test("keeps the mark on the last entry after a click", async ({ page }) => {
    await page.goto(`${PLUGIN}#page:runbook`);
    await list(page).getByRole("link").last().click();
    const name = (await list(page).getByRole("link").last().textContent()) ?? "";
    await page.waitForTimeout(1200);
    await expect(current(page)).toHaveText(name);
  });

  test("marks the right entry with a large browser font", async ({ page }) => {
    await page.goto(PLUGIN);
    await page.addStyleTag({ content: "html { font-size: 24px; }" });
    await list(page).getByRole("link", { name: "Agent runbook" }).click();
    await page.waitForTimeout(1200);
    await expect(current(page)).toHaveText("Agent runbook");
  });

  test("marks the last entry when the address has it", async ({ page }) => {
    await page.goto(PLUGIN);
    const last = list(page).locator("a").last();
    const name = (await last.textContent()) ?? "";
    const id = (await last.getAttribute("href")) ?? "";
    await page.goto("about:blank");
    await page.goto(`${PLUGIN}${id}`);
    await expect(current(page)).toHaveText(name);
    // both headings are in the last window, so going back does not scroll
    const before = list(page).locator("a").nth(-2);
    await before.click();
    await expect(current(page)).toHaveText((await before.textContent()) ?? "");
    await page.waitForTimeout(1200);
    await page.goBack();
    await expect(current(page)).toHaveText(name);
  });

  test("keeps the keyboard where the click went", async ({ page }) => {
    await page.goto(PLUGIN);
    await list(page).getByRole("link", { name: "Options" }).click();
    await page.keyboard.press("Tab");
    const after = await page.evaluate(() => {
      const heading = document.getElementById("options");
      return Boolean(heading && document.activeElement && heading.compareDocumentPosition(document.activeElement) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(after).toBe(true);
  });

  test("glides for people who like motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(PLUGIN);
    await list(page).getByRole("link", { name: "Agent runbook" }).click();
    await expect(current(page)).toHaveText("Agent runbook");
    await expect(page.getByRole("heading", { name: "Agent runbook" })).toBeInViewport();
    // the marker lies beside its entry once everything is still
    await expect
      .poll(() =>
        page.evaluate(() => {
          const path = document.querySelector<SVGPathElement>("[data-toc-rail-active]");
          const link = document.querySelector('nav [aria-current="true"]')?.getBoundingClientRect();
          if (!path || !link) return Number.NaN;
          const start = path.getPointAtLength(-Number.parseFloat(getComputedStyle(path).strokeDashoffset)).y + (path.ownerSVGElement?.getBoundingClientRect().top ?? 0);
          return Math.round(Math.abs(start - link.top));
        }),
      )
      .toBeLessThanOrEqual(1);
  });
});

test("the contents card leads to a section", async ({ page, isMobile }) => {
  test.skip(!isMobile, "a wide screen has the list");
  // the card must be closed before the page scrolls, also with motion
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(PLUGIN);
  const card = page.getByRole("navigation", { name: "Table of contents" });
  await expect(card.getByRole("link")).toHaveCount(0);
  await card.getByRole("button", { name: "Table of Contents" }).tap();
  await card.getByRole("link", { name: "Options" }).tap();
  await expect(card.getByRole("link")).toHaveCount(0);
  const top = () => page.getByRole("heading", { name: "Options", exact: true }).evaluate((heading) => Math.round(heading.getBoundingClientRect().top));
  // where scroll-padding-top puts it, below the page's header
  await expect.poll(top).toBe(96);
  await page.waitForTimeout(500);
  expect(await top()).toBe(96);
});

test("the contents list shows every link without JavaScript", async ({ browser, contextOptions }) => {
  const context = await browser.newContext({ ...contextOptions, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(PLUGIN);
  const links = page.getByRole("navigation", { name: "Table of contents" }).getByRole("link");
  expect(await links.count()).toBeGreaterThan(8);
  for (const link of await links.all()) await expect(link).toBeVisible();
  await expect(page.getByRole("progressbar")).toBeHidden();
  await context.close();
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

test("the footer of every page leads to the pages about the site", async ({ page, request }) => {
  for (const [name, path] of [["About", "/about/"], ["Contact", "/contact/"], ["Privacy", "/privacy/"]] as const) {
    await page.goto(PLUGIN);
    await page.getByRole("contentinfo").getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    // the shared Worker answers a request for Markdown with this file
    expect(await (await request.get(`${path}index.md`)).text()).toMatch(new RegExp(`^# ${name}\n`));
  }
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
  await expect(page.locator(".code-block .nt").first()).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  await context.close();
});
