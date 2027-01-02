// The pages about the site: about, contact and privacy. Their text is in
// content/pages/, one Markdown file each, and the rest is in TEXT_PAGES.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FAQ_TITLE, faqOf } from "./faq.ts";
import { absoluteLinks, parseMarkdown, plainText } from "./markdown.ts";
import { agentUrls, ANALYTICS_NOTE, SITE, TEXT_PAGES } from "./site.ts";
import type { Block, Section, TextPage } from "./types.ts";

/** A page, and the Markdown that agents read. */
export interface LoadedTextPage extends TextPage {
  markdown: string;
}

/** In place of ANALYTICS_NOTE, in a build without analytics, such as a fork's. */
export const NO_ANALYTICS_NOTE = "This copy of the site runs no analytics.";

/** What a file writes where the site's note about analytics goes. */
const ANALYTICS_MARK = "{{analytics}}";

function readPage(text: string, file: string): Pick<TextPage, "title" | "intro" | "sections"> {
  const [first, ...blocks] = parseMarkdown(text, SITE.url);
  if (first?.type !== "heading" || first.depth !== 1) throw new Error(`${file} does not start with a # title`);
  const intro: Block[] = [];
  const sections: Section[] = [];
  for (const block of blocks) {
    if (block.type === "heading" && block.depth === 1) throw new Error(`${file} has more than one # title`);
    if (block.type === "heading" && block.depth === 2) sections.push({ id: block.id, title: plainText(block.content), blocks: [] });
    else (sections.at(-1)?.blocks ?? intro).push(block);
  }
  return { title: plainText(first.content), intro, sections };
}

/**
 * One page of TEXT_PAGES. `analytics` says whether this build has
 * analytics, so that the privacy page never claims what a build does not do.
 */
export function loadTextPage(siteRoot: string, { slug, type, description }: (typeof TEXT_PAGES)[number], analytics: boolean): LoadedTextPage {
  const file = `content/pages/${slug}.md`;
  const source = readFileSync(join(siteRoot, file), "utf8");
  if (slug === "privacy" && !source.includes(ANALYTICS_MARK)) throw new Error(`${file} must say ${ANALYTICS_MARK} where the note about analytics goes`);
  const text = source.replaceAll(ANALYTICS_MARK, analytics ? ANALYTICS_NOTE : NO_ANALYTICS_NOTE);
  if (/\{\{|\}\}/.test(text)) throw new Error(`${file} has a {{mark}} that the site does not know`);
  const page = readPage(text, file);
  const [, title = "", rest = ""] = /^(# [^\n]+)\n+([\s\S]*)$/.exec(absoluteLinks(text, SITE.url)) ?? [];
  return { slug, type, description, ...page, markdown: [title, `> Every plugin on this site: [llms.txt](${agentUrls().runbook})`, rest].join("\n\n") };
}

export function loadTextPages(siteRoot: string, analytics: boolean): LoadedTextPage[] {
  return TEXT_PAGES.map((entry) => loadTextPage(siteRoot, entry, analytics));
}

/** The home page's questions: the section that the page shows, and the same as Markdown. */
export interface HomeFaq {
  section: Section;
  markdown: string;
}

/**
 * The questions under the plugins on the home page, from content/home.md.
 * The file has one section, "FAQ", written as a README's.
 */
export function loadHomeFaq(siteRoot: string): HomeFaq {
  const file = "content/home.md";
  const text = readFileSync(join(siteRoot, file), "utf8");
  const sections: Section[] = [];
  for (const block of parseMarkdown(text, SITE.url)) {
    if (block.type === "heading" && block.depth === 2) sections.push({ id: block.id, title: plainText(block.content), blocks: [] });
    else if (sections.length === 0) throw new Error(`${file} must start with ## ${FAQ_TITLE}`);
    else sections.at(-1)?.blocks.push(block);
  }
  const [section, ...more] = sections;
  if (section?.title !== FAQ_TITLE || more.length > 0) throw new Error(`${file} must have one section, ## ${FAQ_TITLE}`);
  try {
    faqOf([section]);
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`);
  }
  return { section, markdown: absoluteLinks(text, SITE.url).trim() };
}
