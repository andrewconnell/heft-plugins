// The copy of the site with analytics, on placeholder ids, that a build with
// SITE_TEST=on writes to .build/analytics-dist.
//
// It is served under the real host name, because the shared consent script
// does nothing on any other. That script is the live one from
// www.andrewconnell.com, so these tests cover the contract that the site
// depends on, and need a network. Nothing else leaves the machine: Ahrefs
// is a stub, www's answers are written here, and every other request (the
// consent log, Google Analytics, Clarity) is recorded and aborted.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";
import { ANALYTICS_TEST_IDS } from "../src/content/analytics.ts";
import { ANALYTICS_PORT } from "./playwright.config.ts";

const SITE = "https://heftplugins.andrewconnell.com";
const WWW = "https://www.andrewconnell.com";
const CONSENT_SCRIPT = `${WWW}/shared/v1/consent.js`;
const CONSENT_LOG = `${WWW}/api/consent-log`;
const GA4 = `https://www.googletagmanager.com/gtag/js?id=${ANALYTICS_TEST_IDS.GOOGLE_ANALYTICS_ID}`;
const CLARITY = `https://www.clarity.ms/tag/${ANALYTICS_TEST_IDS.MICROSOFT_CLARITY_ID}`;
const PLUGIN = "/plugins/stylelint/";
const PREFERENCES = `${WWW}/#cookie-preferences`;

test.use({ baseURL: SITE, serviceWorkers: "block" });

interface Options {
  /** The visitor's region, as www reports it. */
  region: "eu" | "row";
  /** Answers the request for consent.js instead of the live site. */
  consentScript?: (route: Route) => Promise<void>;
}

/** Requests aborted because no test may make them, in order. */
let blocked: string[];
let pageErrors: string[];

test.beforeEach(({ page }) => {
  blocked = [];
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
});

test.afterEach(async ({ context }) => {
  await context.unrouteAll({ behavior: "ignoreErrors" });
  expect(pageErrors).toEqual([]);
});

async function serve(context: BrowserContext, { region, consentScript }: Options): Promise<void> {
  // registered first, so every specific route below wins
  await context.route("**/*", (route) => {
    blocked.push(route.request().url());
    return route.abort("blockedbyclient");
  });
  await context.route(`${SITE}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: `http://127.0.0.1:${ANALYTICS_PORT}${pathname}` }) });
  });
  await context.route("https://analytics.ahrefs.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: "window.__ahrefs = []; window.AhrefsAnalytics = { sendEvent: function () { window.__ahrefs.push([].slice.call(arguments)); } };",
    }),
  );
  await context.route(`${WWW}/shared/v1/**`, (route) => route.continue());
  if (consentScript) await context.route(CONSENT_SCRIPT, consentScript);
  await context.route(`${WWW}/api/consent-state`, (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": SITE, "access-control-allow-credentials": "true" },
      json: { region, record: null, unreadable: false, signedIn: false },
    }),
  );
}

/** A choice made on another andrewconnell.com site. */
async function choose(context: BrowserContext, analytics: boolean): Promise<void> {
  const record = { v: 1, id: "e2e", t: new Date(Date.now() - 60_000).toISOString(), c: { analytics }, d: 1 };
  await context.addCookies([
    { name: "ac_consent", value: encodeURIComponent(JSON.stringify(record)), domain: ".andrewconnell.com", path: "/", secure: true, sameSite: "Lax" },
  ]);
}

/** Waits until the script knows the visitor's state: only then does it take over the event queue. */
const consentReady = (page: Page) => page.waitForFunction(() => window.acSiteEvents !== undefined && !Array.isArray(window.acSiteEvents));

