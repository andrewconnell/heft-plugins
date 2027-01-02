// A page's JSON-LD: one @graph whose entities point to each other by
// @id. Every value comes from the data that the page shows.
import { displayName, pageUrl, SITE, textPageUrls } from "../content/site.ts";
import type { Page } from "../content/types.ts";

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

/** Undefined for a page that has no JSON-LD. */
export function buildJsonLd(page: Page): { "@context": string; "@graph": Node[] } | undefined {
  if (page.kind !== "home" && page.kind !== "text") return undefined;
  const { website, person } = siteNodes();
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
  return { "@context": "https://schema.org", "@graph": [website, webpage, person] };
}

/** The JSON-LD as a script element, or nothing. `<` is escaped, so no value can end the element. */
export function renderJsonLd(page: Page): string[] {
  const data = buildJsonLd(page);
  return data ? [`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`] : [];
}
