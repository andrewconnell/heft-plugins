// Colors the code on a plugin's page with Chroma. The snippet itself stays
// as it is: beside it go pairs of a CSS class and a length, so the text can
// never change, and no HTML reaches the page.
import { execFileSync } from "node:child_process";
import type { CatalogPlugin } from "../src/content/catalog.ts";
import type { Block, CodeToken } from "../src/content/types.ts";

const ENTITIES: Record<string, string> = { "&#34;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">", "&amp;": "&" };

/** Around every line, and not a kind of code. */
const LINE_CLASSES = ["line", "cl"];

/** Reads what `chroma --html --html-only` prints. Throws on anything else. */
export function readTokens(html: string): { text: string; tokens: CodeToken[] } {
  const tokens: CodeToken[] = [];
  const open: string[] = [];
  let text = "";
  for (const [part] of html.matchAll(/<[^>]*>|&[^;]*;|[^<&]+/g)) {
    if (/^<\/?(pre|code)( [^>]*)?>$/.test(part)) continue;
    const className = /^<span class="(\w+)">$/.exec(part)?.[1];
    if (className) {
      open.push(className);
      continue;
    }
    if (part === "</span>") {
      open.pop();
      continue;
    }
    if (part.startsWith("<")) throw new Error(`Chroma wrote ${part}, which the site does not know`);
    const piece = part.startsWith("&") ? ENTITIES[part] : part;
    if (piece === undefined) throw new Error(`Chroma wrote ${part}, which the site does not know`);
    text += piece;
    const kind = open.at(-1) ?? "";
    const name = LINE_CLASSES.includes(kind) ? "" : kind;
    const last = tokens.at(-1);
    if (last?.[0] === name) last[1] += piece.length;
    else tokens.push([name, piece.length]);
  }
  return { text, tokens };
}

function colorCode(language: string, value: string, chroma: string): CodeToken[] {
  let html: string;
  try {
    html = execFileSync(chroma, ["--fail", `--lexer=${language}`, "--html", "--html-only"], { input: value, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  } catch (error) {
    const { status, stderr } = error as { status?: number | null; stderr?: string };
    // it says nothing when it does not know the language
    if (status === 1 && !stderr) throw new Error(`Chroma cannot color the language "${language}". Use one that it knows, or text`);
    throw error;
  }
  const { text, tokens } = readTokens(html);
  if (text !== value) throw new Error(`Chroma changed the text of this ${language} code:\n${value}`);
  return tokens;
}

function colorBlocks(blocks: Block[], chroma: string): Block[] {
  return blocks.map((block): Block => {
    switch (block.type) {
      case "code":
        return ["", "text"].includes(block.language) ? block : { ...block, tokens: colorCode(block.language, block.value, chroma) };
      case "list":
        return { ...block, items: block.items.map((item) => colorBlocks(item, chroma)) };
      case "quote":
        return { ...block, blocks: colorBlocks(block.blocks, chroma) };
      default:
        return block;
    }
  });
}

/** The same plugin, with its code colored. `chroma` is the path of the program. */
export function colorPlugin(plugin: CatalogPlugin, chroma: string): CatalogPlugin {
  const inFile = <T,>(file: string, color: () => T): T => {
    try {
      return color();
    } catch (error) {
      throw new Error(`${plugin.slug}, ${file}: ${(error as Error).message}`);
    }
  };
  return {
    ...plugin,
    ...inFile("README.md", () => ({
      intro: colorBlocks(plugin.intro, chroma),
      sections: plugin.sections.map((section) => ({ ...section, blocks: colorBlocks(section.blocks, chroma) })),
    })),
    runbook: { ...plugin.runbook, blocks: inFile("RUNBOOK.md", () => colorBlocks(plugin.runbook.blocks, chroma)) },
  };
}
