import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginPage, siteLinks } from "../../scripts/plugin-rules.mts";
import { loadCatalog } from "../src/content/catalog.ts";
import { parseMarkdown, plainText } from "../src/content/markdown.ts";
import type { NpmResult } from "../src/content/npm.ts";
import type { Block } from "../src/content/types.ts";
import { agentUrls, pageUrl, RUNBOOK_SECTION } from "../src/content/site.ts";
import { renderPluginMarkdown } from "../src/generate/agents.ts";

const REPO = join(import.meta.dirname, "../..");
const FOLDER = "heft-plugins/stylelint-plugin";
const answer = (result: NpmResult) => async () => result;
const unknown = answer({ state: "unknown" });

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true });
});

/** A repo with one plugin, after `change` edited one of its files. */
function repoWith(file = "", change: (text: string) => string = (text) => text): string {
  const root = mkdtempSync(join(tmpdir(), "catalog-"));
  made.push(root);
  cpSync(join(REPO, FOLDER), join(root, FOLDER), { recursive: true, filter: (path) => !/\/(node_modules|lib|temp)$/.test(path) });
  writeFileSync(join(root, ".release-please-manifest.json"), JSON.stringify({ [FOLDER]: "0.1.0" }));
  if (file) {
    const before = readFileSync(join(root, file), "utf8");
    const after = change(before);
    if (after === before) throw new Error(`${file} did not change`);
    writeFileSync(join(root, file), after);
  }
  return root;
}

