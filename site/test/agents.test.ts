import { describe, expect, it } from "vitest";
import type { CatalogPlugin } from "../src/content/catalog.ts";
import { renderCatalog, renderHomeMarkdown, renderIndex, renderPluginMarkdown, renderRobots } from "../src/generate/agents.ts";
import { PRESETS, summary } from "./plugins.ts";

const SITE = "https://heftplugins.andrewconnell.com";
const plugin = (values: Partial<CatalogPlugin> & { slug: string }): CatalogPlugin => ({
  ...summary(values),
  install: `npm install --save-dev @andrewconnell/heft-${values.slug}-plugin`,
  agentPrompt: "",
  sourceUrl: `https://github.com/x/${values.slug}`,
  intro: [],
  sections: [],
  readme: "# @andrewconnell/heft-x-plugin\n\nDoes one thing.\n\n## Install\n",
  runbook: { blocks: [], markdown: "" },
  runbookSection: "For AI agents.\n\n### What to check first\n\n- One thing",
  ...values,
});
const webpack = { id: "webpack", label: "Webpack" };
/** A package that is not a Heft plugin. Its group is before "Webpack" in the alphabet. */
const jest = plugin({ slug: "jest-config-spfx", name: "@andrewconnell/jest-config-spfx", category: PRESETS });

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

  it("lists the packages that are not Heft plugins after every category of the plugins", () => {
    const withJest = renderIndex([plugin({ slug: "b" }), jest, plugin({ slug: "a", category: webpack })]);
    expect(withJest.match(/^## .*$/gm)).toEqual(["## Code quality", "## Webpack", "## Presets and tools", "## More"]);
    const [, group] = withJest.split("## Presets and tools");
    expect(group).toContain(`- [jest-config-spfx](${SITE}/plugins/jest-config-spfx/index.md): Does one thing.`);
    expect(group).not.toContain("heft-a-plugin");
  });

  it("keeps a description from reading as Markdown, and ends it with a period", () => {
    expect(renderIndex([plugin({ slug: "b", description: "Sets [a] in <b>" })])).toContain("): Sets \\[a\\] in \\<b\\>. SPFx");
  });

  it("names the catalog", () => {
    expect(text).toContain(`(${SITE}/catalog.json)`);
  });

  it("lists the pages about the site last, as Markdown, when it gets them", () => {
    expect(text).not.toContain("## About this site");
    const about = { slug: "about", title: "About", description: "What it is.", type: "AboutPage" as const, intro: [], sections: [], markdown: "" };
    expect(renderIndex([plugin({ slug: "b" })], [about]).endsWith(`\n\n## About this site\n\n- [About](${SITE}/about/index.md): What it is.\n`)).toBe(true);
  });
});

describe("renderHomeMarkdown", () => {
  const text = renderHomeMarkdown([plugin({ slug: "bundle-size", downloads: 1200 }), plugin({ slug: "a", category: webpack })]);

  it("starts as the home page does, and leads to llms.txt", () => {
    expect(text).toMatch(/^# Heft Plugins for SPFx\n\n> .+\n\nCustomize your SPFx build with JSON\n\n/);
    expect(text).toContain(`[llms.txt](${SITE}/llms.txt)`);
    expect(text).toContain("## Plugins\n\n2 plugins\n\n");
  });

  it("says what a plugin's card says, under its category", () => {
    expect(text.match(/^### .*$/gm)).toEqual(["### Code quality", "### Webpack"]);
    expect(text).toContain(
      `- [Bundle Size](${SITE}/plugins/bundle-size/index.md) (\`heft-bundle-size-plugin\`): Does one thing. v1.0.0, SPFx 1.22 to 1.24, 1,200 downloads last month. [Runbook](${SITE}/plugins/bundle-size/llms.txt)`,
    );
  });

  it("leaves the downloads out when npm did not answer", () => {
    expect(text).toContain("Does one thing. v1.0.0, SPFx 1.22 to 1.24. [Runbook]");
  });

  it("lists the packages that are not Heft plugins under a heading of their own, as the page does", () => {
    const withJest = renderHomeMarkdown([plugin({ slug: "b" }), plugin({ slug: "a", category: webpack }), jest]);
    expect(withJest.match(/^#{2,3} .*$/gm)).toEqual(["## Plugins", "### Code quality", "### Webpack", "## Presets and tools"]);
    expect(withJest).toContain("## Plugins\n\n2 plugins and 1 preset or tool\n\n");
    expect(withJest).toContain(
      `## Presets and tools\n\nPackages for an SPFx project that are not Heft plugins. Each one's page says how to set it up.\n\n- [Jest Config SPFx](${SITE}/plugins/jest-config-spfx/index.md) (\`jest-config-spfx\`)`,
    );
  });

  it("counts one plugin as one", () => {
    expect(renderHomeMarkdown([plugin({ slug: "a" })])).toContain("\n\n1 plugin\n\n");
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

  it("has what the page's tabs and facts say", () => {
    const text = renderPluginMarkdown(plugin({ slug: "x", downloads: 1200, agentPrompt: "Read the runbook and follow it." }));
    expect(text).toContain("- Downloads last month: 1,200\n");
    expect(text).toContain("- Install: `npm install --save-dev @andrewconnell/heft-x-plugin`\n");
    expect(text).toContain("- Agent prompt: Read the runbook and follow it.\n");
    expect(renderPluginMarkdown(plugin({ slug: "x" }))).not.toContain("Downloads");
  });

  it("ends with the runbook, as the page does", () => {
    const text = renderPluginMarkdown(plugin({ slug: "x" }));
    const [, section] = text.split("## Install\n\n");
    expect(section).toBe(
      [
        "## Agent runbook",
        `The steps that an AI agent follows to add this package to your project, with what it checks, what it asks you and how to undo it. Give your agent the prompt, which points to [the runbook as plain text](${SITE}/plugins/x/llms.txt), or paste the runbook itself.`,
        "For AI agents.\n\n### What to check first\n\n- One thing\n",
      ].join("\n\n"),
    );
  });

  it("fails when the README does not start with a title", () => {
    expect(() => renderPluginMarkdown(plugin({ slug: "x", readme: "Text\n" }))).toThrow(/x.*title/);
  });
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

  it("gives a package that is not a Heft plugin the category of its group", () => {
    const catalog = JSON.parse(renderCatalog([plugin({ slug: "x" }), jest])) as { plugins: { name: string; category: string }[] };
    expect(catalog.plugins.map(({ name, category }) => [name, category])).toEqual([
      ["@andrewconnell/heft-x-plugin", "quality"],
      ["@andrewconnell/jest-config-spfx", "presets-and-tools"],
    ]);
  });
});

it("says in robots.txt how the content may be used, inside a group that has a rule", () => {
  expect(renderRobots()).toBe(`User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
});
