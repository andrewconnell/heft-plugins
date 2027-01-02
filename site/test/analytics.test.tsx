// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { startAnalytics, trackEvent } from "../src/browser/analytics";
import { CopyButton } from "../src/components/CopyButton";
import { ANALYTICS_TEST_IDS, analyticsFrom, type AnalyticsVariable } from "../src/content/analytics.ts";
import type { Analytics } from "../src/content/types";
import { renderPage } from "../src/generate/page.ts";
import { mount } from "./dom";
import { summary } from "./plugins.ts";

const TEMPLATE = "<head><!--app-head--></head><body><!--agent-links--><!--app-html--><!--app-data--></body>";
const target = window as { AhrefsAnalytics?: unknown };
const ON = { SITE_ANALYTICS: "on", ...ANALYTICS_TEST_IDS };
const ALL = analyticsFrom(ON) as Analytics;

afterEach(() => {
  delete target.AhrefsAnalytics;
  delete window.acSiteEvents;
  startAnalytics(undefined);
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
});

describe("the analytics ids", () => {
  it("are used only with SITE_ANALYTICS=on", () => {
    expect(analyticsFrom(ANALYTICS_TEST_IDS)).toBeUndefined();
    expect(analyticsFrom({ ...ON, SITE_ANALYTICS: "true" })).toBeUndefined();
    expect(analyticsFrom(ON)).toEqual({
      ahrefsKey: "ahrefs-test-key",
      appInsights: ANALYTICS_TEST_IDS.AZURE_APPINSIGHTS_CONNECTION_STRING,
      cloudflareToken: "0123456789abcdef0123456789abcdef",
      ga4Id: "G-TEST123456",
      clarityId: "abc123test",
    });
  });

  it("are each optional, and none turns analytics off", () => {
    // a workflow passes an unset repository variable as an empty string
    expect(analyticsFrom({ ...ON, MICROSOFT_CLARITY_ID: "" })).toEqual({ ...ALL, clarityId: undefined });
    expect(analyticsFrom({ SITE_ANALYTICS: "on", AHREFS_ANALYTICS_ID: " " })).toBeUndefined();
    expect(analyticsFrom({ ...ON, MICROSOFT_CLARITY_ID: "REPLACE_THIS" })).toEqual({ ...ALL, clarityId: undefined });
  });

  it.each<[AnalyticsVariable, string]>([
    ["AHREFS_ANALYTICS_ID", 'abcdefgh"i'],
    ["AZURE_APPINSIGHTS_CONNECTION_STRING", "InstrumentationKey=11111111-1111-1111-1111-111111111111"],
    // the consent script matches the names by case, and would drop this one silently
    ["AZURE_APPINSIGHTS_CONNECTION_STRING", "instrumentationkey=11111111-1111-1111-1111-111111111111;ingestionendpoint=https://ingest.example.com/"],
    ["CLOUDFLARE_WEB_ANALYTICS_TOKEN", "not-hex"],
    ["GOOGLE_ANALYTICS_ID", "UA-1234-1"],
    ["MICROSOFT_CLARITY_ID", "ABC 123"],
  ])("fail the build when %s is %s", (name, value) => {
    expect(() => analyticsFrom({ ...ON, [name]: value })).toThrow(new RegExp(`^${name} must be `));
  });
});

describe("the analytics tags", () => {
  const scripts = (analytics?: Analytics) => renderPage(TEMPLATE, "", { kind: "not-found", ...(analytics && { analytics }) }).match(/<script [^>]*src=.*?<\/script>/g) ?? [];
  const AHREFS = '<script src="https://analytics.ahrefs.com/analytics.js" data-key="ahrefs-test-key" data-no-link-click data-no-form-submit async></script>';
  const CLOUDFLARE = `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{&quot;token&quot;:&quot;0123456789abcdef0123456789abcdef&quot;}'></script>`;
  const CONSENT = '<script async src="https://www.andrewconnell.com/shared/v1/consent.js"';

  it("are on a page only when the build turns analytics on", () => {
    expect(scripts()).toEqual([]);
    expect(scripts(ALL)).toEqual([
      AHREFS,
      CLOUDFLARE,
      `${CONSENT} data-ga4="G-TEST123456" data-clarity="abc123test" data-appinsights="${ANALYTICS_TEST_IDS.AZURE_APPINSIGHTS_CONNECTION_STRING}" data-role="heftplugins-site"></script>`,
    ]);
  });

  it.each<[string, Analytics, string]>([
    ["Ahrefs", { ahrefsKey: "ahrefs-test-key" }, AHREFS],
    ["Cloudflare", { cloudflareToken: "0123456789abcdef0123456789abcdef" }, CLOUDFLARE],
    ["Google Analytics", { ga4Id: "G-TEST123456" }, `${CONSENT} data-ga4="G-TEST123456"></script>`],
    ["Clarity", { clarityId: "abc123test" }, `${CONSENT} data-clarity="abc123test"></script>`],
    ["Application Insights", { appInsights: "x" }, `${CONSENT} data-appinsights="x" data-role="heftplugins-site"></script>`],
  ])("for %s alone are one tag", (_, analytics, tag) => {
    expect(scripts(analytics)).toEqual([tag]);
  });
});

