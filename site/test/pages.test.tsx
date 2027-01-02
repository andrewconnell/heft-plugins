// @vitest-environment happy-dom
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/App";
import { plainText } from "../src/content/markdown.ts";
import { loadTextPages, NO_ANALYTICS_NOTE } from "../src/content/pages.ts";
import { ANALYTICS_NOTE, TEXT_PAGES } from "../src/content/site.ts";
import type { Block, TextPage } from "../src/content/types.ts";
import { mount } from "./dom";

const SITE_ROOT = join(import.meta.dirname, "..");
const SITE = "https://heftplugins.andrewconnell.com";

const textOf = (blocks: Block[]): string =>
  blocks
    .map((block) => {
      if (block.type === "list") return block.items.map(textOf).join(" ");
      if (block.type === "quote") return textOf(block.blocks);
      return "content" in block ? plainText(block.content) : "";
    })
    .join(" ");
const wordsOf = ({ intro, sections }: TextPage): number => textOf([...intro, ...sections.flatMap(({ blocks }) => blocks)]).split(/\s+/).length;

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true });
});

/** A site folder with the three pages, each with `text` unless `files` gives another. */
function siteWith(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "pages-"));
  made.push(root);
  mkdirSync(join(root, "content/pages"), { recursive: true });
  for (const { slug } of TEXT_PAGES) writeFileSync(join(root, `content/pages/${slug}.md`), files[slug] ?? `# ${slug}\n\nText. {{analytics}}\n`);
  return root;
}

describe("the pages about the site", () => {
  const pages = loadTextPages(SITE_ROOT, true);

  it("are about, contact and privacy, each with its own type for JSON-LD", () => {
    expect(pages.map(({ slug, title, type }) => [slug, title, type])).toEqual([
      ["about", "About", "AboutPage"],
      ["contact", "Contact", "ContactPage"],
      ["privacy", "Privacy", "WebPage"],
    ]);
  });

  it("have some paragraphs of real text each, in sections, and a description", () => {
    for (const page of pages) {
      expect(wordsOf(page), page.slug).toBeGreaterThan(120);
      expect(page.sections.length, page.slug).toBeGreaterThan(1);
      expect(page.description.length, page.slug).toBeGreaterThan(80);
      expect(page.description.length, page.slug).toBeLessThan(160);
    }
  });

  it("say on the privacy page what the footer says about analytics, and only in a build that has them", () => {
    const privacy = (analytics: boolean): string => JSON.stringify(loadTextPages(SITE_ROOT, analytics).find(({ slug }) => slug === "privacy"));
    expect(privacy(true)).toContain(JSON.stringify(ANALYTICS_NOTE).slice(1, -1));
    expect(privacy(true)).not.toContain(NO_ANALYTICS_NOTE);
    expect(privacy(false)).toContain(NO_ANALYTICS_NOTE);
    expect(privacy(false)).not.toContain("session recordings");
  });

  it("give no email address, and say so where a secret must stay out", () => {
    for (const { markdown, slug } of pages) expect(markdown, slug).not.toMatch(/mailto:|[\w.+-]+@[\w-]+\.\w/);
    expect(pages.find(({ slug }) => slug === "contact")?.markdown).toContain("Issues are public.");
  });

  it("are also Markdown, with the title, the way to llms.txt and every section", () => {
    for (const page of pages) {
      const [title, pointer] = page.markdown.split("\n\n");
      expect(title).toBe(`# ${page.title}`);
      expect(pointer).toBe(`> Every plugin on this site: [llms.txt](${SITE}/llms.txt)`);
      expect([...page.markdown.matchAll(/^## (.*)$/gm)].map((match) => match[1])).toEqual(page.sections.map((section) => section.title));
      expect(page.markdown).not.toContain("{{");
    }
  });
});

describe("loadTextPages", () => {
  it.each([
    ["has no title", { about: "Text.\n" }, /about\.md.*title/],
    ["has two titles", { contact: "# A\n\nText.\n\n# B\n" }, /contact\.md.*more than one/],
    ["has a mark that the site does not know", { about: "# A\n\n{{repo}}\n" }, /about\.md.*\{\{mark\}\}/],
    ["is the privacy page, and does not say where the note about analytics goes", { privacy: "# P\n\nText.\n" }, /privacy\.md.*\{\{analytics\}\}/],
    ["has HTML", { about: "# A\n\n<b>x</b>\n" }, /HTML/],
  ])("fails when a page %s", (_, files, message) => {
    expect(() => loadTextPages(siteWith(files), false)).toThrow(message);
  });
});

it("shows a page with one h1, and its sections as h2", () => {
  const [{ markdown: _, ...page }] = loadTextPages(SITE_ROOT, false) as [ReturnType<typeof loadTextPages>[number]];
  const { container, unmount } = mount(<App page={{ kind: "text", page }} />);
  expect([...container.querySelectorAll("main h1")].map((heading) => heading.textContent)).toEqual(["About"]);
  expect([...container.querySelectorAll("main h2")].map((heading) => heading.textContent)).toEqual(page.sections.map((section) => section.title));
  expect(container.querySelector("main h3")).toBeNull();
  expect(container.querySelector('main a[href="/"]')?.textContent).toBe("All plugins");
  const ids = [...container.querySelectorAll("[id]")].map((element) => element.id);
  expect(ids).toEqual([...new Set(ids)]);
  unmount();
});
