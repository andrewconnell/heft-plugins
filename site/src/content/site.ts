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

/** What the home page says under the heading of the packages that are not Heft plugins. */
export const PACKAGE_GROUP_NOTE = "Packages for an SPFx project that are not Heft plugins. Each one's page says how to set it up.";

/**
 * How many plugins and how many other packages a list has, in the words of
 * the home page: "20 plugins and 1 preset or tool". It leaves the other
 * packages out when there are none, and the plugins when there are only
 * other packages.
 */
export function countOf(list: { category: { notPlugins?: true } }[]): string {
  const others = list.filter(({ category }) => category.notPlugins).length;
  const plugins = list.length - others;
  return [
    ...(plugins > 0 || others === 0 ? [plugins === 1 ? "1 plugin" : `${plugins} plugins`] : []),
    ...(others > 0 ? [others === 1 ? "1 preset or tool" : `${others} presets and tools`] : []),
  ].join(" and ");
}

/**
 * The pages about the site, in the order of the footer. The text of each
 * is in content/pages/<slug>.md. See docs/site.md.
 */
export const TEXT_PAGES = [
  {
    slug: "about",
    label: "About",
    type: "AboutPage",
    description: "What Heft Plugins for SPFx is, who builds and maintains it, how the plugins are made, and how it relates to Microsoft.",
  },
  {
    slug: "contact",
    label: "Contact",
    type: "ContactPage",
    description: "Where to ask a question, report a bug or suggest an idea for the Heft plugins for SPFx, and where to report a problem with SPFx or Heft.",
  },
  {
    slug: "privacy",
    label: "Privacy",
    type: "WebPage",
    description: "What this site records about a visit, and what the Heft plugins for SPFx send when they run in your build: nothing to this project.",
  },
] as const;

/** What the site says about its analytics, in the footer and on the privacy page. */
export const ANALYTICS_NOTE =
  "Analytics on this site are only for seeing how it's used and what's broken: visits, clicks, errors and session recordings. No ads, and your data is never sold. You can change your choice at any time.";

export function textPagePath(slug: string): string {
  return `/${slug}/`;
}

/** The address of a page about the site, and where agents find it as Markdown. */
export function textPageUrls(slug: string): { page: string; markdown: string } {
  const page = new URL(textPagePath(slug), SITE.url).href;
  return { page, markdown: `${page}index.md` };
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