describe("loadCatalog", () => {
  it("loads every released plugin in this repo", async () => {
    const plugins = await loadCatalog(REPO, unknown);
    const versions = JSON.parse(readFileSync(join(REPO, ".release-please-manifest.json"), "utf8")) as Record<string, string>;
    const released = Object.entries(versions).filter(([, version]) => version !== "0.0.0");
    expect(plugins.map((plugin) => plugin.name).sort()).toEqual(
      released.map(([folder]) => (JSON.parse(readFileSync(join(REPO, folder, "package.json"), "utf8")) as { name: string }).name).sort(),
    );
  });

  it("writes every heading of a plugin's page in the page's Markdown", async () => {
    const plugins = await loadCatalog(REPO, unknown, { unreleased: true });
    expect(plugins.length).toBeGreaterThan(0);
    for (const plugin of plugins) {
      // as plain text, which is how the page's data has them
      const written = new Set([...renderPluginMarkdown(plugin).matchAll(/^#{2,6} (.*)$/gm)].map((match) => plainText(parseMarkdown(match[1] ?? "", pageUrl()).flatMap((block) => (block.type === "paragraph" ? block.content : [])))));
      const headings = (blocks: Block[]): string[] => blocks.flatMap((block) => (block.type === "heading" ? [plainText(block.content)] : []));
      const shown = [...plugin.sections.flatMap(({ title, blocks }) => [title, ...headings(blocks)]), RUNBOOK_SECTION.title, ...headings(plugin.runbook.blocks)];
      for (const heading of shown) expect(written, `${plugin.slug}: ${heading}`).toContain(heading);
    }
  });

  it("takes what a page shows from the package files", async () => {
    const [plugin] = await loadCatalog(repoWith(), unknown);
    expect(plugin).toMatchObject({
      slug: "stylelint",
      name: "@andrewconnell/heft-stylelint-plugin",
      category: { id: "quality", label: "Code quality" },
      install: "npm install --save-dev @andrewconnell/heft-stylelint-plugin",
      spfx: "1.22 to 1.24",
      agentPrompt: expect.stringContaining("https://heftplugins.andrewconnell.com/plugins/stylelint/llms.txt"),
    });
    expect(plugin?.sections.map((section) => section.id)).toEqual(expect.arrayContaining(["install", "configure", "options", "supported-versions"]));
    // the page shows the description as its lead, so the intro must not repeat it
    expect(JSON.stringify(plugin?.intro)).not.toContain(plugin?.description);
  });

  it("keeps the README as Markdown, with links that work away from the repo", async () => {
    const root = repoWith(`${FOLDER}/README.md`, (text) => `${text}\n[Rules](../../docs/a.md)\n`);
    const [plugin] = await loadCatalog(root, unknown);
    expect(plugin?.readme).toMatch(/^# @andrewconnell\/heft-stylelint-plugin\n/);
    expect(plugin?.readme).toContain("[Rules](https://github.com/andrewconnell/heft-plugins/blob/main/docs/a.md)");
  });

  it("leaves out the README's links to the site, which the page has already", async () => {
    const source = readFileSync(join(REPO, FOLDER, "README.md"), "utf8");
    expect(source).toContain(siteLinks("stylelint"));
    const [plugin] = await loadCatalog(repoWith(), unknown);
    expect(JSON.stringify(plugin?.intro)).not.toContain(pageUrl("stylelint"));
    expect(plugin?.readme).toBe(source.replace(`${siteLinks("stylelint")}\n\n`, ""));
  });

  it("has the addresses that the packages link to", () => {
    expect(pluginPage("stylelint")).toBe(pageUrl("stylelint"));
    for (const url of [pageUrl("stylelint"), agentUrls("stylelint").runbook, pageUrl()]) {
      expect(siteLinks("stylelint")).toContain(`](${url})`);
    }
  });

  it("has the whole runbook for the page, without its title", async () => {
    const [plugin] = await loadCatalog(repoWith(), unknown);
    const blocks = plugin?.runbook.blocks ?? [];
    const headings = blocks.flatMap((block) => (block.type === "heading" ? [plainText(block.content)] : []));
    const source = readFileSync(join(REPO, FOLDER, "RUNBOOK.md"), "utf8");
    expect(headings).toEqual([...source.matchAll(/^## (.*)$/gm)].map((match) => match[1]));
    expect(blocks[0]).toMatchObject({ type: "paragraph" });
  });

  it("has the runbook as a section of the page's Markdown, with every heading of the page", async () => {
    const [plugin] = await loadCatalog(repoWith(), unknown);
    const section = plugin?.runbookSection ?? "";
    expect(section).not.toMatch(/^#{1,2} /m);
    const headings = (plugin?.runbook.blocks ?? []).flatMap((block) => (block.type === "heading" ? [plainText(block.content)] : []));
    expect(headings.length).toBeGreaterThan(3);
    expect([...section.matchAll(/^### (.*)$/gm)].map((match) => match[1])).toEqual(headings);
  });

  it("gives the runbook to agents as it is, and says where the README is", async () => {
    const [plugin] = await loadCatalog(repoWith(), unknown);
    const source = readFileSync(join(REPO, FOLDER, "RUNBOOK.md"), "utf8");
    expect(plugin?.runbook.markdown.startsWith(`${source.trimEnd()}\n\n## More\n`)).toBe(true);
    expect(plugin?.runbook.markdown).toContain("https://heftplugins.andrewconnell.com/plugins/stylelint/index.md");
  });

  it("shows npm's version and downloads, or its own version without them", async () => {
    const [online] = await loadCatalog(repoWith(), answer({ state: "published", version: "0.0.9", downloads: 1200 }));
    expect(online).toMatchObject({ version: "0.0.9", downloads: 1200 });
    const [offline] = await loadCatalog(repoWith(), unknown);
    expect(offline?.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(offline).not.toHaveProperty("downloads");
  });

  it("leaves out a plugin that nobody can install yet", async () => {
    expect(await loadCatalog(repoWith(), answer({ state: "missing" }))).toEqual([]);
    expect(await loadCatalog(repoWith(".release-please-manifest.json", (text) => text.replace("0.1.0", "0.0.0")), unknown)).toEqual([]);
  });

  it("includes a plugin that is not released yet when a test build asks for it", async () => {
    const root = repoWith(".release-please-manifest.json", (text) => text.replace("0.1.0", "0.0.0"));
    expect(await loadCatalog(root, unknown, { unreleased: true })).toHaveLength(1);
  });

  it("checks a plugin before its first release, so that its own pull request fails", async () => {
    const root = repoWith(".release-please-manifest.json", (text) => text.replace("0.1.0", "0.0.0"));
    const readme = join(root, FOLDER, "README.md");
    writeFileSync(readme, readFileSync(readme, "utf8").replace("## Options", "## Settings"));
    await expect(loadCatalog(root, unknown)).rejects.toThrow(/README\.md.*Options/);
  });

  it("has a page for a package that is not a Heft plugin", async () => {
    const root = repoWith(`${FOLDER}/README.md`, (text) => text.replace("## Options", "## Mocks"));
    const folder = "packages/jest-config-spfx";
    mkdirSync(join(root, "packages"));
    renameSync(join(root, FOLDER), join(root, folder));
    rmSync(join(root, folder, "heft-plugin.json"));
    writeFileSync(join(root, ".release-please-manifest.json"), JSON.stringify({ [folder]: "0.1.0" }));
    const manifest = join(root, folder, "package.json");
    writeFileSync(manifest, readFileSync(manifest, "utf8").replace('"quality"', '"presets-and-tools"'));
    const plugins = await loadCatalog(root, unknown);
    expect(plugins).toMatchObject([{ slug: "jest-config-spfx", sourceUrl: expect.stringMatching(/\/packages\/jest-config-spfx$/) }]);
    expect(plugins[0]?.category).toEqual({ id: "presets-and-tools", label: "Presets and tools", notPlugins: true });
  });

  it("lists the packages that are not Heft plugins after the plugins", async () => {
    const plugins = await loadCatalog(REPO, unknown);
    const groups = plugins.map(({ category }) => category.notPlugins ?? false);
    expect(groups).toEqual([...groups].sort());
    expect(plugins.find(({ slug }) => slug === "jest-config-spfx")?.category.notPlugins).toBe(true);
    expect(plugins.find(({ slug }) => slug === "stylelint")?.category).toEqual({ id: "quality", label: "Code quality" });
    const slugs = plugins.filter(({ category }) => !category.notPlugins).map(({ slug }) => slug);
    expect(slugs).toEqual([...slugs].sort((a, b) => a.localeCompare(b)));
  });

  it("fails for a Heft plugin without a manifest", async () => {
    const root = repoWith();
    rmSync(join(root, FOLDER, "heft-plugin.json"));
    await expect(loadCatalog(root, unknown)).rejects.toThrow(/heft-plugin\.json/);
  });

  it.each([
    ["README.md", (text: string) => text.replace("## Options", "## Settings"), /README\.md.*Options/],
    ["README.md", (text: string) => text.replace("- SPFx 1.22 to 1.24", "- All of them"), /README\.md.*SPFx/],
    ["README.md", (text: string) => text.replace("| `failOn` |", "| `failsOn` |"), /README\.md.*failOn/],
    ["README.md", (text: string) => `${text}\n<br>\n`, /README\.md.*HTML/],
    ["RUNBOOK.md", (text: string) => `${text}\n<a href="b.md">b</a>\n`, /RUNBOOK\.md.*HTML/],
    ["README.md", (text: string) => `${text}\n[a](<b c.md>)\n`, /README\.md.*link/],
    ["package.json", (text: string) => text.replace('"quality"', '"other"'), /package\.json.*category/],
    ["heft-plugin.json", (text: string) => text.replace("stylelint-plugin.schema", "gone.schema"), /heft-plugin\.json/],
  ])("names the file when %s is wrong", async (file, change, message) => {
    await expect(loadCatalog(repoWith(`${FOLDER}/${file}`, change), unknown)).rejects.toThrow(message);
  });
});
