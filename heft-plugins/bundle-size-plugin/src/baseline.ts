import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import type { Sizes } from './sizes.js';

/** A production and a development build have very different sizes. */
export type Mode = 'production' | 'development';

export type Baseline = Partial<Record<Mode, Sizes>>;

const MODES: readonly string[] = ['production', 'development'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads a baseline. A file that does not exist is an empty one. */
export function readBaseline(file: string): Baseline {
  let text: string;
  try {
    text = readFileSync(file, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  const json: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!isObject(json)) throw new Error('it must hold an object');
  const baseline: Baseline = {};
  for (const [mode, bundles] of Object.entries(json)) {
    if (!MODES.includes(mode)) throw new Error(`"${mode}" must be "production" or "development"`);
    if (!isObject(bundles)) throw new Error(`"${mode}" must hold an object`);
    const sizes: Sizes = new Map();
    for (const [name, size] of Object.entries(bundles)) {
      if (typeof size !== 'number' || !Number.isInteger(size) || size < 0) {
        throw new Error(`the size of "${name}" must be a whole number of bytes`);
      }
      sizes.set(name, size);
    }
    baseline[mode as Mode] = sizes;
  }
  return baseline;
}

/** Writes a baseline in a fixed order, so that a new one is easy to compare in Git. */
export function writeBaseline(file: string, baseline: Baseline): void {
  const json = MODES.flatMap((mode) => {
    const sizes = baseline[mode as Mode];
    return sizes ? [[mode, Object.fromEntries([...sizes].sort(([a], [b]) => (a < b ? -1 : 1)))]] : [];
  });
  mkdirSync(path.dirname(file), { recursive: true });
  // Another build can read the file at the same time, and must not see half of it.
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(Object.fromEntries(json), null, 2)}\n`);
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
