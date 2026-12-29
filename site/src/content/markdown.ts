// Turns a README into plain data at build time. The browser then needs no
// Markdown parser, and no HTML from a README ever reaches the page.
import { marked, type Token, type Tokens } from "marked";
import type { Block, Inline } from "./types.ts";

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": "\u00a0" };

function decode(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity] ?? entity);
}

/** The text of inline content, without its formatting. */
export function plainText(content: Inline[]): string {
  return content.map((part) => ("content" in part ? plainText(part.content) : "text" in part ? part.text : " ")).join("");
}

function resolveLink(href: string, base: string): string {
  if (href.startsWith("#")) return href;
  const url = new URL(href, base);
  if (!["https:", "http:", "mailto:"].includes(url.protocol)) throw new Error(`the site cannot link to ${href}`);
  return url.href;
}

function inline(tokens: Token[], base: string): Inline[] {
  const parts: Inline[] = [];
  for (const token of tokens as Tokens.Generic[]) {
    const children = (): Inline[] => inline(token.tokens ?? [], base);
    switch (token.type) {
      case "text":
      case "escape":
        parts.push({ type: "text", text: decode(token.text as string) });
        break;
      case "codespan":
        parts.push({ type: "code", text: token.text as string });
        break;
      case "strong":
      case "em":
        parts.push({ type: token.type, content: children() });
        break;
      case "link":
        parts.push({ type: "link", href: resolveLink(token.href as string, base), content: children() });
        break;
      case "br":
        parts.push({ type: "break" });
        break;
      default:
        throw new Error(`the site cannot show ${token.type === "html" ? "HTML" : `inline ${token.type}`}: ${token.raw}`);
    }
  }
  // "a &lt; b" and "y \| z" arrive in pieces
  return parts.reduce<Inline[]>((joined, part) => {
    const last = joined.at(-1);
    if (part.type === "text" && last?.type === "text") last.text += part.text;
    else joined.push(part);
    return joined;
  }, []);
}

const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/;

/**
 * Parses the Markdown that a README may use. `base` is the URL that relative
 * links start from. Throws on anything the site cannot show, so that a page
 * never silently misses a part.
 */
export function parseMarkdown(markdown: string, base: string): Block[] {
  const used = new Map<string, number>();
  const idFor = (title: string): string => {
    // the ids that GitHub gives, so that links within a README work
    const id = title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
    const count = used.get(id) ?? 0;
    used.set(id, count + 1);
    return count ? `${id}-${count}` : id;
  };

  const blocks = (tokens: Token[]): Block[] =>
    (tokens as Tokens.Generic[]).flatMap((token): Block[] => {
      switch (token.type) {
        case "space":
        case "def":
          return [];
        case "heading": {
          const content = inline(token.tokens ?? [], base);
          return [{ type: "heading", depth: token.depth as number, id: idFor(plainText(content)), content }];
        }
        case "paragraph":
        case "text":
          return [{ type: "paragraph", content: inline(token.tokens ?? [token], base) }];
        case "code":
          return [{ type: "code", language: (token.lang as string | undefined) ?? "", value: token.text as string }];
        case "list": {
          const list = token as Tokens.List;
          return [{ type: "list", ordered: list.ordered, items: list.items.map((item) => blocks(item.tokens)) }];
        }
        case "table": {
          const table = token as Tokens.Table;
          return [
            {
              type: "table",
              header: table.header.map((cell) => inline(cell.tokens, base)),
              rows: table.rows.map((row) => row.map((cell) => inline(cell.tokens, base))),
            },
          ];
        }
        case "blockquote": {
          const text = token.text as string;
          const label = ALERT.exec(text)?.[1];
          if (!label) return [{ type: "quote", blocks: blocks(token.tokens ?? []) }];
          return [{ type: "quote", label: label[0] + label.slice(1).toLowerCase(), blocks: blocks(marked.lexer(text.replace(ALERT, ""))) }];
        }
        case "html":
          if (/^<!--[\s\S]*-->\s*$/.test(token.raw)) return [];
          throw new Error(`the site cannot show HTML: ${token.raw}`);
        default:
          throw new Error(`the site cannot show Markdown of type ${token.type}: ${token.raw}`);
      }
    });

  return blocks(marked.lexer(markdown));
}
