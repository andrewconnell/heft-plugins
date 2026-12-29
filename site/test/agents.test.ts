import { describe, expect, it } from "vitest";
import type { CatalogPlugin } from "../src/content/catalog.ts";
import { renderCatalog, renderIndex, renderPluginMarkdown, renderRobots, renderRunbook } from "../src/generate/agents.ts";
import { summary } from "./plugins.ts";

const SITE = "https://heftplugins.andrewconnell.com";
const plugin = (values: Partial<CatalogPlugin> & { slug: string }): CatalogPlugin => ({
  ...summary(values),
  install: `npm install --save-dev @andrewconnell/heft-${values.slug}-plugin`,
  agentPrompt: "",
  sourceUrl: `https://github.com/x/${values.slug}`,
  intro: [],
  sections: [],
  readme: "# @andrewconnell/heft-x-plugin\n\nDoes one thing.\n\n## Install\n",
  runbook: "# Runbook\n\nSee `README.md`.\n",
  ...values,
});
const webpack = { id: "webpack", label: "Webpack" };

describe("renderIndex", () => {
  const text = renderIndex([plugin({ slug: "b" }), plugin({ slug: "a", category: webpack }), plugin({ slug: "c" })]);

  it("follows the llms.txt form: a title, a summary, then lists of links", () => {
    expect(text).toMatch(/^# Heft Plugins for SPFx\n\n> .+\n/);
  });

  it("says for each plugin what it does, and where its page and runbook are", () => {
    expect(text).toContain(
      `- [heft-b-plugin](${SITE}/plugins/b/index.md): Does one thing. SPFx 1.22 to 1.24. To add it, follow the [runbook](${SITE}/plugins/b/llms.txt)`,
    );
  });

  it("groups the plugins by category, each category once", () => {
    expect(text.match(/^## .*$/gm)).toEqual(["## Code quality", "## Webpack", "## More"]);
    const [quality] = text.split("## Webpack");
    expect(quality).toContain("heft-b-plugin");
    expect(quality).toContain("heft-c-plugin");
    expect(quality).not.toContain("heft-a-plugin");
  });

  it("keeps a description from reading as Markdown, and ends it with a period", () => {
    expect(renderIndex([plugin({ slug: "b", description: "Sets [a] in <b>" })])).toContain("): Sets \\[a\\] in \\<b\\>. SPFx");
  });

  it("names the catalog", () => {
    expect(text).toContain(`(${SITE}/catalog.json)`);
  });
});

describe("renderPluginMarkdown", () => {
  it("adds the facts and the way to the other files between the title and the README's text", () => {
    const text = renderPluginMarkdown(plugin({ slug: "x", version: "1.2.3" }));
    const [title, pointer, facts, lead] = text.split("\n\n");
    expect(title).toBe("# @andrewconnell/heft-x-plugin");
    expect(pointer).toBe(`> Every plugin on this site: [llms.txt](${SITE}/llms.txt)`);
    expect(facts).toContain("- Version: 1.2.3\n- SPFx: 1.22 to 1.24\n");
    expect(facts).toContain(`${SITE}/plugins/x/llms.txt`);
    expect(lead).toBe("Does one thing.");
    expect(text).toContain("## Install");
  });

  it("fails when the README does not start with a title", () => {
    expect(() => renderPluginMarkdown(plugin({ slug: "x", readme: "Text\n" }))).toThrow(/x.*title/);
  });
});

it("tells the reader of a runbook where the README is", () => {
  const text = renderRunbook(plugin({ slug: "x" }));
  expect(text).toMatch(/^# Runbook\n\nSee `README\.md`\.\n\n/);
  expect(text).toContain(`${SITE}/plugins/x/index.md`);
});

describe("renderCatalog", () => {
  it("gives each plugin with full addresses", () => {
    const catalog = JSON.parse(renderCatalog([plugin({ slug: "x", downloads: 5 }), plugin({ slug: "y" })])) as { plugins: object[] };
    expect(catalog.plugins[0]).toEqual({
      slug: "x",
      name: "@andrewconnell/heft-x-plugin",
      description: "Does one thing.",
      category: "quality",
      keywords: [],
      version: "1.0.0",
      downloads: 5,
      spfx: "1.22 to 1.24",
      install: "npm install --save-dev @andrewconnell/heft-x-plugin",
      page: `${SITE}/plugins/x/`,
      markdown: `${SITE}/plugins/x/index.md`,
      runbook: `${SITE}/plugins/x/llms.txt`,
      npm: "https://www.npmjs.com/package/@andrewconnell/heft-x-plugin",
      source: "https://github.com/x/x",
    });
    expect(catalog.plugins[1]).not.toHaveProperty("downloads");
  });
});

it("says in robots.txt how the content may be used, inside a group that has a rule", () => {
  expect(renderRobots()).toBe(`User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
});
