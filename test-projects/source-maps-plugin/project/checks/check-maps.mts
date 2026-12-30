import { existsSync, globSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

// Runs as a Heft task after the plugin, because cases.json cannot follow a
// source map or read a .sppkg file. It throws when something is wrong, and
// prints what cases.json expects. It has no types for the packages, which
// are in the project because SPFx uses them.

interface Options {
  heftConfiguration: { buildFolderPath: string };
  scriptOptions: { where: 'dist' | 'package' };
}

/** A name that stays in a minified bundle, and the source file that has it. */
const TEXTS = {
  BasicGroupName: 'HelloWorldWebPart.ts',
  UnknownEnvironment: 'HelloWorldWebPart.ts',
  PropertyPaneTextField: 'HelloWorldWebPart.ts',
  escape: 'HelloWorld.tsx',
};

/** Follows each text to its source, and checks the line on disk. */
function checkPositions(root: string, bundle: string, map: string): number {
  const { TraceMap, originalPositionFor } = createRequire(join(root, 'package.json'))('@jridgewell/trace-mapping');
  const trace = new TraceMap(map);
  const lines = bundle.split('\n');
  let count = 0;
  for (const [text, file] of Object.entries(TEXTS)) {
    const line = lines.findLastIndex((one) => one.includes(text));
    if (line < 0) throw new Error(`the bundle has no "${text}"`);
    const at = originalPositionFor(trace, { line: line + 1, column: lines[line]!.lastIndexOf(text) });
    if (!at.source?.endsWith(`/${file}`)) throw new Error(`"${text}" leads to ${at.source}, not to ${file}`);
    const source = readFileSync(join(root, at.source.replace(/^webpack:\/+(\.\.?\/)*/, '')), 'utf8');
    if (!source.split('\n')[at.line - 1]?.includes(text)) throw new Error(`"${text}" is not in line ${at.line} of ${file}`);
    count += 1;
  }
  return count;
}

/** Checks the rules of the Open Packaging Conventions. */
function checkParts(files: Record<string, string>): number {
  const names = Object.keys(files);
  const extensions = [...files['[Content_Types].xml']!.matchAll(/Extension="([^"]+)"/g)].map(([, extension]) => extension);
  if (new Set(extensions).size < extensions.length) throw new Error('an extension has two content types');
  const relationships = names
    .filter((name) => name.endsWith('.rels'))
    .flatMap((name) => [...files[name]!.matchAll(/Target="\/([^"]+)" Id="([^"]+)"/g)]);
  const targets = relationships.map(([, target]) => target!);
  if (new Set(relationships.map(([, , id]) => id)).size < relationships.length) throw new Error('an ID is used twice');
  for (const target of targets) if (!names.includes(target)) throw new Error(`${target} is missing`);
  for (const name of names.filter((one) => one !== '[Content_Types].xml')) {
    if (!extensions.includes(name.split('.').pop()!)) throw new Error(`${name} has no content type`);
    if (!name.endsWith('.rels') && !targets.includes(name)) throw new Error(`${name} has no relationship`);
  }
  return names.length;
}

async function readPackage(root: string): Promise<Record<string, string>> {
  const JSZip = createRequire(join(root, 'package.json'))('jszip');
  const zip = await JSZip.loadAsync(readFileSync(join(root, 'sharepoint/solution/spfx-base.sppkg')), { checkCRC32: true });
  const files: Record<string, string> = {};
  for (const name of Object.keys(zip.files)) if (!zip.files[name].dir) files[name] = await zip.file(name).async('string');
  return files;
}

export async function runAsync({ heftConfiguration, scriptOptions }: Options): Promise<void> {
  const root = heftConfiguration.buildFolderPath;
  let files: Record<string, string>;
  if (scriptOptions.where === 'package') {
    files = await readPackage(root);
    console.log(`check: the package is valid, with ${checkParts(files)} parts`);
  } else {
    files = Object.fromEntries(globSync('dist/*.{js,map}', { cwd: root }).map((name) => [name, readFileSync(join(root, name), 'utf8')]));
  }
  const name = Object.keys(files).find((one) => /\/hello-world-web-part\w*\.js$/.test(one));
  if (!name) throw new Error('there is no bundle');
  const bundle = files[name]!;
  const map = files[`${name}.map`];
  if (!map) throw new Error(`${name} has no map`);
  console.log(`check: ${checkPositions(root, bundle, map)} positions in ${scriptOptions.where} lead to the right line`);

  const urls = [...bundle.matchAll(/^\/\/# sourceMappingURL=(.*)$/gm)].map(([, url]) => url!.replace(name.split('/').pop()!, 'BUNDLE'));
  console.log(`check: the bundle points to ${urls.join(' and ') || 'no map'}`);
  const released = existsSync(join(root, 'release')) ? globSync('release/**/*.map', { cwd: root }).length : 0;
  console.log(`check: release has ${released} maps`);
}
