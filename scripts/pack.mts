import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { publishedPackages } from './plugin-rules.mts';

// Packs packages as npm would, and checks the files in each one. It never
// publishes. Build first, then run:
//
//   node scripts/pack.mts <output folder> [package folder...]

const ALLOWED = /^(lib\/.+|heft-plugin\.json|package\.json|README\.md|RUNBOOK\.md|LICENSE)$/;
/** A rig's config files. Only a package in packages/ can be a rig. */
const RIG_FILES = /^profiles\/.+\.json$/;
const COMPILED_TEST = /\.(spec|test)\./;

interface PackResult {
  filename: string;
  files: { path: string }[];
}

/** Packs one package into `out`, and returns the path of the tarball. */
export function packPackage(root: string, folder: string, out: string): string {
  mkdirSync(out, { recursive: true });
  const cwd = join(root, folder);
  // The packages have no scripts that npm should run here.
  const args = ['pack', '--json', '--ignore-scripts', '--pack-destination', resolve(out)];
  const result = spawnSync('npm', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${folder}: npm pack failed\n${result.stderr}`);

  const [packed] = JSON.parse(result.stdout) as PackResult[];
  if (!packed) throw new Error(`${folder}: npm pack returned nothing`);
  const files = packed.files.map((file) => file.path);

  const { main } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as { main?: string };
  if (main && !files.includes(main)) {
    throw new Error(`${folder}: ${main} is not in the package. Did the build run?`);
  }
  const isRig = folder.startsWith('packages/');
  const allowed = (file: string): boolean => ALLOWED.test(file) || (isRig && RIG_FILES.test(file));
  const extra = files.filter((file) => !allowed(file) || COMPILED_TEST.test(file));
  if (extra.length > 0) throw new Error(`${folder}: npm should not get ${extra.join(', ')}`);

  return join(resolve(out), packed.filename);
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '..');
  const [out, ...folders] = process.argv.slice(2);
  if (!out) throw new Error('Usage: node scripts/pack.mts <output folder> [package folder...]');
  for (const folder of folders.length > 0 ? folders : publishedPackages(root)) {
    console.log(packPackage(root, folder, out));
  }
}
