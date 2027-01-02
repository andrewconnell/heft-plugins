import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Block, Inline, Page, Section } from "../src/content/types.ts";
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
      expect(renderPage(TEMPLATE, "", { kind: "not-found" })).not.toContain("ld+json");
    });
  });

  describe("a plugin page's JSON-LD", () => {
    const question = (text: string): Block => ({ type: "heading", depth: 3, id: text, content: [{ type: "text", text }] });
    const paragraph = (...content: Inline[]): Block => ({ type: "paragraph", content });
    const faq: Section = {
      id: "faq",
      title: "FAQ",
      blocks: [
        question("Does it fail the build?"),
        paragraph({ type: "text", text: "Yes, with " }, { type: "code", text: "failOnError" }, { type: "text", text: "." }),
        paragraph({ type: "text", text: "A </script> stays text." }),
        question("Is it free?"),
        paragraph({ type: "link", href: "https://example.com/", content: [{ type: "text", text: "Yes" }] }),
      ],
    };
    const page = (sections: Section[]): Page => ({
      kind: "plugin",
      plugin: { ...plugin, ...summary({ slug: "bundle-size", category: { id: "webpack", label: "Webpack" }, version: "1.2.3" }), sourceUrl: "https://github.com/andrewconnell/heft-plugins/tree/main/heft-plugins/bundle-size-plugin", sections },
    });
    const graphOf = (sections: Section[]): Record<string, unknown>[] => {
      const block = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(renderPage(TEMPLATE, "", page(sections)))?.[1] ?? "";
      return (JSON.parse(block) as { "@graph": Record<string, unknown>[] })["@graph"];
    };
    const url = "https://heftplugins.andrewconnell.com/plugins/bundle-size/";

    it("describes the page, the links above its title and the package", () => {
      const graph = graphOf([]);
      expect(graph.map((node) => node["@type"])).toEqual(["WebSite", "WebPage", "BreadcrumbList", "SoftwareSourceCode", "Person"]);
      expect(graph[1]).toMatchObject({
        "@id": `${url}#webpage`,
        url,
        name: "heft-bundle-size-plugin",
        isPartOf: { "@id": "https://heftplugins.andrewconnell.com/#website" },
        breadcrumb: { "@id": `${url}#breadcrumb` },
        mainEntity: { "@id": `${url}#software` },
      });
      expect(graph[2]?.itemListElement).toEqual([
        { "@type": "ListItem", position: 1, name: "All plugins", item: "https://heftplugins.andrewconnell.com/" },
        { "@type": "ListItem", position: 2, name: "Webpack", item: "https://heftplugins.andrewconnell.com/?category=webpack" },
        { "@type": "ListItem", position: 3, name: "heft-bundle-size-plugin", item: url },
      ]);
      expect(graph[3]).toMatchObject({
        "@id": `${url}#software`,
        name: "@andrewconnell/heft-bundle-size-plugin",
        version: "1.2.3",
        codeRepository: "https://github.com/andrewconnell/heft-plugins/tree/main/heft-plugins/bundle-size-plugin",
        sameAs: "https://www.npmjs.com/package/@andrewconnell/heft-bundle-size-plugin",
        author: { "@id": "https://www.andrewconnell.com/#person" },
      });
    });

    it("has the questions of the FAQ section, with their answers as text", () => {
      const graph = graphOf([{ id: "install", title: "Install", blocks: [] }, faq]);
      expect(graph.map((node) => node["@type"])).toEqual(["WebSite", "WebPage", "BreadcrumbList", "SoftwareSourceCode", "FAQPage", "Person"]);
      expect(graph[4]).toMatchObject({
        "@id": `${url}#faq`,
        isPartOf: { "@id": `${url}#webpage` },
        mainEntity: [
          { "@type": "Question", name: "Does it fail the build?", acceptedAnswer: { "@type": "Answer", text: "Yes, with failOnError.\n\nA </script> stays text." } },
          { "@type": "Question", name: "Is it free?", acceptedAnswer: { "@type": "Answer", text: "Yes" } },
        ],
      });
    });

    it("points only to entities that the block has", () => {
      const graph = graphOf([faq]);
      const ids = new Set(graph.map((entry) => entry["@id"]));
      const refs = [...JSON.stringify(graph).matchAll(/\{"@id":"([^"]+)"\}/g)].map((match) => match[1]);
      expect(refs.length).toBeGreaterThan(5);
      for (const ref of refs) expect(ids).toContain(ref);
    });
  });

  it("gives the home page the questions that it shows", () => {
    const faq: Section = {
      id: "faq",
      title: "FAQ",
      blocks: [
        { type: "heading", depth: 3, id: "free", content: [{ type: "text", text: "Are the plugins free?" }] },
        { type: "paragraph", content: [{ type: "text", text: "Yes." }] },
      ],
    };
    const block = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(renderPage(TEMPLATE, "", { kind: "home", plugins: [], faq }))?.[1] ?? "";
    const graph = (JSON.parse(block) as { "@graph": Record<string, unknown>[] })["@graph"];
    expect(graph.map((node) => node["@type"])).toEqual(["WebSite", "CollectionPage", "FAQPage", "Person"]);
    expect(graph[2]).toMatchObject({
      "@id": "https://heftplugins.andrewconnell.com/#faq",
      isPartOf: { "@id": "https://heftplugins.andrewconnell.com/#webpage" },
      mainEntity: [{ "@type": "Question", name: "Are the plugins free?", acceptedAnswer: { "@type": "Answer", text: "Yes." } }],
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
