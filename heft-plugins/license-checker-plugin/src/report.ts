import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';

// Raise it only when a script that reads the file would break.
const FORMAT_VERSION: number = 1;

export type Result = 'allowed' | 'exception' | 'not-allowed';

export interface IReport {
  packages: {
    name: string;
    version: string;
    /** As in the package, or null when it names none. */
    license: string | null;
    neededBy: string[];
    /** Only when the "allowed" option is set. */
    result?: Result;
  }[];
  missing: { name: string; neededBy: string[] }[];
}

function isReport(text: string): boolean {
  try {
    const json = JSON.parse(text) as { version?: unknown; packages?: unknown; missing?: unknown } | null;
    return (
      typeof json?.version === 'number' &&
      Array.isArray(json.packages) &&
      json.packages.every((item: unknown) => typeof item === 'object' && item !== null) &&
      Array.isArray(json.missing)
    );
  } catch {
    return false;
  }
}

/** Writes the report. `name` is the "reportFile" option, for messages. */
export async function writeReport(root: string, name: string, report: IReport): Promise<void> {
  const file = path.resolve(root, name);
  const temporary = `${file}.${randomUUID()}.tmp`;
  const advice = 'set the "reportFile" option in config/heft.json to another file';
  let other = false;
  try {
    await mkdir(path.dirname(file), { recursive: true });
    const old = await readFile(file, 'utf-8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    // The option can name somebody's own file by mistake, such as package.json.
    other = old !== undefined && !isReport(old);
    if (!other) {
      // A rename, so that nobody reads half a file.
      await writeFile(temporary, `${JSON.stringify({ version: FORMAT_VERSION, ...report }, null, 2)}\n`);
      await rename(temporary, file);
    }
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw new Error(`Could not write ${name}: ${error instanceof Error ? error.message : String(error)}. Make it writable, or ${advice}.`);
  }
  if (other) throw new Error(`${name} has other content, and is not replaced. Delete it, or ${advice}.`);
}
