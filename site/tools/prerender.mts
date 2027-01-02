// The last build step (npm run build): renders every page to static HTML
// in dist/, with the files for agents and the sitemap.
//
// SITE_TEST=on makes the build that the tests use. It does not ask npm,
// and has a page for every plugin, released or not. It also writes a copy
// with analytics, on placeholder ids, to .build/analytics-dist.
// SITE_ANALYTICS=on makes the build that is deployed, with the analytics
// whose ids are set (docs/site.md).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ANALYTICS_TEST_IDS, analyticsFrom } from "../src/content/analytics.ts";
import { loadCatalog } from "../src/content/catalog.ts";
import { lookUp, type NpmLookup } from "../src/content/npm.ts";
import { pluginPath } from "../src/content/site.ts";
import type { Page, PluginSummary } from "../src/content/types.ts";
import { renderCatalog, renderHomeMarkdown, renderIndex, renderPluginMarkdown, renderRobots } from "../src/generate/agents.ts";
import { renderPage, renderSitemap } from "../src/generate/page.ts";
import { ensureChroma } from "./chroma.mts";
import { colorPlugin } from "./highlight.mts";

const root = join(import.meta.dirname, "..");
const dist = join(root, "dist");

function write(path: string, text: string, folder = dist): void {
  const file = join(folder, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const entry = pathToFileURL(join(root, ".build/ssr/entry-server.js")).href;
const { render } = (await import(entry)) as { render: (page: Page) => string };
const template = readFileSync(join(dist, "index.html"), "utf8");
const analytics = analyticsFrom(process.env);
const rendered: [path: string, content: Page][] = [];
const writePage = (path: string, content: Page): void => {
  const page: Page = analytics ? { ...content, analytics } : content;
  write(path, renderPage(template, render(page), page));
  rendered.push([path, content]);
};

const forTests = process.env.SITE_TEST === "on";
if (forTests && process.env.SITE_ANALYTICS === "on") throw new Error("SITE_TEST=on makes a build that must not be deployed, so it cannot have SITE_ANALYTICS=on");
const lookUpAndReport: NpmLookup = async (name) => {
  if (forTests) return { state: "unknown" };
  const result = await lookUp(name);
  if (result.state !== "published") console.warn(`${name}: ${result.state === "missing" ? "not on npm, so not on the site" : "npm did not answer"}`);
  return result;
};
const catalog = await loadCatalog(join(root, ".."), lookUpAndReport, { unreleased: forTests });
// better to keep the site as it was than to deploy an empty one
if (catalog.length === 0) throw new Error("npm has no plugin of this repo, so there is nothing to show");
const chroma = await ensureChroma();
const plugins = catalog.map((plugin) => colorPlugin(plugin, chroma));

const summaries = plugins.map(
  ({ slug, name, description, category, keywords, version, downloads, spfx }): PluginSummary => ({
    slug,
    name,
    description,
    category,
    keywords,
    version,
    spfx,
    ...(downloads === undefined ? {} : { downloads }),
  }),
);
writePage("index.html", { kind: "home", plugins: summaries });
writePage("404.html", { kind: "not-found" });
for (const entry of plugins) {
  const { readme: _, runbookSection: __, ...plugin } = entry;
  const folder = pluginPath(plugin.slug).slice(1);
  writePage(`${folder}index.html`, { kind: "plugin", plugin });
  write(`${folder}index.md`, renderPluginMarkdown(entry));
  write(`${folder}llms.txt`, entry.runbook.markdown);
}
write("index.md", renderHomeMarkdown(plugins));
write("llms.txt", renderIndex(plugins));
write("catalog.json", renderCatalog(plugins));
write("sitemap.xml", renderSitemap(plugins.map((plugin) => plugin.slug)));
write("robots.txt", renderRobots());
if (forTests) {
  const copy = join(root, ".build/analytics-dist");
  rmSync(copy, { recursive: true, force: true });
  cpSync(dist, copy, { recursive: true });
  const testAnalytics = analyticsFrom({ SITE_ANALYTICS: "on", ...ANALYTICS_TEST_IDS });
  for (const [path, content] of rendered) {
    const page: Page = { ...content, ...(testAnalytics && { analytics: testAnalytics }) };
    write(path, renderPage(template, render(page), page), copy);
  }
}
const on = Object.entries(analytics ?? {}).flatMap(([name, id]) => (id ? [name] : []));
console.log(`Analytics: ${on.join(", ") || "none"}`);
console.log(`Built ${plugins.length === 1 ? "1 plugin page" : `${plugins.length} plugin pages`}`);
