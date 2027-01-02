export const SITE = {
  url: "https://heftplugins.andrewconnell.com/",
  /** The same as `lang` in index.html. */
  language: "en-US",
  name: "Heft Plugins for SPFx",
  tagline: "Customize your SPFx build with JSON",
  description:
    "Free, open source Heft plugins for SharePoint Framework (SPFx) projects. Install one, add a few lines to heft.json, and keep Microsoft's build as it is. No patch files.",
  repoUrl: "https://github.com/andrewconnell/heft-plugins",
  /** What link previews show, for every page. Its source is social/card.html. */
  socialImage: {
    path: "/social.png",
    width: 1200,
    height: 630,
    alt: "Heft Plugins for SPFx: a horse's head, drawn as a power plug, plugs into one step of a build",
  },
  /** `id` is the one that andrewconnell.com gives him in its own JSON-LD, so the two sites name the same person. */
  author: { name: "Andrew Connell", url: "https://www.andrewconnell.com/", id: "https://www.andrewconnell.com/#person" },
} as const;

/**
 * The runbook's section of a plugin's page. The page and its Markdown copy
 * both write it from here, so the two say the same.
 */
export const RUNBOOK_SECTION = {
  id: "page:runbook",
  title: "Agent runbook",
  /** The words around the link to the runbook as plain text. */
  note: [
    "The steps that an AI agent follows to add this package to your project, with what it checks, what it asks you and how to undo it. Give your agent the prompt, which points to ",
    "the runbook as plain text",
    ", or paste the runbook itself.",
  ],
} as const;

/** A plugin's facts, in the words of the cards and the pages. */
export function factsOf({ version, spfx, downloads }: { version: string; spfx: string; downloads?: number }): string[] {
  return [`v${version}`, `SPFx ${spfx}`, ...(downloads ? [`${downloads.toLocaleString("en-US")} downloads last month`] : [])];
}

export function pluginPath(slug: string): string {
  return `/plugins/${slug}/`;
}

/** The address of a plugin's page, or of the home page. */
export function pageUrl(slug?: string): string {
  return new URL(slug === undefined ? "/" : pluginPath(slug), SITE.url).href;
}

/** Where agents find a page as Markdown, and what to follow from there. */
export function agentUrls(slug?: string): { markdown: string; runbook: string } {
  const page = pageUrl(slug);
  return { markdown: `${page}index.md`, runbook: `${page}llms.txt` };
}

export function npmUrl(name: string): string {
  return `https://www.npmjs.com/package/${name}`;
}

/** Words that a capital first letter does not write correctly. */
const WORDS: Record<string, string> = { csp: "CSP", eslint: "ESLint", spfx: "SPFx" };

/** The name that people read, made from the slug: "bundle-size" is "Bundle Size". */
export function displayName(slug: string): string {
  return slug
    .split("-")
    .map((word) => WORDS[word] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** The name without its scope. */
export function shortName(name: string): string {
  return name.replace(/^@[^/]+\//, "");
}
