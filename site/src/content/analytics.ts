// The analytics that a build turns on. Each id comes from the environment,
// and the workflow takes it from a repository variable. They are public,
// because they ship in the page. See docs/site.md.
import type { Analytics } from "./types.ts";

/**
 * What each id must look like. The shared consent script drops an id that
 * it cannot read without saying so, so the build refuses such an id.
 */
const IDS = {
  AHREFS_ANALYTICS_ID: [/^[A-Za-z0-9+/=_-]{8,128}$/, "an Ahrefs data key"],
  AZURE_APPINSIGHTS_CONNECTION_STRING: [
    /^InstrumentationKey=[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12};(\S*;)?IngestionEndpoint=https:\/\/\S+$/,
    "an Application Insights connection string (InstrumentationKey=<guid>;IngestionEndpoint=https://...)",
  ],
  CLOUDFLARE_WEB_ANALYTICS_TOKEN: [/^[0-9a-f]{32}$/, "a Cloudflare Web Analytics token (32 lowercase hex characters)"],
  GOOGLE_ANALYTICS_ID: [/^G-[A-Z0-9]+$/, "a Google Analytics 4 measurement id (G-, then capital letters and digits)"],
  MICROSOFT_CLARITY_ID: [/^[a-z0-9]+$/, "a Clarity project id (lowercase letters and digits)"],
} as const satisfies Record<string, readonly [RegExp, string]>;

export type AnalyticsVariable = keyof typeof IDS;

/** Placeholders for the tests. They report to nobody. */
export const ANALYTICS_TEST_IDS: Record<AnalyticsVariable, string> = {
  AHREFS_ANALYTICS_ID: "ahrefs-test-key",
  AZURE_APPINSIGHTS_CONNECTION_STRING: "InstrumentationKey=11111111-1111-1111-1111-111111111111;IngestionEndpoint=https://ingest.example.com/",
  CLOUDFLARE_WEB_ANALYTICS_TOKEN: "0123456789abcdef0123456789abcdef",
  GOOGLE_ANALYTICS_ID: "G-TEST123456",
  MICROSOFT_CLARITY_ID: "abc123test",
};

/** Nothing without SITE_ANALYTICS=on and at least one id. Throws when an id is malformed. */
export function analyticsFrom(env: Record<string, string | undefined>): Analytics | undefined {
  if (env.SITE_ANALYTICS !== "on") return undefined;
  const read = (name: AnalyticsVariable): string | undefined => {
    // a repository variable that is not set arrives as an empty string,
    // and REPLACE_THIS holds the place of an id that does not exist yet
    const id = env[name]?.trim();
    if (!id || id === "REPLACE_THIS") return undefined;
    const [pattern, shape] = IDS[name];
    if (!pattern.test(id)) throw new Error(`${name} must be ${shape}`);
    return id;
  };
  const analytics: Analytics = {
    ahrefsKey: read("AHREFS_ANALYTICS_ID"),
    appInsights: read("AZURE_APPINSIGHTS_CONNECTION_STRING"),
    cloudflareToken: read("CLOUDFLARE_WEB_ANALYTICS_TOKEN"),
    ga4Id: read("GOOGLE_ANALYTICS_ID"),
    clarityId: read("MICROSOFT_CLARITY_ID"),
  };
  return Object.values(analytics).some(Boolean) ? analytics : undefined;
}
