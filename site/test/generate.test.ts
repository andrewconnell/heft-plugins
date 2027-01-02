import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Page } from "../src/content/types.ts";
import { renderPage, renderSitemap } from "../src/generate/page.ts";
import { summary } from "./plugins.ts";

const TEMPLATE = "<head><!--app-head--></head><body><!--agent-links--><!--app-html--><!--app-data--></body>";
const plugin = {
  ...summary({ slug: "x", description: 'Checks "a" < b & </script><script>alert(1)</script> $&.' }),
  install: "",
  agentPrompt: "",
  sourceUrl: "",
  intro: [],
  sections: [],
  runbook: { blocks: [], markdown: "" },
};

describe("renderPage", () => {
  it("escapes what a plugin says, in the head and in the data", () => {
    const html = renderPage(TEMPLATE, "<p>$& app</p>", { kind: "plugin", plugin });
    expect(html).toContain("<p>$& app</p>");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain('content="Checks &quot;a&quot; &lt; b &amp;');
    const data = /<script id="page:data" type="application\/json">(.*?)<\/script>/.exec(html)?.[1] ?? "";
    expect(JSON.parse(data)).toEqual({ kind: "plugin", plugin });
  });

  it("gives each page its own title and address", () => {
    const html = renderPage(TEMPLATE, "", { kind: "plugin", plugin });
    expect(html).toContain("<title>heft-x-plugin | Heft Plugins for SPFx</title>");
    expect(html).toContain('<link rel="canonical" href="https://heftplugins.andrewconnell.com/plugins/x/" />');
  });

  it("points agents to the Markdown page and the runbook, in the head and in the body", () => {
    const [head, body] = renderPage(TEMPLATE, "", { kind: "plugin", plugin }).split("</head>");
    for (const file of ["index.md", "llms.txt"]) {
      expect(head).toContain(`href="https://heftplugins.andrewconnell.com/plugins/x/${file}"`);
      expect(body).toContain(`href="https://heftplugins.andrewconnell.com/plugins/x/${file}"`);
    }
    expect(renderPage(TEMPLATE, "", { kind: "home", plugins: [] })).toContain('href="https://heftplugins.andrewconnell.com/index.md"');
  });

  it("gives link previews the social image, at its real size", () => {
    const png = readFileSync(join(import.meta.dirname, "../public/social.png"));
    const pages: Page[] = [{ kind: "home", plugins: [] }, { kind: "plugin", plugin }];
    for (const page of pages) {
      const html = renderPage(TEMPLATE, "", page);
      expect(html).toContain('<meta property="og:image" content="https://heftplugins.andrewconnell.com/social.png" />');
      expect(html).toContain(`<meta property="og:image:width" content="${png.readUInt32BE(16)}" />`);
      expect(html).toContain(`<meta property="og:image:height" content="${png.readUInt32BE(20)}" />`);
      expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    }
  });

  describe("the home page's JSON-LD", () => {
    const home: Page = { kind: "home", plugins: [summary({ slug: "spfx-doctor" }), summary({ slug: "b", description: "</script><script>alert(1)" })] };
    const block = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(renderPage(TEMPLATE, "", home))?.[1] ?? "";
    const graph = (JSON.parse(block) as { "@graph": Record<string, unknown>[] })["@graph"];
    const node = (type: string): Record<string, unknown> | undefined => graph.find((entry) => entry["@type"] === type);

    it("names the site, and the person who publishes it", () => {
      expect(node("WebSite")).toMatchObject({
        "@id": "https://heftplugins.andrewconnell.com/#website",
        name: "Heft Plugins for SPFx",
        url: "https://heftplugins.andrewconnell.com/",
        publisher: { "@id": "https://www.andrewconnell.com/#person" },
      });
      expect(node("Person")).toEqual({ "@type": "Person", "@id": "https://www.andrewconnell.com/#person", name: "Andrew Connell", url: "https://www.andrewconnell.com/" });
    });

    it("lists the plugins as the cards do, in their order", () => {
      expect(node("CollectionPage")).toMatchObject({
        isPartOf: { "@id": "https://heftplugins.andrewconnell.com/#website" },
        mainEntity: {
          "@type": "ItemList",
          itemListElement: [
            { "@type": "ListItem", position: 1, url: "https://heftplugins.andrewconnell.com/plugins/spfx-doctor/", name: "SPFx Doctor" },
            { "@type": "ListItem", position: 2, url: "https://heftplugins.andrewconnell.com/plugins/b/", name: "B" },
          ],
        },
      });
    });

    it("points only to entities that the block has", () => {
      const ids = new Set(graph.map((entry) => entry["@id"]));
      const refs = [...block.matchAll(/\{"@id":"([^"]+)"\}/g)].map((match) => match[1]);
      expect(refs.length).toBeGreaterThan(2);
      for (const ref of refs) expect(ids).toContain(ref);
    });

    it("has no list without plugins, and is only on a page that it describes", () => {
      expect(renderPage(TEMPLATE, "", { kind: "home", plugins: [] })).not.toContain("ItemList");
      expect(renderPage(TEMPLATE, "", { kind: "plugin", plugin })).not.toContain("ld+json");
      expect(renderPage(TEMPLATE, "", { kind: "not-found" })).not.toContain("ld+json");
    });
  });

  it("keeps the 404 page out of search engines", () => {
    const html = renderPage(TEMPLATE, "", { kind: "not-found" });
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toContain("canonical");
    expect(html).not.toContain("index.md");
  });

  it("fails when the template lost a marker", () => {
    expect(() => renderPage("<head></head>", "", { kind: "not-found" })).toThrow(/app-head/);
  });
});

it("lists every page in the sitemap", () => {
  const urls = [...renderSitemap(["x", "y"], ["about"]).matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
  expect(urls).toEqual([
    "https://heftplugins.andrewconnell.com/",
    "https://heftplugins.andrewconnell.com/plugins/x/",
    "https://heftplugins.andrewconnell.com/plugins/y/",
    "https://heftplugins.andrewconnell.com/about/",
  ]);
});

describe("a page about the site", () => {
  const page: Page = { kind: "text", page: { slug: "contact", title: "Contact", description: "Where to ask.", type: "ContactPage", intro: [], sections: [] } };
  const [head = "", body = ""] = renderPage(TEMPLATE, "", page).split("</head>");

  it("has its own title, description and address", () => {
    expect(head).toContain("<title>Contact | Heft Plugins for SPFx</title>");
    expect(head).toContain('<meta name="description" content="Where to ask." />');
    expect(head).toContain('<link rel="canonical" href="https://heftplugins.andrewconnell.com/contact/" />');
  });

  it("points agents to its Markdown and to the one llms.txt, in the head and in the body", () => {
    for (const part of [head, body]) {
      expect(part).toContain('href="https://heftplugins.andrewconnell.com/contact/index.md"');
      expect(part).toContain('href="https://heftplugins.andrewconnell.com/llms.txt"');
      expect(part).not.toContain("contact/llms.txt");
    }
  });

  it("says in JSON-LD what kind of page it is, as part of the site", () => {
    const block = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(head)?.[1] ?? "";
    const graph = (JSON.parse(block) as { "@graph": Record<string, unknown>[] })["@graph"];
    expect(graph.map((node) => node["@type"])).toEqual(["WebSite", "ContactPage", "Person"]);
    expect(graph[1]).toMatchObject({
      "@id": "https://heftplugins.andrewconnell.com/contact/#webpage",
      url: "https://heftplugins.andrewconnell.com/contact/",
      name: "Contact",
      isPartOf: { "@id": "https://heftplugins.andrewconnell.com/#website" },
      author: { "@id": "https://www.andrewconnell.com/#person" },
    });
  });
});
