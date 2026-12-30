import type { Analytics } from "../content/types";

export type EventName = "site/copy_install_command" | "site/copy_agent_prompt";
type EventProps = { plugin: string };
type SiteEvent = [name: EventName, props: EventProps];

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
export function trackEvent(name: EventName, props: EventProps): void {
  try {
    (window as AhrefsWindow).AhrefsAnalytics?.sendEvent?.(name, { props });
  } catch {
    // analytics must not break the page
  }
  if (!hasConsentScript) return;
  try {
    (window.acSiteEvents ??= [] as SiteEvent[]).push([name, props]);
  } catch {
    // the same
  }
}
