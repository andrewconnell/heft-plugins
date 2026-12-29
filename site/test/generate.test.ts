import { describe, expect, it } from "vitest";
import { renderPage, renderSitemap } from "../src/generate/page.ts";
import { summary } from "./plugins.ts";

const TEMPLATE = "<head><!--app-head--></head><body><!--app-html--><!--app-data--></body>";
const plugin = {
  ...summary({ slug: "x", description: 'Checks "a" < b & </script><script>alert(1)</script> $&.' }),
  install: "",
  agentPrompt: "",
  sourceUrl: "",
  intro: [],
  sections: [],
};

describe("renderPage", () => {
  it("escapes what a plugin says, in the head and in the data", () => {
    const html = renderPage(TEMPLATE, "<p>$& app</p>", { kind: "plugin", plugin });
    expect(html).toContain("<p>$& app</p>");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain('content="Checks &quot;a&quot; &lt; b &amp;');
    const data = /<script id="page-data" type="application\/json">(.*?)<\/script>/.exec(html)?.[1] ?? "";
    expect(JSON.parse(data)).toEqual({ kind: "plugin", plugin });
  });

  it("gives each page its own title and address", () => {
    const html = renderPage(TEMPLATE, "", { kind: "plugin", plugin });
    expect(html).toContain("<title>heft-x-plugin | Heft Plugins for SPFx</title>");
    expect(html).toContain('<link rel="canonical" href="https://heftplugins.andrewconnell.com/plugins/x/" />');
  });

  it("keeps the 404 page out of search engines", () => {
    const html = renderPage(TEMPLATE, "", { kind: "not-found" });
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toContain("canonical");
  });

  it("fails when the template lost a marker", () => {
    expect(() => renderPage("<head></head>", "", { kind: "not-found" })).toThrow(/app-head/);
  });
});

it("lists every page in the sitemap", () => {
  const urls = [...renderSitemap(["x", "y"]).matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
  expect(urls).toEqual([
    "https://heftplugins.andrewconnell.com/",
    "https://heftplugins.andrewconnell.com/plugins/x/",
    "https://heftplugins.andrewconnell.com/plugins/y/",
  ]);
});
