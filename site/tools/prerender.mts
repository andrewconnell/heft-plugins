// The last build step (npm run build): renders every page to static HTML
// in dist/, with the files for agents and the sitemap.
//
// SITE_TEST=on makes the build that the tests use. It does not ask npm,
// and has a page for every plugin, released or not. SITE_ANALYTICS=on
// makes the build that is deployed, and that counts visits.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadCatalog } from "../src/content/catalog.ts";
import { lookUp, type NpmLookup } from "../src/content/npm.ts";
import { pluginPath } from "../src/content/site.ts";
import type { Page, PluginSummary } from "../src/content/types.ts";
import { renderCatalog, renderIndex, renderPluginMarkdown, renderRobots, renderRunbook } from "../src/generate/agents.ts";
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
const analytics = process.env.SITE_ANALYTICS === "on";
const writePage = (path: string, content: Page): void => {
  const page: Page = analytics ? { ...content, analytics } : content;
  write(path, renderPage(template, render(page), page));
};

const forTests = process.env.SITE_TEST === "on";
if (forTests && analytics) throw new Error("SITE_TEST=on makes a build that must not be deployed, so it cannot have SITE_ANALYTICS=on");
const lookUpAndReport: NpmLookup = async (name) => {
  if (forTests) return { state: "unknown" };
  const result = await lookUp(name);
  if (result.state !== "published") console.warn(`${name}: ${result.state === "missing" ? "not on npm, so not on the site" : "npm did not answer"}`);
  return result;
};
const plugins = await loadCatalog(join(root, ".."), lookUpAndReport, { unreleased: forTests });
// better to keep the site as it was than to deploy an empty one
if (plugins.length === 0) throw new Error("npm has no plugin of this repo, so there is nothing to show");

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
  const { runbook: _, readme: __, ...plugin } = entry;
  const folder = pluginPath(plugin.slug).slice(1);
  writePage(`${folder}index.html`, { kind: "plugin", plugin });
  write(`${folder}index.md`, renderPluginMarkdown(entry));
  write(`${folder}llms.txt`, renderRunbook(entry));
}
write("index.md", renderIndex(plugins));
write("llms.txt", renderIndex(plugins));
write("catalog.json", renderCatalog(plugins));
write("sitemap.xml", renderSitemap(plugins.map((plugin) => plugin.slug)));
write("robots.txt", renderRobots());
console.log(`Built ${plugins.length === 1 ? "1 plugin page" : `${plugins.length} plugin pages`}`);