describe("the footer", () => {
  const footer = (analytics?: Analytics) => {
    const { container, unmount } = mount(<App page={{ kind: "not-found", ...(analytics && { analytics }) }} />);
    const element = container.querySelector("footer");
    const found = { text: element?.textContent, links: [...(element?.querySelectorAll("a") ?? [])].map((a) => [a.textContent, a.getAttribute("href")]) };
    unmount();
    return found;
  };

  it("has the analytics note and its links only when something runs", () => {
    expect(footer().text).not.toContain("Analytics on this site");
    const { text, links } = footer(ALL);
    expect(text).toContain("Analytics on this site are only for seeing how it's used and what's broken: visits, clicks, errors and session recordings.");
    // "Privacy" is this site's own page, so the policy of all the sites has another name
    expect(links).toContainEqual(["Privacy Policy", "https://www.andrewconnell.com/pages/privacy-policy/"]);
    // the consent script opens its preferences in place for exactly this address
    expect(links).toContainEqual(["Cookie Preferences", "https://www.andrewconnell.com/#cookie-preferences"]);
  });

  it("leads to the pages about the site, with or without analytics", () => {
    for (const { links } of [footer(), footer(ALL)]) {
      expect(links).toEqual(expect.arrayContaining([["About", "/about/"], ["Contact", "/contact/"], ["Privacy", "/privacy/"]]));
      // one link per name, so that a name says where it goes
      const names = links.map(([name]) => name);
      expect(names).toEqual([...new Set(names)]);
    }
  });
});

describe("trackEvent", () => {
  it("sends the event to Ahrefs", () => {
    const sendEvent = vi.fn();
    target.AhrefsAnalytics = { sendEvent };
    trackEvent("site/copy_install_command", { plugin: "stylelint" });
    expect(sendEvent).toHaveBeenCalledWith("site/copy_install_command", { props: { plugin: "stylelint" } });
  });

  it("queues the event for the consent script only when the page has that script", () => {
    trackEvent("site/copy_agent_prompt", { plugin: "x" });
    startAnalytics({ ahrefsKey: "k", cloudflareToken: "t" });
    trackEvent("site/copy_agent_prompt", { plugin: "x" });
    expect(window.acSiteEvents).toBeUndefined();
    for (const analytics of [{ ga4Id: "g" }, { clarityId: "c" }, { appInsights: "a" }]) {
      delete window.acSiteEvents;
      startAnalytics(analytics);
      trackEvent("site/copy_agent_prompt", { plugin: "x" });
      expect(window.acSiteEvents).toEqual([["site/copy_agent_prompt", { plugin: "x" }]]);
    }
  });

  it("still queues the event when Ahrefs breaks", () => {
    target.AhrefsAnalytics = {
      sendEvent: () => {
        throw new Error("blocked");
      },
    };
    startAnalytics(ALL);
    trackEvent("site/copy_install_command", { plugin: "x" });
    expect(window.acSiteEvents).toEqual([["site/copy_install_command", { plugin: "x" }]]);
  });

  it("does nothing without Ahrefs, and never throws", () => {
    expect(() => trackEvent("site/copy_agent_prompt", { plugin: "x" })).not.toThrow();
    target.AhrefsAnalytics = {
      sendEvent: () => {
        throw new Error("blocked");
      },
    };
    expect(() => trackEvent("site/copy_agent_prompt", { plugin: "x" })).not.toThrow();
  });
});

it("counts both copy buttons of a plugin's page, each as its own event", async () => {
  const sendEvent = vi.fn();
  target.AhrefsAnalytics = { sendEvent };
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} }, configurable: true });
  const plugin = { ...summary({ slug: "x" }), install: "npm install x", agentPrompt: "Read x", sourceUrl: "", intro: [], sections: [], runbook: { blocks: [], markdown: "" } };
  const { container, unmount } = mount(<App page={{ kind: "plugin", plugin }} />);
  for (const label of ["Copy install command", "Copy agent prompt"]) {
    await act(async () => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click());
  }
  unmount();
  expect(sendEvent.mock.calls).toEqual([
    ["site/copy_install_command", { props: { plugin: "x" } }],
    ["site/copy_agent_prompt", { props: { plugin: "x" } }],
  ]);
});

describe("CopyButton", () => {
  const click = async (writeText: () => Promise<void>) => {
    const sendEvent = vi.fn();
    target.AhrefsAnalytics = { sendEvent };
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container, unmount } = mount(<CopyButton value="v" label="Copy" event={{ name: "site/copy_agent_prompt", plugin: "x" }} />);
    await act(async () => container.querySelector("button")?.click());
    unmount();
    return sendEvent;
  };

  it("counts a copy that worked, and not one that failed", async () => {
    expect(await click(async () => {})).toHaveBeenCalledExactlyOnceWith("site/copy_agent_prompt", { props: { plugin: "x" } });
    expect(await click(() => Promise.reject(new Error("denied")))).not.toHaveBeenCalled();
  });
});
