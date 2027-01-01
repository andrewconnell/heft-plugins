import type { Block, Inline, PluginPage } from "./types.ts";

// apart from markdown.ts, because the browser needs this and not the parser

/** The text of inline content, without its formatting. */
export function plainText(content: Inline[]): string {
  return content.map((part) => ("content" in part ? plainText(part.content) : "text" in part ? part.text : " ")).join("");
}

interface Heading {
  id: string;
  title: string;
}

/** A section of a plugin's page, and the headings in it. */
export interface ContentsEntry extends Heading {
  children: Heading[];
}

const headingsIn = (blocks: Block[]): Heading[] => blocks.flatMap((block) => (block.type === "heading" && block.depth <= 3 ? [{ id: block.id, title: plainText(block.content) }] : []));

/** The contents list of a plugin's page. `runbook` is the page's own heading above the runbook. */
export function contentsOf(plugin: Pick<PluginPage, "sections" | "runbook">, runbook: Heading): ContentsEntry[] {
  return [...plugin.sections.map(({ id, title, blocks }) => ({ id, title, children: headingsIn(blocks) })), { ...runbook, children: headingsIn(plugin.runbook.blocks) }];
}
