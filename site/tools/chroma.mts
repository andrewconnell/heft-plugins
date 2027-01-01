// Chroma colors the code on the pages. It is a Go program, so npm does not
// have it: this downloads its release once, and keeps it in .build/, which
// git ignores.
//
// The version is the one in the Hugo that builds www.andrewconnell.com, so
// that both sites color code in the same way. docs/site.md says how to
// raise it.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

export const CHROMA_VERSION = "3.1.1";

/** From chroma-<version>-checksums.txt in the release. */
const SHA256: Record<string, string> = {
  "darwin-amd64": "4b9b17529f0feece9e1f4ac4a5eec0cb96b5ee19a15854ef8692bb368f7f89a2",
  "darwin-arm64": "eb41e9bd0b706b822b541796e533f17fccdfdcebe353792f653e463649b0540a",
  "linux-amd64": "6d29fa9052f6a3c3bbcfea6dc7d4a0e23f29bce07281396176c7aeda6c072898",
  "linux-arm64": "4a1ca059ba9ebeb7e7dd938571163ce98d63e127eb515e1e1c317fd613544a66",
  "windows-amd64": "3bd0c21b09a769adc21e8b5bf553b46a2b93b08314b81ef1386849eaa3dcbd75",
  "windows-arm64": "44f56b242c5cc7c8ee9d6c38b3b8136de3d982097bc451b134615971b4d57395",
};

async function fetchFile(url: string): Promise<Uint8Array> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

interface Options {
  cache?: string;
  download?: (url: string) => Promise<Uint8Array>;
  platform?: string;
  arch?: string;
  /** Milliseconds before each further try. */
  waits?: number[];
}

/** The path of the program. Downloads it when it is not there yet. */
export async function ensureChroma({
  cache = join(import.meta.dirname, "../.build/chroma"),
  download = fetchFile,
  platform = process.platform,
  arch = process.arch,
  waits = [1000, 3000],
}: Options = {}): Promise<string> {
  const os = platform === "win32" ? "windows" : platform;
  const system = `${os}-${arch === "x64" ? "amd64" : arch}`;
  const sha256 = SHA256[system];
  if (!sha256) throw new Error(`Chroma, which colors the code, has no release for ${system}`);

  const folder = join(cache, CHROMA_VERSION);
  const program = os === "windows" ? "chroma.exe" : "chroma";
  if (existsSync(join(folder, program))) return join(folder, program);

  const archive = `chroma-${CHROMA_VERSION}-${system}.tar.gz`;
  const url = `https://github.com/alecthomas/chroma/releases/download/v${CHROMA_VERSION}/${archive}`;
  const get = async (attempt = 0): Promise<Uint8Array> => {
    try {
      return await download(url);
    } catch (error) {
      const pause = waits[attempt];
      if (pause === undefined) throw new Error(`could not download ${archive}, which colors the code: ${(error as Error).message}`);
      await wait(pause);
      return get(attempt + 1);
    }
  };
  const bytes = await get();
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error(`${archive} does not have the checksum in tools/chroma.mts`);

  // a run that stops here must not leave a folder that looks complete
  mkdirSync(cache, { recursive: true });
  const unfinished = mkdtempSync(join(cache, "unfinished-"));
  try {
    writeFileSync(join(unfinished, archive), bytes);
    // in the folder, because tar reads C: in a path as a host
    execFileSync("tar", ["-xzf", archive, program], { cwd: unfinished });
    rmSync(join(unfinished, archive));
    renameSync(unfinished, folder);
  } catch (error) {
    // another run got there first
    if (!existsSync(join(folder, program))) throw error;
  } finally {
    rmSync(unfinished, { recursive: true, force: true });
  }
  return join(folder, program);
}
