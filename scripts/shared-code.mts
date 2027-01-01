import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Some plugins have the same source files, which must stay the same. See
// ADR 0026. A test compares them on every pull request. After a change to
// one of them, copy it to the other plugins:
//
//   node scripts/shared-code.mts <plugin folder that has the change>

/** The plugins that share each file, by path in the plugin's folder. */
export const SHARED_CODE: Record<string, string[]> = {
  'src/signIn.ts': ['key-vault-plugin', 'app-configuration-plugin'],
  'src/azureRequest.ts': ['key-vault-plugin', 'app-configuration-plugin'],
  'src/environment.ts': ['key-vault-plugin', 'app-configuration-plugin'],
  'src/noRealAzure.spec.util.ts': ['key-vault-plugin', 'app-configuration-plugin'],
  'src/fakeAzure.spec.util.ts': ['key-vault-plugin', 'app-configuration-plugin'],
};

/** Returns one message for each file that differs from the first plugin's. */
export function checkSharedCode(root: string, shared: Record<string, string[]>): string[] {
  const read = (plugin: string, file: string): string | undefined => {
    const path = join(root, 'heft-plugins', plugin, file);
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  };
  return Object.entries(shared).flatMap(([file, [first = '', ...others]]) => {
    const text = read(first, file);
    if (text === undefined) return [`heft-plugins/${first}/${file} is missing. scripts/shared-code.mts lists it`];
    return others
      .filter((plugin) => read(plugin, file) !== text)
      .map(
        (plugin) =>
          `${file} is not the same in ${first} and ${plugin}. Run "node scripts/shared-code.mts <plugin>" with the one that is right`
      );
  });
}

/** Copies every file that `from` shares to the other plugins. Returns what it changed. */
export function copySharedCode(root: string, shared: Record<string, string[]>, from: string): string[] {
  const files = Object.entries(shared).filter(([, plugins]) => plugins.includes(from));
  if (files.length === 0) throw new Error(`${from || 'Nothing'} is not a plugin that shares code. Use one of ${[...new Set(Object.values(shared).flat())].join(', ')}`);
  return files.flatMap(([file, plugins]) => {
    const text = readFileSync(join(root, 'heft-plugins', from, file), 'utf8');
    return plugins
      .map((plugin) => join('heft-plugins', plugin, file))
      .filter((path) => !existsSync(join(root, path)) || readFileSync(join(root, path), 'utf8') !== text)
      .map((path) => {
        writeFileSync(join(root, path), text);
        return path;
      });
  });
}

if (import.meta.main) {
  const changed = copySharedCode(join(import.meta.dirname, '..'), SHARED_CODE, process.argv[2] ?? '');
  console.log(changed.length > 0 ? `Changed ${changed.join(', ')}` : 'Every copy is the same already');
}
