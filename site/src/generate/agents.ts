// The files for agents: llms.txt, a Markdown copy of each page, the
// JSON catalog and robots.txt. The catalog has the runbooks.
import type { CatalogPlugin } from "../content/catalog.ts";
import type { LoadedTextPage } from "../content/pages.ts";
import { agentUrls, countOf, displayName, factsOf, npmUrl, pageUrl, PACKAGE_GROUP_NOTE, RUNBOOK_SECTION, shortName, SITE, textPageUrls } from "../content/site.ts";

/** For every crawler. The same as on Andrew's other project sites. */
const CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=no";

const FOR_AGENTS =
  "To add a plugin to a project, pick it by what it does below, then read its runbook and follow it. A runbook says what to check first, what to ask the person, how to test each step and how to undo it.";

/** A plugin's description as plain text, so that it does not read as Markdown. It ends with a period. */
function describe(plugin: CatalogPlugin): string {
  return plugin.description.replace(/[\\[\]<>*_`]/g, "\\$&").replace(/\.?$/, ".");
}

/** One line per plugin, under its category. The categories are in the order of the alphabet. */
function byCategory(plugins: CatalogPlugin[], line: (plugin: CatalogPlugin) => string): [label: string, lines: string][] {
  const categories = new Map<string, string[]>();
  for (const plugin of plugins) categories.set(plugin.category.label, [...(categories.get(plugin.category.label) ?? []), line(plugin)]);
  return [...categories].sort(([a], [b]) => a.localeCompare(b)).map(([label, lines]) => [label, lines.join("\n")]);
}

/** The plugins, and the packages that are not Heft plugins, which every list names after them. */
function apart(all: CatalogPlugin[]): { plugins: CatalogPlugin[]; others: CatalogPlugin[] } {
  return { plugins: all.filter(({ category }) => !category.notPlugins), others: all.filter(({ category }) => category.notPlugins) };
}

/**
 * llms.txt. Its form is the one of https://llmstxt.org: a title, a
 * summary, and lists of links.
 */
export function renderIndex(all: CatalogPlugin[], textPages: LoadedTextPage[] = []): string {
  const line = (plugin: CatalogPlugin): string => {
    const { markdown, runbook } = agentUrls(plugin.slug);
    return `- [${shortName(plugin.name)}](${markdown}): ${describe(plugin)} SPFx ${plugin.spfx}. To add it, follow the [runbook](${runbook})`;
  };
  const { plugins, others } = apart(all);
  return `${[
    `# ${SITE.name}`,
    `> ${SITE.description}`,
    FOR_AGENTS,
    ...byCategory(plugins, line).flatMap(([label, lines]) => [`## ${label}`, lines]),
    // their one category, so one heading, after the plugins
    ...byCategory(others, line).flatMap(([label, lines]) => [`## ${label}`, lines]),
    "## More",
    [
      `- [catalog.json](${new URL("catalog.json", SITE.url).href}): the same list as data, with versions, keywords and install commands`,
      `- [Source](${SITE.repoUrl}): the code of every plugin`,
      `- [Issues](${SITE.repoUrl}/issues): report a problem`,
    ].join("\n"),
    ...(textPages.length > 0
      ? ["## About this site", textPages.map(({ slug, title, description }) => `- [${title}](${textPageUrls(slug).markdown}): ${description}`).join("\n")]
      : []),
  ].join("\n\n")}\n`;
}

/**
 * The home page as Markdown: what its cards say about each plugin, under
 * the same headings, then its questions. It leads to llms.txt, which has
 * the links for agents.
 */
export function renderHomeMarkdown(all: CatalogPlugin[], faq?: string): string {
  const line = (plugin: CatalogPlugin): string => {
    const { markdown, runbook } = agentUrls(plugin.slug);
    return `- [${displayName(plugin.slug)}](${markdown}) (\`${shortName(plugin.name)}\`): ${describe(plugin)} ${factsOf(plugin).join(", ")}. [Runbook](${runbook})`;
  };
  const { plugins, others } = apart(all);
  return `${[
    `# ${SITE.name}`,
    `> ${SITE.description}`,
    SITE.tagline,
    `${FOR_AGENTS} The same plugins for AI agents: [llms.txt](${agentUrls().runbook})`,
    "## Plugins",
    countOf(all),
    ...byCategory(plugins, line).flatMap(([label, lines]) => [`### ${label}`, lines]),
    ...byCategory(others, line).flatMap(([label, lines]) => [`## ${label}`, PACKAGE_GROUP_NOTE, lines]),
    ...(faq ? [faq] : []),
  ].join("\n\n")}\n`;
}

/**
 * A plugin's page as Markdown: its README and its runbook, with the facts
 * that the page adds.
 */
export function renderPluginMarkdown(plugin: CatalogPlugin): string {
  const [, title, rest] = /^(# [^\n]+)\n+([\s\S]*)$/.exec(plugin.readme) ?? [];
  if (!title || !rest) throw new Error(`${plugin.slug}: README.md does not start with a title`);
  const { runbook } = agentUrls(plugin.slug);
  const facts = [
    `- Version: ${plugin.version}`,
    `- SPFx: ${plugin.spfx}`,
    ...(plugin.downloads ? [`- Downloads last month: ${plugin.downloads.toLocaleString("en-US")}`] : []),
    `- Install: \`${plugin.install}\``,
    `- Agent prompt: ${plugin.agentPrompt}`,
    `- Agent runbook, to add this package to a project: ${runbook}`,
    `- npm: ${npmUrl(plugin.name)}`,
    `- Source: ${plugin.sourceUrl}`,
  ];
  const [before, link, after] = RUNBOOK_SECTION.note;
  return [
    title,
    `> Every plugin on this site: [llms.txt](${agentUrls().runbook})`,
    facts.join("\n"),
    rest.trimEnd(),
    `## ${RUNBOOK_SECTION.title}`,
    `${before}[${link}](${runbook})${after}`,
    `${plugin.runbookSection}\n`,
  ].join("\n\n");
}

export function renderCatalog(plugins: CatalogPlugin[]): string {
  const entries = plugins.map(({ slug, name, description, category, keywords, version, downloads, spfx, install, sourceUrl }) => ({
    slug,
    name,
    description,
    category: category.id,
    keywords,
    version,
    // JSON leaves it out when npm did not answer
    downloads,
    spfx,
    install,
    page: pageUrl(slug),
    ...agentUrls(slug),
    npm: npmUrl(name),
    source: sourceUrl,
  }));
  return `${JSON.stringify({ name: SITE.name, description: SITE.description, url: SITE.url, plugins: entries }, null, 2)}\n`;
}

export function renderRobots(): string {
  // a parser that does not know Content-Signal needs the Allow line, or
  // the group has no rules
  return `User-agent: *\nContent-Signal: ${CONTENT_SIGNAL}\nAllow: /\n\nSitemap: ${new URL("sitemap.xml", SITE.url).href}\n`;
}
