// A page's JSON-LD: one @graph whose entities point to each other by
// @id. Every value comes from the data that the page shows.
import { type Faq, faqOf } from "../content/faq.ts";
import { howToOf } from "../content/howto.ts";
import { displayName, npmUrl, pageUrl, shortName, SITE, textPageUrls } from "../content/site.ts";
import type { Page, PluginPage } from "../content/types.ts";

type Node = Record<string, unknown>;

const WEBSITE = `${SITE.url}#website`;

/** The site, and the person who publishes it. On every page that has JSON-LD. */
function siteNodes(): { website: Node; person: Node } {
  return {
    website: {
      "@type": "WebSite",
      "@id": WEBSITE,
      url: SITE.url,
      name: SITE.name,
      description: SITE.description,
      inLanguage: SITE.language,
      publisher: { "@id": SITE.author.id },
    },
    person: { "@type": "Person", "@id": SITE.author.id, name: SITE.author.name, url: SITE.author.url },
  };
}

/** The page's questions and answers, as a part of the page at `url`. Nothing without questions. */
function faqNodes(url: string, faqs: Faq[]): Node[] {
  if (faqs.length === 0) return [];
  return [
    {
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      url,
      inLanguage: SITE.language,
      isPartOf: { "@id": `${url}#webpage` },
      mainEntity: faqs.map(({ question, answer }) => ({ "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer } })),
    },
  ];
}

/** The steps of the page's runbook, as a part of the page at `url`. Nothing without steps. */
function howToNodes(url: string, plugin: PluginPage, about: string): Node[] {
  const howTo = howToOf(plugin.runbook);
  if (!howTo) return [];
  return [
    {
      "@type": "HowTo",
      "@id": `${url}#howto`,
      url: `${url}#${howTo.id}`,
      name: howTo.name,
      inLanguage: SITE.language,
      isPartOf: { "@id": `${url}#webpage` },
      about: { "@id": about },
      step: howTo.steps.map((text, index) => ({ "@type": "HowToStep", position: index + 1, text })),
    },
  ];
}

/** A plugin's page: the page, the line of links above its title, the package, the steps to add it, and its questions. */
function pluginNodes(plugin: PluginPage): Node[] {
  const url = pageUrl(plugin.slug);
  const name = shortName(plugin.name);
  const ids = { webpage: `${url}#webpage`, breadcrumb: `${url}#breadcrumb`, software: `${url}#software` };
  // the links that the page shows above its title, then the page itself
  const trail = [
    { name: "All plugins", item: SITE.url },
    { name: plugin.category.label, item: `${SITE.url}?category=${encodeURIComponent(plugin.category.id)}` },
    { name, item: url },
  ];
  return [
    {
      "@type": "WebPage",
      "@id": ids.webpage,
      url,
      name,
      description: plugin.description,
      inLanguage: SITE.language,
      isPartOf: { "@id": WEBSITE },
      author: { "@id": SITE.author.id },
      breadcrumb: { "@id": ids.breadcrumb },
      mainEntity: { "@id": ids.software },
    },
    {
      "@type": "BreadcrumbList",
      "@id": ids.breadcrumb,
      itemListElement: trail.map((entry, index) => ({ "@type": "ListItem", position: index + 1, ...entry })),
    },
    {
      "@type": "SoftwareSourceCode",
      "@id": ids.software,
      name: plugin.name,
      description: plugin.description,
      url,
      version: plugin.version,
      codeRepository: plugin.sourceUrl,
      sameAs: npmUrl(plugin.name),
      author: { "@id": SITE.author.id },
      mainEntityOfPage: { "@id": ids.webpage },
    },
    ...howToNodes(url, plugin, ids.software),
    ...faqNodes(url, faqOf(plugin.sections)),
  ];
}

/** Undefined for a page that has no JSON-LD. */
export function buildJsonLd(page: Page): { "@context": string; "@graph": Node[] } | undefined {
  if (page.kind === "not-found") return undefined;
  const { website, person } = siteNodes();
  if (page.kind === "plugin") return { "@context": "https://schema.org", "@graph": [website, ...pluginNodes(page.plugin), person] };
  if (page.kind === "text") {
    const { slug, type, title, description } = page.page;
    const url = textPageUrls(slug).page;
    const node: Node = {
      "@type": type,
      "@id": `${url}#webpage`,
      url,
      name: title,
      description,
      inLanguage: SITE.language,
      isPartOf: { "@id": WEBSITE },
      author: { "@id": SITE.author.id },
    };
    return { "@context": "https://schema.org", "@graph": [website, node, person] };
  }
  // the cards, in the order that the page shows them
  const list: Node = {
    "@type": "ItemList",
    itemListElement: page.plugins.map(({ slug }, index) => ({ "@type": "ListItem", position: index + 1, url: pageUrl(slug), name: displayName(slug) })),
  };
  const webpage: Node = {
    "@type": "CollectionPage",
    "@id": `${SITE.url}#webpage`,
    url: SITE.url,
    name: `${SITE.name}: ${SITE.tagline}`,
    description: SITE.description,
    inLanguage: SITE.language,
    isPartOf: { "@id": WEBSITE },
    author: { "@id": SITE.author.id },
    ...(page.plugins.length > 0 ? { mainEntity: list } : {}),
  };
  return { "@context": "https://schema.org", "@graph": [website, webpage, ...faqNodes(SITE.url, page.faq ? faqOf([page.faq]) : []), person] };
}

/** The JSON-LD as a script element, or nothing. `<` is escaped, so no value can end the element. */
export function renderJsonLd(page: Page): string[] {
  const data = buildJsonLd(page);
  return data ? [`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`] : [];
}
