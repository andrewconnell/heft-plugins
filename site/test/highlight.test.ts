import { join } from "node:path";
import { beforeAll, expect, it } from "vitest";
import { type CatalogPlugin, loadCatalog } from "../src/content/catalog.ts";
import { parseMarkdown } from "../src/content/markdown.ts";
import type { Block, PluginPage } from "../src/content/types.ts";
import { ensureChroma } from "../tools/chroma.mts";
import { colorPlugin, readTokens } from "../tools/highlight.mts";
import { summary } from "./plugins.ts";

type Code = Extract<Block, { type: "code" }>;

let chroma: string;
// the first run downloads it
beforeAll(async () => {
  chroma = await ensureChroma();
}, 120_000);

const codeIn = (blocks: Block[]): Code[] =>
  blocks.flatMap((block): Code[] => (block.type === "code" ? [block] : block.type === "list" ? block.items.flatMap(codeIn) : block.type === "quote" ? codeIn(block.blocks) : []));
const codeOf = ({ intro, sections, runbook }: PluginPage): Code[] => codeIn([...intro, ...sections.flatMap(({ blocks }) => blocks), ...runbook.blocks]);

const parse = (markdown: string): Block[] => parseMarkdown(markdown, "https://example.com/");
const plugin = (readme: string, runbook = ""): CatalogPlugin => ({
  ...summary({ slug: "x" }),
  install: "",
  agentPrompt: "",
  sourceUrl: "",
  intro: [],
  sections: [{ id: "a", title: "A", blocks: parse(readme) }],
  runbook: { blocks: parse(runbook), markdown: runbook },
  readme,
  runbookSection: runbook,
});

it("reads Chroma's HTML as pieces", () => {
  const html =
    '<pre class="chroma"><code><span class="line"><span class="cl"><span class="nt">&#34;a&#34;</span><span class="p">:</span> <span class="mi">1</span>\n</span></span></code></pre>';
  expect(readTokens(html)).toEqual({ text: '"a": 1\n', tokens: [["nt", 3], ["p", 1], ["", 1], ["mi", 1], ["", 1]] });
});

it("throws on markup that it does not know", () => {
  expect(() => readTokens('<pre class="chroma"><code><b>x</b></code></pre>')).toThrow(/<b>/);
  expect(() => readTokens('<pre class="chroma"><code>&eacute;</code></pre>')).toThrow(/&eacute;/);
});

it("colors every snippet, and keeps its text", async () => {
  const plugins = await loadCatalog(join(import.meta.dirname, "../.."), async () => ({ state: "unknown" }), { unreleased: true });
  const blocks = plugins.flatMap((entry) => codeOf(colorPlugin(entry, chroma)));
  expect(blocks.length).toBeGreaterThan(100);
  for (const { language, value, tokens } of blocks) {
    if (["", "text"].includes(language)) expect(tokens).toBeUndefined();
    else expect(tokens?.reduce((sum, [, length]) => sum + length, 0), value).toBe(value.length);
  }
}, 60_000);

it("colors code in lists and quotes", () => {
  const [inList, inQuote] = codeOf(colorPlugin(plugin('1. Do it\n\n   ```json\n   {}\n   ```\n\n> ```json\n> {}\n> ```'), chroma));
  expect(inList?.tokens).toEqual([["p", 2]]);
  expect(inQuote?.tokens).toEqual([["p", 2]]);
});

it("leaves plain text alone", () => {
  for (const { tokens } of codeOf(colorPlugin(plugin("```\na b\n```\n\n```text\na b\n```"), chroma))) expect(tokens).toBeUndefined();
});

it("names the file and the language that Chroma does not know", () => {
  expect(() => colorPlugin(plugin("", "```nosuch\na\n```"), chroma)).toThrow(/x.*RUNBOOK\.md.*nosuch/);
  expect(() => colorPlugin(plugin("```nosuch\na\n```"), chroma)).toThrow(/x.*README\.md.*nosuch/);
});

it("changes nothing else", () => {
  const before = plugin("Text\n\n```json\n{}\n```", "```bash\nls\n```");
  const { sections: _, runbook, ...after } = colorPlugin(before, chroma);
  expect(before).toMatchObject(after);
  expect(runbook.markdown).toBe(before.runbook.markdown);
});