const banner = (page: Page) => page.getByRole("region", { name: "Cookies on this site" });
const vendors = () => blocked.filter((url) => url === GA4 || url === CLARITY).sort();
const ahrefsEvents = (page: Page) => page.evaluate(() => (window as unknown as { __ahrefs?: unknown[] }).__ahrefs);
/** GA4's event commands, as gtag.js would read them. */
const ga4Events = (page: Page) =>
  page.evaluate(() => {
    const layer = (window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? [];
    return layer.map((command) => Array.from(command)).filter(([command]) => command === "event");
  });

async function consentCookie(context: BrowserContext): Promise<{ domain: string; analytics: unknown } | undefined> {
  const cookie = (await context.cookies()).find((c) => c.name === "ac_consent");
  if (!cookie) return undefined;
  const { c } = JSON.parse(decodeURIComponent(cookie.value)) as { c: { analytics: unknown } };
  return { domain: cookie.domain, analytics: c.analytics };
}

test("an EU visitor who has not chosen sees the banner, with analytics on until they say no", async ({ page, context }) => {
  await serve(context, { region: "eu" });
  await page.goto("/");
  await expect(banner(page)).toBeVisible();
  await expect.poll(vendors).toEqual([CLARITY, GA4]);
});

test("a visitor elsewhere sees no banner", async ({ page, context }) => {
  await serve(context, { region: "row" });
  await page.goto("/");
  await consentReady(page);
  await expect.poll(vendors).toEqual([CLARITY, GA4]);
  await expect(banner(page)).toHaveCount(0);
});

test("a yes given on another site counts here", async ({ page, context }) => {
  await serve(context, { region: "eu" });
  await choose(context, true);
  await page.goto("/");
  await consentReady(page);
  await expect.poll(vendors).toEqual([CLARITY, GA4]);
  await expect(banner(page)).toHaveCount(0);
});

test("a no given on another site counts here", async ({ page, context }) => {
  await serve(context, { region: "eu" });
  await choose(context, false);
  await page.goto("/");
  await consentReady(page);
  // App Insights still runs after a no, without cookies: wait for its file
  await expect.poll(() => page.evaluate(() => "acStartAppInsights" in window)).toBe(true);
  expect(vendors()).toEqual([]);
  await expect(banner(page)).toHaveCount(0);
  expect((await context.cookies()).map((c) => c.name)).toEqual(["ac_consent"]);
});

test("a no given here is stored for every site, logged, and kept", async ({ page, context }) => {
  await serve(context, { region: "eu" });
  await page.goto("/");
  await banner(page).getByRole("button", { name: /reject/i }).click();
  await expect(banner(page)).toHaveCount(0);
  expect(await consentCookie(context)).toEqual({ domain: ".andrewconnell.com", analytics: false });
  await expect.poll(() => blocked.filter((url) => url === CONSENT_LOG)).toHaveLength(1);

  blocked = [];
  await page.reload();
  await consentReady(page);
  expect(vendors()).toEqual([]);
  await expect(banner(page)).toHaveCount(0);
});

test("Cookie Preferences opens in place", async ({ page, context }) => {
  await serve(context, { region: "row" });
  await page.goto("/");
  await consentReady(page);
  await page.getByRole("link", { name: "Cookie Preferences" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(context.pages()).toHaveLength(1);
  expect(new URL(page.url()).origin).toBe(SITE);
});

const install = (page: Page) => page.getByRole("button", { name: "Copy install command" }).click();
const INSTALL = ["site/copy_install_command", { plugin: "stylelint" }] as const;

test("copies reach Ahrefs and GA4", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await serve(context, { region: "row" });
  await page.goto(PLUGIN);
  await consentReady(page);
  await expect.poll(() => ahrefsEvents(page)).toEqual([]);
  await install(page);
  await page.getByRole("tab", { name: "Agent" }).click();
  await page.getByRole("tabpanel").getByRole("button", { name: "Copy agent prompt" }).click();
  await expect
    .poll(() => ahrefsEvents(page))
    .toEqual([
      ["site/copy_install_command", { props: { plugin: "stylelint" } }],
      ["site/copy_agent_prompt", { props: { plugin: "stylelint" } }],
    ]);
  // GA4 allows no slash in a name, so the script replaces it
  expect(await ga4Events(page)).toEqual([
    ["event", "site_copy_install_command", { plugin: "stylelint" }],
    ["event", "site_copy_agent_prompt", { plugin: "stylelint" }],
  ]);
});

test("code buttons reach Ahrefs and GA4", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await serve(context, { region: "row" });
  await page.goto(PLUGIN);
  await consentReady(page);
  const block = page.locator(".code-block", { has: page.getByRole("group", { name: "json code" }) }).first();
  await block.hover();
  for (const name of ["Copy code", "Toggle line numbers", "Toggle line wrap"]) await block.getByRole("button", { name }).click();
  await expect.poll(async () => (await ahrefsEvents(page))?.length).toBe(3);
  const sent = (await ahrefsEvents(page)) as [string, { props: unknown }][];
  // the copy is counted when the clipboard has it, so maybe last
  expect(Object.fromEntries(sent.map(([name, { props }]) => [name, props]))).toEqual({
    "code_block/copy": { plugin: "stylelint", language: "json" },
    "code_block/toggle_linenos": { plugin: "stylelint", on: "false" },
    "code_block/toggle_wrap": { plugin: "stylelint", on: "true" },
  });
  expect((await ga4Events(page)).map(([, name]) => name).sort()).toEqual(["code_block_copy", "code_block_toggle_linenos", "code_block_toggle_wrap"]);
});

test("a click in the contents list reaches Ahrefs and GA4", async ({ page, context }) => {
  await serve(context, { region: "row" });
  await page.goto(PLUGIN);
  await consentReady(page);
  await page.getByRole("navigation", { name: "Table of contents" }).getByRole("link", { name: "Options" }).click();
  const props = { plugin: "stylelint", headingId: "options" };
  await expect.poll(() => ahrefsEvents(page)).toEqual([["toc/nav_click", { props }]]);
  expect(await ga4Events(page)).toEqual([["event", "toc_nav_click", props]]);
});

test("an event sent before the consent script loads is not lost", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await serve(context, {
    region: "row",
    consentScript: async (route) => {
      await held;
      await route.continue();
    },
  });
  // an async script holds back the load event, so wait for less
  await page.goto(PLUGIN, { waitUntil: "domcontentloaded" });
  await install(page);
  await expect.poll(() => page.evaluate(() => window.acSiteEvents)).toEqual([INSTALL]);

  release();
  await consentReady(page);
  expect(await ga4Events(page)).toEqual([["event", "site_copy_install_command", { plugin: "stylelint" }]]);
});

test("the page works when the consent script cannot load", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await serve(context, { region: "eu", consentScript: (route) => route.abort("connectionrefused") });
  await page.goto(PLUGIN);
  await install(page);
  await expect.poll(() => ahrefsEvents(page)).toEqual([["site/copy_install_command", { props: { plugin: "stylelint" } }]]);
  await expect(banner(page)).toHaveCount(0);
  expect(vendors()).toEqual([]);
  // the link still reaches the preferences, on www
  await expect(page.getByRole("link", { name: "Cookie Preferences" })).toHaveAttribute("href", PREFERENCES);
});

test("the footer note and the banner pass the accessibility scan", async ({ page, context }) => {
  await serve(context, { region: "eu" });
  await page.goto("/");
  await expect(banner(page)).toBeVisible();
  const results = await new AxeBuilder({ page })
    .include("footer")
    .include("ac-consent")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});
