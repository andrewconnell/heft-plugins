export type EventName = "site/copy_install_command" | "site/copy_agent_prompt";

interface AhrefsWindow {
  AhrefsAnalytics?: { sendEvent?: (name: string, options: { props: Record<string, string> }) => void };
}

/**
 * Sends an event to Ahrefs. Only the deployed site loads its script, so
 * elsewhere this does nothing. It never throws. Send only values that the
 * code chose, never text that a visitor typed.
 */
export function trackEvent(name: EventName, props: { plugin: string }): void {
  try {
    (window as AhrefsWindow).AhrefsAnalytics?.sendEvent?.(name, { props });
  } catch {
    // analytics must not break the page
  }
}
