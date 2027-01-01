import { describe, expect, it } from "vitest";
import { checkSite, report, syncIssue, TITLE, type Check } from "../tools/monitor.mts";

const SITE = "https://heftplugins.andrewconnell.com/";
const NOW = new Date("2027-01-01T00:00:00Z");
const SITEMAP = `<urlset><url><loc>${SITE}</loc></url><url><loc>${SITE}plugins/x/</loc></url></urlset>`;
/** What the shared Worker adds to a page. */
const PAGE = {
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  link: `<${SITE}index.md>; rel="alternate"; type="text/markdown", <${SITE}llms.txt>; rel="describedby"`,
  vary: "Accept-Encoding, Accept",
  "content-security-policy-report-only": "default-src 'self'; script-src 'nonce-abc'",
};
const inDays = (days: number) => async () => new Date(NOW.getTime() + days * 86_400_000);

/** A healthy site, except for the answers in `changes`. A request with an Accept is "url accept". */
function site(changes: Record<string, () => Response> = {}, certificate = inDays(60)) {
  const asked: string[] = [];
  const get = async (url: string, accept?: string): Promise<Response> => {
    const request = accept ? `${url} ${accept}` : url;
    asked.push(request);
    const change = changes[request];
    if (change) return change();
    if (url.startsWith("http:")) return new Response(null, { status: 301, headers: { location: url.replace("http:", "https:") } });
    if (accept) return new Response("# text", { headers: { "content-type": "text/markdown; charset=utf-8" } });
    return new Response(url.endsWith("sitemap.xml") ? SITEMAP : "text", { headers: PAGE });
  };
  return { asked, run: () => checkSite(SITE, { get, certificate, now: () => NOW, wait: async () => {} }) };
}
const failed = (checks: Check[]) => checks.filter((check) => !check.ok);

describe("checkSite", () => {
  it("passes a healthy site, and asks for every page and runbook", async () => {
    const { asked, run } = site();
    expect(failed(await run())).toEqual([]);
    for (const path of ["", "index.md", "llms.txt", "catalog.json", "robots.txt", "sitemap.xml", "plugins/x/", "plugins/x/index.md", "plugins/x/llms.txt", " text/markdown", "plugins/x/ text/markdown"]) {
      expect(asked).toContain(SITE + path);
    }
  });

  it.each([
    ["a missing runbook", { [`${SITE}plugins/x/llms.txt`]: () => new Response("", { status: 404 }) }, /plugins\/x\/llms\.txt/, /404/],
    ["a page that moved", { [SITE]: () => new Response(null, { status: 301, headers: { ...PAGE, location: "https://example.com/" } }) }, /^https:\S+andrewconnell\.com\/$/, /301 to https:\/\/example\.com/],
    ["an empty page", { [`${SITE}plugins/x/`]: () => new Response("\n", { headers: PAGE }) }, /plugins\/x\/$/, /200, but it is empty/],
    ["http without a redirect", { "http://heftplugins.andrewconnell.com/": () => new Response("") }, /^http:/, /200/],
    ["a redirect to another host", { "http://heftplugins.andrewconnell.com/": () => new Response(null, { status: 301, headers: { location: "https://example.com/" } }) }, /^http:/, /example/],
    ["an empty sitemap", { [`${SITE}sitemap.xml`]: () => new Response("<urlset/>") }, /sitemap/, /no plugin/],
  ])("fails on %s", async (_, changes, name, detail) => {
    const [check, ...others] = failed(await site(changes).run());
    expect(others).toEqual([]);
    expect(check?.name).toMatch(name);
    expect(check?.detail).toMatch(detail);
  });

  it("accepts the content policy when it is enforced", async () => {
    const { "content-security-policy-report-only": policy, ...rest } = PAGE;
    const enforced = { [SITE]: () => new Response("text", { headers: { ...rest, "content-security-policy": policy } }) };
    expect(failed(await site(enforced).run())).toEqual([]);
  });

  it.each(Object.keys(PAGE))("fails on a page without %s, and names it", async (name) => {
    const headers = Object.fromEntries(Object.entries(PAGE).filter(([key]) => key !== name));
    const [check, ...others] = failed(await site({ [`${SITE}plugins/x/`]: () => new Response("text", { headers }) }).run());
    expect(others).toEqual([]);
    expect(check?.name).toBe(`Headers of ${SITE}plugins/x/`);
    expect(check?.detail).toContain(name.replace("-report-only", ""));
  });

  it.each([
    ["HTML", new Response("text", { headers: { "content-type": "text/html" } }), /text\/html/],
    ["an error", new Response("", { status: 404 }), /404/],
  ])("fails when a request for markdown gets %s", async (_, answer, detail) => {
    const checks = failed(await site({ [`${SITE} text/markdown`]: () => answer.clone() }).run());
    expect(checks.map((check) => check.name)).toEqual([`Markdown of ${SITE}`]);
    expect(checks[0]?.detail).toMatch(detail);
  });

  it("fails 14 days before the certificate ends, or when it is not trusted", async () => {
    expect(failed(await site({}, inDays(15)).run())).toEqual([]);
    expect(failed(await site({}, inDays(14)).run())).toHaveLength(1);
    const broken = async () => Promise.reject(new Error("self-signed certificate"));
    expect(failed(await site({}, broken).run())[0]?.detail).toContain("self-signed");
  });

  it("tries three times before it fails", async () => {
    let answers = 0;
    const flaky = { [`${SITE}llms.txt`]: () => new Response("text", { status: ++answers < 3 ? 503 : 200 }) };
    expect(failed(await site(flaky).run())).toEqual([]);
    const down = site({ [`${SITE}llms.txt`]: () => { throw new Error("ECONNRESET"); } });
    expect(failed(await down.run())[0]?.detail).toContain("ECONNRESET");
    expect(down.asked.filter((url) => url === `${SITE}llms.txt`)).toHaveLength(3);
  });
});

describe("syncIssue", () => {
  const good: Check = { name: "a", ok: true, detail: "200" };
  const bad: Check = { name: "b|c", ok: false, detail: "404" };
  function run(checks: Check[], open: { number: number; title: string }[]): string[][] {
    const calls: string[][] = [];
    syncIssue(checks, (args) => {
      calls.push(args);
      return args[1] === "list" ? JSON.stringify(open) : "";
    });
    return calls.slice(1);
  }

  it("opens an issue, then comments on it, then closes it", () => {
    expect(run([good, bad], [])).toEqual([["issue", "create", "--title", TITLE, "--label", "type:bug", "--body", report([good, bad])]]);
    expect(run([bad], [{ number: 7, title: TITLE }])[0]?.slice(0, 3)).toEqual(["issue", "comment", "7"]);
    expect(run([good], [{ number: 7, title: TITLE }])[0]?.slice(0, 3)).toEqual(["issue", "close", "7"]);
    expect(run([good], [])).toEqual([]);
  });

  it("leaves an issue with a similar title alone", () => {
    expect(run([good], [{ number: 8, title: `${TITLE} again` }])).toEqual([]);
  });

  // anyone can open an issue with this title in a public repo
  it("looks only at issues that the workflow opened", () => {
    let list: string[] = [];
    syncIssue([good], (args) => {
      list = args;
      return "[]";
    });
    expect(list[list.indexOf("--search") + 1]).toBe(`"${TITLE}" in:title author:app/github-actions`);
  });

  it("writes a table that a pipe cannot break", () => {
    expect(report([bad])).toContain("| fail | b\\|c | 404 |");
  });
});
