import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contentsOf } from "../src/content/contents.ts";
import { faqOf } from "../src/content/faq.ts";
import { parseMarkdown, plainText } from "../src/content/markdown.ts";
import { loadHomeFaq } from "../src/content/pages.ts";
import type { Section } from "../src/content/types.ts";
import { renderHomeMarkdown } from "../src/generate/agents.ts";

/** The sections of a README, as the catalog reads them. */
function sections(markdown: string): Section[] {
  const found: Section[] = [];
  for (const block of parseMarkdown(markdown, "https://example.com/")) {
    if (block.type === "heading" && block.depth === 2) found.push({ id: block.id, title: plainText(block.content), blocks: [] });
    else found.at(-1)?.blocks.push(block);
  }
  return found;
}

describe("faqOf", () => {
  it("reads each ### heading as a question, and the paragraphs under it as its answer", () => {
    const readme = "## Install\n\nText.\n\n## FAQ\n\n### Does `x` work?\n\nYes, with **y**.\n\nAnd [z](https://example.com/z).\n\n### Why?\n\nBecause.\n";
    expect(faqOf(sections(readme))).toEqual([
      { question: "Does x work?", answer: "Yes, with y.\n\nAnd z." },
      { question: "Why?", answer: "Because." },
    ]);
  });

  it("has nothing for a README without the section", () => {
    expect(faqOf(sections("## Install\n\n### Is this a question?\n\nNo.\n"))).toEqual([]);
  });

  it.each([
    ["## FAQ\n\nText first.\n\n### Why?\n\nBecause.\n", /must start with a ### question/],
    ["## FAQ\n", /has no ### question/],
    ["## FAQ\n\n### Why\n\nBecause.\n", /"Why" .* does not end with "\?"/],
    ["## FAQ\n\n### Why?\n\n### How?\n\nSo.\n", /"Why\?" .* has no answer/],
    ["## FAQ\n\n### Why?\n\n- one\n", /answer to "Why\?" has a list/],
    ["## FAQ\n\n### Why?\n\n```json\n{}\n```\n", /answer to "Why\?" has a code/],
    ["## FAQ\n\n### Why?\n\nBecause.\n\n#### More?\n\nYes.\n", /"More\?", which is not a ### question/],
  ])("fails on a section that the JSON-LD cannot say: %j", (readme, message) => {
    expect(() => faqOf(sections(readme))).toThrow(message);
  });
});

it("leaves the questions out of a page's contents list", () => {
  const found = sections("## Examples\n\n### One\n\nText.\n\n## FAQ\n\n### Why?\n\nBecause.\n");
  const contents = contentsOf({ sections: found, runbook: { blocks: [], markdown: "" } }, { id: "runbook", title: "Runbook" });
  expect(contents.map(({ title, children }) => [title, children.length])).toEqual([["Examples", 1], ["FAQ", 0], ["Runbook", 0]]);
});

describe("the home page's questions", () => {
  const faq = loadHomeFaq(join(import.meta.dirname, ".."));

  it("are one FAQ section that the JSON-LD can say", () => {
    expect(faq.section.title).toBe("FAQ");
    expect(faqOf([faq.section]).length).toBeGreaterThan(2);
  });

  it("are in the home page's Markdown, under the plugins", () => {
    const markdown = renderHomeMarkdown([], faq.markdown);
    expect(markdown.indexOf("## FAQ")).toBeGreaterThan(markdown.indexOf("## Plugins"));
    for (const { question } of faqOf([faq.section])) expect(markdown).toContain(`### ${question}`);
    expect(renderHomeMarkdown([])).not.toContain("FAQ");
  });
});
