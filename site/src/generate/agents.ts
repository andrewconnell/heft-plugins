// The files for agents: llms.txt, a Markdown copy of each page, the
// runbooks, the JSON catalog and robots.txt.
import type { CatalogPlugin } from "../content/catalog.ts";
import { agentUrls, npmUrl, pageUrl, shortName, SITE } from "../content/site.ts";

/** For every crawler. The same as on Andrew's other project sites. */
const CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=no";

/**
 * llms.txt, and the Markdown copy of the home page. Its form is the one
 * of https://llmstxt.org: a title, a summary, and lists of links.
 */
export function renderIndex(plugins: CatalogPlugin[]): string {
  const categories = new Map<string, string[]>();
  for (const plugin of plugins) {
    const { markdown, runbook } = agentUrls(plugin.slug);
    // plain text, so it must not read as Markdown
    const description = plugin.description.replace(/[\\[\]<>*_`]/g, "\\$&").replace(/\.?$/, ".");
    const line = `- [${shortName(plugin.name)}](${markdown}): ${description} SPFx ${plugin.spfx}. To add it, follow the [runbook](${runbook})`;
    categories.set(plugin.category.label, [...(categories.get(plugin.category.label) ?? []), line]);
  }
  return `${[
    `# ${SITE.name}`,
    `> ${SITE.description}`,
    "To add a plugin to a project, pick it by what it does below, then read its runbook and follow it. A runbook says what to check first, what to ask the person, how to test each step and how to undo it.",
    ...[...categories].sort(([a], [b]) => a.localeCompare(b)).flatMap(([label, lines]) => [`## ${label}`, lines.join("\n")]),
    "## More",
    [
      `- [catalog.json](${new URL("catalog.json", SITE.url).href}): the same plugins as data, with versions, keywords and install commands`,
      `- [Source](${SITE.repoUrl}): the code of every plugin`,
      `- [Issues](${SITE.repoUrl}/issues): report a problem`,
    ].join("\n"),
  ].join("\n\n")}\n`;
}

/** A plugin's page as Markdown: its README, with the facts that the page adds. */
export function renderPluginMarkdown(plugin: CatalogPlugin): string {
  const [, title, rest] = /^(# [^\n]+)\n+([\s\S]*)$/.exec(plugin.readme) ?? [];
  if (!title || !rest) throw new Error(`${plugin.slug}: README.md does not start with a title`);
  const facts = [
    `- Version: ${plugin.version}`,
    `- SPFx: ${plugin.spfx}`,
    `- Agent runbook, to add this plugin to a project: ${agentUrls(plugin.slug).runbook}`,
    `- npm: ${npmUrl(plugin.name)}`,
    `- Source: ${plugin.sourceUrl}`,
  ];
  return [title, `> Every plugin on this site: [llms.txt](${agentUrls().runbook})`, facts.join("\n"), rest].join("\n\n");
}

/** A runbook leaves the package here, so it says where the README is. */
export function renderRunbook({ slug, runbook }: CatalogPlugin): string {
  return `${runbook.trimEnd()}\n\n## More\n\n- \`README.md\` of this plugin: ${agentUrls(slug).markdown}\n- Every plugin: ${agentUrls().runbook}\n`;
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
