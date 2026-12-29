// The last build step (npm run build): renders every page to static HTML
// in dist/, with the runbooks, robots.txt and the sitemap.
//
// SITE_NPM=off builds without asking npm. Every released plugin is then on
// the site, without downloads. Tests use it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadCatalog } from "../src/content/catalog.ts";
import { lookUp } from "../src/content/npm.ts";
import { pluginPath, SITE } from "../src/content/site.ts";
import type { Page, PluginSummary } from "../src/content/types.ts";
import { renderPage, renderSitemap } from "../src/generate/page.ts";

const root = join(import.meta.dirname, "..");
const dist = join(root, "dist");

function write(path: string, text: string): void {
  const file = join(dist, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const entry = pathToFileURL(join(root, ".build/ssr/entry-server.js")).href;
const { render } = (await import(entry)) as { render: (page: Page) => string };
const template = readFileSync(join(dist, "index.html"), "utf8");
const writePage = (path: string, page: Page): void => write(path, renderPage(template, render(page), page));

const offline = process.env.SITE_NPM === "off";
const plugins = await loadCatalog(join(root, ".."), async (name) => {
  const result = offline ? ({ state: "unknown" } as const) : await lookUp(name);
  if (!offline && result.state !== "published") console.warn(`${name}: ${result.state === "missing" ? "not on npm, so not on the site" : "npm did not answer"}`);
  return result;
});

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
for (const { runbook, ...plugin } of plugins) {
  writePage(`${pluginPath(plugin.slug).slice(1)}index.html`, { kind: "plugin", plugin });
  write(`${pluginPath(plugin.slug).slice(1)}llms.txt`, runbook);
}
write("sitemap.xml", renderSitemap(plugins.map((plugin) => plugin.slug)));
write("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${SITE.url}sitemap.xml\n`);
console.log(`Built ${plugins.length === 1 ? "1 plugin page" : `${plugins.length} plugin pages`}`);
