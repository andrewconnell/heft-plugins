export const SITE = {
  url: "https://heftplugins.andrewconnell.com/",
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
  author: { name: "Andrew Connell", url: "https://www.andrewconnell.com/" },
} as const;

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
