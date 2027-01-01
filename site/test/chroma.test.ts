import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CHROMA_VERSION, ensureChroma } from "../tools/chroma.mts";

let cache: string;
beforeEach(() => {
  cache = mkdtempSync(join(tmpdir(), "chroma-"));
});
afterEach(() => rmSync(cache, { recursive: true, force: true }));

const linux = { platform: "linux", arch: "x64", waits: [0, 0] };

it("rejects a download with another checksum", async () => {
  const download = vi.fn(async () => new Uint8Array([1]));
  await expect(ensureChroma({ ...linux, cache, download })).rejects.toThrow(/chroma-3\.1\.1-linux-amd64\.tar\.gz.*checksum/);
  expect(existsSync(join(cache, CHROMA_VERSION))).toBe(false);
  // nothing half done is left either
  expect(readdirSync(cache)).toEqual([]);
});

it("uses the cached program without a download", async () => {
  const program = join(cache, CHROMA_VERSION, "chroma");
  mkdirSync(join(cache, CHROMA_VERSION));
  writeFileSync(program, "");
  const download = vi.fn(async () => new Uint8Array());
  expect(await ensureChroma({ ...linux, cache, download })).toBe(program);
  expect(download).not.toHaveBeenCalled();
});

it("tries a failed download three times", async () => {
  const download = vi.fn(async (_url: string): Promise<Uint8Array> => {
    throw new Error("no network");
  });
  await expect(ensureChroma({ ...linux, cache, download })).rejects.toThrow(/chroma-3\.1\.1-linux-amd64\.tar\.gz.*no network/);
  expect(download.mock.calls).toEqual(Array(3).fill(["https://github.com/alecthomas/chroma/releases/download/v3.1.1/chroma-3.1.1-linux-amd64.tar.gz"]));
});

it("names a system that has no release", async () => {
  await expect(ensureChroma({ ...linux, platform: "aix", cache })).rejects.toThrow(/aix/);
});
