import { describe, expect, it } from "vitest";
import { lookUp } from "../src/content/npm.ts";

type Reply = { status: number; body?: unknown } | Error;

/** Answers the registry and the downloads API, by URL. */
function fakeFetch(registry: Reply, downloads: Reply = { status: 404 }): typeof fetch {
  return (async (url: string) => {
    const reply = url.startsWith("https://registry.npmjs.org/") ? registry : downloads;
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.body === undefined ? {} : reply.body), { status: reply.status });
  }) as unknown as typeof fetch;
}

const NAME = "@andrewconnell/heft-x-plugin";

describe("lookUp", () => {
  it("returns the version and the downloads", async () => {
    const fetch = fakeFetch({ status: 200, body: { version: "1.2.3" } }, { status: 200, body: { downloads: 42 } });
    expect(await lookUp(NAME, fetch)).toEqual({ state: "published", version: "1.2.3", downloads: 42 });
  });

  it("leaves the downloads out when only they fail", async () => {
    for (const downloads of [{ status: 500 }, new Error("down"), { status: 200, body: { downloads: "many" } }]) {
      const fetch = fakeFetch({ status: 200, body: { version: "1.2.3" } }, downloads);
      expect(await lookUp(NAME, fetch)).toEqual({ state: "published", version: "1.2.3" });
    }
  });

  it("says a package is missing when npm does not have it, or has only a prerelease", async () => {
    expect(await lookUp(NAME, fakeFetch({ status: 404 }))).toEqual({ state: "missing" });
    expect(await lookUp(NAME, fakeFetch({ status: 200, body: { version: "0.1.0-rc.0" } }))).toEqual({ state: "missing" });
  });

  it("does not mistake a failure for a missing package", async () => {
    for (const reply of [{ status: 503 }, new Error("down"), { status: 200, body: {} }, { status: 200, body: null }, { status: 200, body: { version: "" } }]) {
      expect(await lookUp(NAME, fakeFetch(reply))).toEqual({ state: "unknown" });
    }
  });
});
