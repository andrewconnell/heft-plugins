import type { Analytics } from "../content/types";

/**
 * Every event and what it sends. Ahrefs takes only strings. An event that
 * www.andrewconnell.com also has keeps its name.
 */
export interface SiteEvents {
  "site/copy_install_command": { plugin: string };
  "site/copy_agent_prompt": { plugin: string };
  "code_block/copy": { plugin: string; language: string };
  "code_block/toggle_linenos": { plugin: string; on: "true" | "false" };
  "code_block/toggle_wrap": { plugin: string; on: "true" | "false" };
  "toc/nav_click": { plugin: string; headingId: string };
}
export type EventName = keyof SiteEvents;
/** The events of the copy buttons that say what they copied with their name alone. */
export type CopyEventName = "site/copy_install_command" | "site/copy_agent_prompt";
type SiteEvent = { [N in EventName]: [name: N, props: SiteEvents[N]] }[EventName];

interface AhrefsWindow {
  AhrefsAnalytics?: { sendEvent?: (name: string, options: { props: Record<string, string> }) => void };
}

declare global {
  interface Window {
    /** An array until the shared consent script loads. The script then sends what is in it, and takes over `push`. */
    acSiteEvents?: { push(event: SiteEvent): unknown };
  }
}

let hasConsentScript = false;

/** Tells trackEvent whether the build put the consent script on the page. main.tsx calls it once. */
export function startAnalytics(analytics: Analytics | undefined): void {
  hasConsentScript = Boolean(analytics?.ga4Id || analytics?.clarityId || analytics?.appInsights);
}

/**
 * Sends an event to Ahrefs, and to the shared consent script, which passes
 * it on as the visitor's choice allows. Only the deployed site loads them,
 * so elsewhere this does nothing. It never throws. Send only values that
 * the code chose, never text that a visitor typed.
 */
export function trackEvent<N extends EventName>(name: N, props: SiteEvents[N]): void {
  try {
    (window as AhrefsWindow).AhrefsAnalytics?.sendEvent?.(name, { props });
  } catch {
    // analytics must not break the page
  }
  if (!hasConsentScript) return;
  try {
    (window.acSiteEvents ??= [] as SiteEvent[]).push([name, props] as SiteEvent);
  } catch {
    // the same
  }
}
