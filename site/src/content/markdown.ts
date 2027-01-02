// Turns a README into plain data at build time. The browser then needs no
// Markdown parser, and no HTML from a README ever reaches the page.
import { Lexer, type Token, type Tokens, walkTokens } from "marked";
import { plainText } from "./contents.ts";
import type { Block, Inline } from "./types.ts";

export { plainText };

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": "\u00a0" };

function decode(text: string): string {
  return text.replace(/&#?\w+;/g, (entity) => {
    const character = ENTITIES[entity];
    if (!character) throw new Error(`the site cannot show ${entity}. Write the character itself`);
    return character;
  });
}

const isComment = (html: string): boolean => html.replace(/<!--[\s\S]*?-->/g, "").trim() === "";

function resolveLink(href: string, base: string, prefix = ""): string {
  if (href.startsWith("#")) return `#${prefix}${href.slice(1)}`;
  // on GitHub, a link that starts with / starts at the repo
  const repo = /^.*\/blob\/[^/]+(?=\/)/.exec(base)?.[0] ?? "";
  const url = new URL(/^\/(?!\/)/.test(href) ? repo + href : href, base);
  if (!["https:", "http:", "mailto:"].includes(url.protocol)) throw new Error(`the site cannot link to ${href}`);
  return url.href;
}

function inline(tokens: Token[], base: string, prefix: string): Inline[] {
  const parts: Inline[] = [];
  for (const token of tokens as Tokens.Generic[]) {
    const children = (): Inline[] => inline(token.tokens ?? [], base, prefix);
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
        // Markdown without footnotes reads one as a link
        if ((token.text as string).startsWith("^")) throw new Error(`the site cannot show footnotes: ${token.raw}`);
        parts.push({ type: "link", href: resolveLink(decode(token.href as string), base, prefix), content: children() });
        break;
      case "br":
        parts.push({ type: "break" });
        break;
      case "html":
        if (!isComment(token.raw)) throw new Error(`the site cannot show HTML: ${token.raw}`);
        break;
      default:
        throw new Error(`the site cannot show Markdown of type ${token.type}: ${token.raw}`);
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

const isRelative = (href: string): boolean => !/^(#|[a-z][a-z\d+.-]*:)/i.test(href);

/** Code of any kind, or what comes before a link's address and the address. */
const CODE_OR_LINK = /(?<code>(?<ticks>`+)(?!`)[\s\S]*?(?<!`)\k<ticks>(?!`))|(?<before>\]\(|^ *\[[^\]]+\]: *)(?<href>[^\s()<>\\]+)/gm;

/**
 * The same Markdown, with links that work away from its folder. Links
 * within the document stay. Throws when a relative link is left.
 */
export function absoluteLinks(markdown: string, base: string): string {
  const text = markdown.replace(CODE_OR_LINK, (match: string, ...rest) => {
    const { before, href } = rest.at(-1) as { before?: string; href?: string };
    return before && href && isRelative(href) ? before + resolveLink(href, base) : match;
  });
  walkTokens(new Lexer().lex(text), (token) => {
    if (token.type !== "link" && token.type !== "def" && token.type !== "image") return;
    const { raw, href } = token as Tokens.Link | Tokens.Def | Tokens.Image;
    if (isRelative(href)) throw new Error(`the site cannot make this link absolute: ${raw}. Write it as [text](address)`);
  });
  return text;
}

/**
 * The same Markdown as a section of another document: without its title,
 * and with every other heading one level down. Code stays as it is.
 */
export function asSection(markdown: string): string {
  const tokens = new Lexer().lex(markdown) as Tokens.Generic[];
  const title = tokens.findIndex((token) => token.type !== "space");
  if (tokens[title]?.type === "heading" && tokens[title].depth === 1) tokens.splice(0, title + 1);
  const lower = (token: Tokens.Generic): string => {
    if (token.type !== "heading" || token.depth === 6) return token.raw;
    // a heading that is underlined has no # to add to
    return token.raw.startsWith("#") ? `#${token.raw}` : `${"#".repeat((token.depth as number) + 1)} ${token.text as string}\n\n`;
  };
  return tokens.map(lower).join("").trim();
}

const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i;

/**
 * Parses the Markdown that a README may use. `base` is the URL that relative
 * links start from. Throws on anything the site cannot show, so that a page
 * never silently misses a part.
 *
 * `prefix` is for a document inside another one's page. It keeps the ids, and
 * the links to them, apart from the page's own, and headings go one level down.
 */
export function parseMarkdown(markdown: string, base: string, prefix = ""): Block[] {
  const used = new Map<string, number>();
  const lexer = new Lexer();
  const read = (tokens: Token[]): Inline[] => inline(tokens, base, prefix);
  const idFor = (title: string): string => {
    // the ids that GitHub gives, so that links within a README work
    const id = title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    let unique = id;
    let count = used.get(id) ?? 0;
    while (used.has(unique)) unique = `${id}-${++count}`;
    used.set(id, count);
    used.set(unique, used.get(unique) ?? 0);
    return prefix + unique;
  };

  const blocks = (tokens: Token[]): Block[] =>
    (tokens as Tokens.Generic[]).flatMap((token): Block[] => {
      switch (token.type) {
        case "space":
        case "def":
          return [];
        case "heading": {
          const content = read(token.tokens ?? []);
          return [{ type: "heading", depth: (token.depth as number) + (prefix ? 1 : 0), id: idFor(plainText(content)), content }];
        }
        case "paragraph":
        case "text":
          return [{ type: "paragraph", content: read(token.tokens ?? [token]) }];
        case "code":
          return [{ type: "code", language: (token.lang as string | undefined) ?? "", value: token.text as string }];
        case "list": {
          const list = token as Tokens.List;
          return [{ type: "list", ordered: list.ordered, ...(list.ordered ? { start: Number(list.start) } : {}), items: list.items.map((item) => blocks(item.tokens)) }];
        }
        case "table": {
          const table = token as Tokens.Table;
          return [
            {
              type: "table",
              header: table.header.map((cell) => read(cell.tokens)),
              rows: table.rows.map((row) => row.map((cell) => read(cell.tokens))),
            },
          ];
        }
        case "blockquote": {
          const text = token.text as string;
          const label = ALERT.exec(text)?.[1];
          if (!label) return [{ type: "quote", blocks: blocks(token.tokens ?? []) }];
          // the links that the rest of the document defines
          const alert = new Lexer();
          Object.assign(alert.tokens.links, lexer.tokens.links);
          return [{ type: "quote", label: label[0]?.toUpperCase() + label.slice(1).toLowerCase(), blocks: blocks(alert.lex(text.replace(ALERT, ""))) }];
        }
        case "html":
          if (isComment(token.raw)) return [];
          throw new Error(`the site cannot show HTML: ${token.raw}`);
        default:
          throw new Error(`the site cannot show Markdown of type ${token.type}: ${token.raw}`);
      }
    });

  return blocks(lexer.lex(markdown));
}
