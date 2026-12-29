// Checks the live site: every page and its files for agents, the redirect
// to https and the certificate. GitHub renews the certificate, and that
// can fail without notice. Needs no install.
//
//   node tools/monitor.mts [--issue]
//
// --issue opens an issue when a check fails, comments on it while it does,
// and closes it when all pass. It needs gh.
import { execFileSync } from "node:child_process";
import { connect } from "node:tls";
import { SITE } from "../src/content/site.ts";

export const TITLE = "The site check failed";
const MIN_CERTIFICATE_DAYS = 14;
const TIMEOUT = 30_000;

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

interface Tools {
  /** Must not follow redirects. */
  get: (url: string) => Promise<Response>;
  /** When the host's certificate ends. Rejects when it is not trusted. */
  certificate: (host: string) => Promise<Date>;
  now: () => Date;
  wait: () => Promise<void>;
}

export async function checkSite(siteUrl: string, { get, certificate, now, wait }: Tools): Promise<Check[]> {
  const check = async (name: string, run: () => Promise<Omit<Check, "name">>): Promise<Check> => {
    for (let attempt = 1; ; attempt++) {
      const result = await run().catch((error: Error) => ({ ok: false, detail: `${error.message} ${(error.cause as Error | undefined)?.message ?? ""}`.trim() }));
      if (result.ok || attempt === 3) return { name, ...result };
      await wait();
    }
  };
  const answers = (response: Response): string => `${response.status} ${response.headers.has("location") ? `to ${response.headers.get("location")}` : ""}`.trim();
  const page = (url: string): Promise<Check> =>
    check(url, async () => {
      const response = await get(url);
      if (response.status !== 200) return { ok: false, detail: answers(response) };
      const empty = !(await response.text()).trim();
      return { ok: !empty, detail: empty ? "200, but it is empty" : "200" };
    });

  let pages: string[] = [];
  const sitemap = await check(`${siteUrl}sitemap.xml`, async () => {
    const response = await get(`${siteUrl}sitemap.xml`);
    if (response.status !== 200) return { ok: false, detail: answers(response) };
    pages = [...(await response.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1] ?? "").filter((url) => url !== siteUrl);
    return { ok: pages.length > 0, detail: pages.length > 0 ? `${pages.length} plugins` : "it lists no plugin" };
  });
  const files = [siteUrl, ...pages].flatMap((url) => [url, `${url}index.md`, `${url}llms.txt`]);
  const http = siteUrl.replace("https:", "http:");
  const { hostname } = new URL(siteUrl);
  return [
    sitemap,
    ...(await Promise.all([...files, `${siteUrl}catalog.json`, `${siteUrl}robots.txt`].map(page))),
    await check(`${http} goes to https`, async () => {
      const response = await get(http);
      return { ok: response.status > 300 && response.status < 400 && response.headers.get("location") === siteUrl, detail: answers(response) };
    }),
    await check(`Certificate of ${hostname}`, async () => {
      const days = Math.floor(((await certificate(hostname)).getTime() - now().getTime()) / 86_400_000);
      return { ok: days > MIN_CERTIFICATE_DAYS, detail: `ends in ${days} days` };
    }),
  ];
}

export function report(checks: Check[]): string {
  const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\s+/g, " ");
  return ["| Result | Check | Detail |", "| --- | --- | --- |", ...checks.map(({ ok, name, detail }) => `| ${ok ? "pass" : "fail"} | ${cell(name)} | ${cell(detail)} |`)].join("\n");
}

export function syncIssue(checks: Check[], gh: (args: string[]) => string): void {
  const found = JSON.parse(gh(["issue", "list", "--state", "open", "--search", `"${TITLE}" in:title author:app/github-actions`, "--json", "number,title"])) as { number: number; title: string }[];
  const open = found.find((issue) => issue.title === TITLE);
  const text = report(checks);
  if (checks.every((check) => check.ok)) {
    if (open) gh(["issue", "close", String(open.number), "--comment", `Every check passes again.\n\n${text}`]);
  } else if (open) gh(["issue", "comment", String(open.number), "--body", `Still failing.\n\n${text}`]);
  else gh(["issue", "create", "--title", TITLE, "--label", "type:bug", "--body", text]);
}

function readCertificate(host: string): Promise<Date> {
  return new Promise((resolve, reject) => {
    // the handshake fails when the certificate is not trusted
    const socket = connect({ host, port: 443, servername: host, timeout: TIMEOUT }, () => {
      resolve(new Date(socket.getPeerCertificate().valid_to));
      socket.end();
    });
    socket.on("timeout", () => socket.destroy(new Error("the handshake took too long")));
    socket.on("error", reject);
  });
}

if (import.meta.main) {
  const checks = await checkSite(SITE.url, {
    get: (url) => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT) }),
    certificate: readCertificate,
    now: () => new Date(),
    wait: () => new Promise((resolve) => setTimeout(resolve, 10_000)),
  });
  console.log(report(checks));
  if (process.argv.includes("--issue")) syncIssue(checks, (args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
  if (checks.some((check) => !check.ok)) process.exitCode = 1;
}
