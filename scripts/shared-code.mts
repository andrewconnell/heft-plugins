import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Some plugins have the same source files, which must stay the same. See
// ADR 0026. A test compares them on every pull request. After a change to
// one of them, copy it to the other plugins:
//
//   node scripts/shared-code.mts <plugin folder that has the change>

/** The plugins that share each file, by path in the plugin's folder. */
export const SHARED_CODE: Record<string, string[]> = {
  'src/signIn.ts': ['key-vault-plugin', 'app-configuration-plugin', 'source-map-upload-plugin'],
  'src/azureRequest.ts': ['key-vault-plugin', 'app-configuration-plugin'],
  'src/environment.ts': ['key-vault-plugin', 'app-configuration-plugin'],
  'src/mapObjects.ts': ['source-map-upload-plugin', 'source-maps-plugin'],
  'src/mapObjects.spec.ts': ['source-map-upload-plugin', 'source-maps-plugin'],
  'src/noRealAzure.spec.util.ts': ['key-vault-plugin', 'app-configuration-plugin', 'source-map-upload-plugin'],
  'src/fakeAzure.spec.util.ts': ['key-vault-plugin', 'app-configuration-plugin'],
};

/**
 * Plugins that have a file with the same path and other content, and why.
 * A fix to the shared file does not reach these, so look at them too.
 */
export const OWN_VERSIONS: Record<string, Record<string, string>> = {
  'src/signIn.ts': {
    'app-catalog-deploy-plugin': 'signs in to SharePoint with the CLI for Microsoft 365, and not to Azure (ADR 0013)',
  },
  'src/azureRequest.ts': {
    'source-map-upload-plugin': 'sends HEAD and PUT with a file, and reads the error code from a header, where Azure Storage puts it',
  },
  'src/fakeAzure.spec.util.ts': {
    'source-map-upload-plugin': 'is a container that keeps the files it gets, and not a service that answers GET with JSON',
  },
};

/** Returns one message for each copy that differs, and each plugin that is in no list. */
export function checkSharedCode(
  root: string,
  shared: Record<string, string[]>,
  ownVersions: Record<string, Record<string, string>>
): string[] {
  const parent = join(root, 'heft-plugins');
  const plugins = readdirSync(parent).sort();
  const read = (plugin: string, file: string): string | undefined => {
    const path = join(parent, plugin, file);
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  };
  return Object.entries(shared).flatMap(([file, [first = '', ...others]]) => {
    const own = ownVersions[file] ?? {};
    const text = read(first, file);
    const problems = text === undefined ? [`heft-plugins/${first}/${file} is missing. SHARED_CODE in scripts/shared-code.mts lists it`] : [];
    for (const plugin of text === undefined ? [] : others) {
      if (read(plugin, file) === text) continue;
      problems.push(`${file} is not the same in ${first} and ${plugin}. Run "node scripts/shared-code.mts <plugin>" with the one that is right`);
    }
    for (const plugin of plugins) {
      if (read(plugin, file) === undefined || [first, ...others].includes(plugin) || Object.hasOwn(own, plugin)) continue;
      problems.push(
        `heft-plugins/${plugin}/${file} has the name of a shared file, and scripts/shared-code.mts does not list it. ` +
          `If it is the same as in ${first}, add '${plugin}' to '${file}' in SHARED_CODE. ` +
          `If it must differ, add '${plugin}': '<reason>' to '${file}' in OWN_VERSIONS`
      );
    }
    for (const [plugin, reason] of Object.entries(own)) {
      if ([first, ...others].includes(plugin)) problems.push(`${file}: ${plugin} is in SHARED_CODE and in OWN_VERSIONS. Remove one`);
      else if (read(plugin, file) === undefined) problems.push(`heft-plugins/${plugin}/${file} does not exist. Remove it from OWN_VERSIONS`);
      if (!reason.trim()) problems.push(`${file}: ${plugin} needs a reason in OWN_VERSIONS`);
    }
    return problems;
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
