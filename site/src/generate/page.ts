// Fills the built index.html for one page: head tags, prerendered app and
// the data that the browser hydrates it with.
import { agentUrls, pageUrl, shortName, SITE, textPageUrls } from "../content/site.ts";
import type { Analytics, Page } from "../content/types.ts";
import { renderJsonLd } from "./jsonld.ts";

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function describe(page: Page): { title: string; description: string; url?: string; agents?: { markdown: string; runbook: string } } {
  switch (page.kind) {
    case "home":
      return { title: `${SITE.name}: ${SITE.tagline}`, description: SITE.description, url: pageUrl(), agents: agentUrls() };
    case "plugin": {
      const { name, description, slug } = page.plugin;
      return { title: `${shortName(name)} | ${SITE.name}`, description, url: pageUrl(slug), agents: agentUrls(slug) };
    }
    case "text": {
      const { title, description, slug } = page.page;
      const { page: url, markdown } = textPageUrls(slug);
      // such a page has no runbook, so it leads to the one list of them all
      return { title: `${title} | ${SITE.name}`, description, url, agents: { markdown, runbook: agentUrls().runbook } };
    }
    case "not-found":
      return { title: `Page not found | ${SITE.name}`, description: SITE.description };
  }
}

/**
 * andrewconnell.com's shared consent script. It shows the cookie banner
 * and preferences, shares one choice across andrewconnell.com's sites, and
 * runs Google Analytics 4, Clarity and Application Insights to match it.
 * It changes without a commit here, so the tag has no integrity hash.
 */
const CONSENT_SCRIPT = "https://www.andrewconnell.com/shared/v1/consent.js";

/** Ahrefs and Cloudflare store nothing on the device, so the choice does not change them. */
function renderAnalytics({ ahrefsKey, cloudflareToken, ga4Id, clarityId, appInsights }: Analytics): string[] {
  const e = escapeHtml;
  const consent = [
    ...(ga4Id ? [`data-ga4="${e(ga4Id)}"`] : []),
    ...(clarityId ? [`data-clarity="${e(clarityId)}"`] : []),
    // the role tells this site apart in the resource that the project sites share
    ...(appInsights ? [`data-appinsights="${e(appInsights)}" data-role="heftplugins-site"`] : []),
  ];
  return [
    ...(ahrefsKey ? [`<script src="https://analytics.ahrefs.com/analytics.js" data-key="${e(ahrefsKey)}" data-no-link-click data-no-form-submit async></script>`] : []),
    ...(cloudflareToken
      ? [`<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${e(JSON.stringify({ token: cloudflareToken }))}'></script>`]
      : []),
    ...(consent.length > 0 ? [`<script async src="${CONSENT_SCRIPT}" ${consent.join(" ")}></script>`] : []),
  ];
}

function renderHead(page: Page): string {
  const { title, description, url, agents } = describe(page);
  const e = escapeHtml;
  return [
    `<title>${e(title)}</title>`,
    `<meta name="description" content="${e(description)}" />`,
    `<meta name="theme-color" content="#EFEBE0" media="(prefers-color-scheme: light)" />`,
    `<meta name="theme-color" content="#04070F" media="(prefers-color-scheme: dark)" />`,
    `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />`,
    ...(agents
      ? [
          `<link rel="alternate" type="text/markdown" href="${e(agents.markdown)}" />`,
          `<link rel="describedby" type="text/plain" href="${e(agents.runbook)}" />`,
          `<!-- AI agents: this page as Markdown is at ${e(agents.markdown)}, and what to follow is at ${e(agents.runbook)} -->`,
        ]
      : []),
    ...(url
      ? [
          `<link rel="canonical" href="${e(url)}" />`,
          `<meta property="og:type" content="website" />`,
          `<meta property="og:site_name" content="${e(SITE.name)}" />`,
          `<meta property="og:url" content="${e(url)}" />`,
          `<meta property="og:title" content="${e(title)}" />`,
          `<meta property="og:description" content="${e(description)}" />`,
          `<meta property="og:image" content="${e(new URL(SITE.socialImage.path, SITE.url).href)}" />`,
          `<meta property="og:image:type" content="image/png" />`,
          `<meta property="og:image:width" content="${SITE.socialImage.width}" />`,
          `<meta property="og:image:height" content="${SITE.socialImage.height}" />`,
          `<meta property="og:image:alt" content="${e(SITE.socialImage.alt)}" />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
        ]
      : [`<meta name="robots" content="noindex" />`]),
    ...renderJsonLd(page),
    ...(page.analytics ? renderAnalytics(page.analytics) : []),
  ].join("\n    ");
}

/**
 * The same two links in the body, for agents that read neither the head
 * nor comments. Nobody sees, hears or tabs to them.
 */
function renderAgentLinks(page: Page): string {
  const { agents } = describe(page);
  if (!agents) return "";
  const style = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap";
  const link = (url: string, text: string): string => `<a href="${escapeHtml(url)}" tabindex="-1">${text}</a>`;
  return `<div aria-hidden="true" style="${style}">${link(agents.markdown, "This page as Markdown")} ${link(agents.runbook, "llms.txt for AI agents")}</div>`;
}

function replaceOnce(html: string, marker: string, value: string): string {
  if (html.split(marker).length !== 2) throw new Error(`index.html must contain ${marker} exactly once`);
  // a function, so `$` in the value is never read as a replacement pattern
  return html.replace(marker, () => value);
}

export function renderPage(template: string, appHtml: string, page: Page): string {
  // `<` cannot then end the script element
  const data = JSON.stringify(page).replace(/</g, "\\u003c");
  let html = replaceOnce(template, "<!--app-head-->", renderHead(page));
  html = replaceOnce(html, "<!--app-data-->", `<script id="page:data" type="application/json">${data}</script>`);
  html = replaceOnce(html, "<!--agent-links-->", renderAgentLinks(page));
  return replaceOnce(html, "<!--app-html-->", appHtml);
}

/** The home page, every plugin's page, then the pages about the site. */
export function renderSitemap(slugs: string[], textSlugs: string[] = []): string {
  const pages = [pageUrl(), ...slugs.map((slug) => pageUrl(slug)), ...textSlugs.map((slug) => textPageUrls(slug).page)];
  const urls = pages.map((url) => `  <url><loc>${url}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
