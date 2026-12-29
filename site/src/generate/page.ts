// Fills the built index.html for one page: head tags, prerendered app and
// the data that the browser hydrates it with.
import { pluginPath, SITE } from "../content/site.ts";
import type { Page } from "../content/types.ts";

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function describe(page: Page): { title: string; description: string; url?: string } {
  switch (page.kind) {
    case "home":
      return { title: `${SITE.name}: ${SITE.tagline}`, description: SITE.description, url: SITE.url };
    case "plugin": {
      const { name, description, slug } = page.plugin;
      return { title: `${name.replace(/^@[^/]+\//, "")} | ${SITE.name}`, description, url: new URL(pluginPath(slug), SITE.url).href };
    }
    case "not-found":
      return { title: `Page not found | ${SITE.name}`, description: SITE.description };
  }
}

function renderHead(page: Page): string {
  const { title, description, url } = describe(page);
  const e = escapeHtml;
  return [
    `<title>${e(title)}</title>`,
    `<meta name="description" content="${e(description)}" />`,
    `<meta name="theme-color" content="#EFEBE0" media="(prefers-color-scheme: light)" />`,
    `<meta name="theme-color" content="#04070F" media="(prefers-color-scheme: dark)" />`,
    `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />`,
    ...(url
      ? [
          `<link rel="canonical" href="${e(url)}" />`,
          `<meta property="og:type" content="website" />`,
          `<meta property="og:site_name" content="${e(SITE.name)}" />`,
          `<meta property="og:url" content="${e(url)}" />`,
          `<meta property="og:title" content="${e(title)}" />`,
          `<meta property="og:description" content="${e(description)}" />`,
          `<meta name="twitter:card" content="summary" />`,
        ]
      : [`<meta name="robots" content="noindex" />`]),
  ].join("\n    ");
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
  return replaceOnce(html, "<!--app-html-->", appHtml);
}

export function renderSitemap(slugs: string[]): string {
  const urls = ["/", ...slugs.map(pluginPath)].map((path) => `  <url><loc>${new URL(path, SITE.url).href}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
