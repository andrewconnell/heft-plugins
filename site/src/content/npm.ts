export type NpmResult =
  | { state: "published"; version: string; downloads?: number }
  /** npm answered that nobody can install the package yet. */
  | { state: "missing" }
  /** npm did not answer, so nothing is known. */
  | { state: "unknown" };

export type NpmLookup = (name: string) => Promise<NpmResult>;

const TIMEOUT = 10_000;

async function getJson(url: string, fetcher: typeof fetch): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT) });
    return { status: response.status, body: ((response.ok && (await response.json())) || {}) as Record<string, unknown> };
  } catch {
    return { status: 0, body: {} };
  }
}

/** Asks npm for a package's version and its downloads in the last month. */
export async function lookUp(name: string, fetcher: typeof fetch = fetch): Promise<NpmResult> {
  const [latest, month] = await Promise.all([
    getJson(`https://registry.npmjs.org/${name}/latest`, fetcher),
    getJson(`https://api.npmjs.org/downloads/point/last-month/${name}`, fetcher),
  ]);
  if (latest.status === 404) return { state: "missing" };
  const { version } = latest.body;
  if (typeof version !== "string" || !version) return { state: "unknown" };
  // the first publish of a package is a release candidate: docs/releasing.md
  if (version.includes("-")) return { state: "missing" };
  const { downloads } = month.body;
  return { state: "published", version, ...(typeof downloads === "number" ? { downloads } : {}) };
}
