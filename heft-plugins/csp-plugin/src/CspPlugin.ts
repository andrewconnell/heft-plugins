import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import { readDeclared, type IDeclared } from './declared.js';
import { createReport } from './report.js';
import { needsOf, ScriptOriginsPlugin, type Origins } from './ScriptOriginsPlugin.js';
import { originOf } from './scriptUrls.js';

export const PLUGIN_NAME: string = 'csp-plugin';

// The plugin that runs webpack in SPFx's rig, since SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';

/** Every option is described in the JSON schema, which Heft checks. */
export interface ICspPluginOptions {
  declared?: string[];
}

/** Where the solution's own bundles come from, when that is not SharePoint. */
interface ICdn {
  origin?: string;
  notes: string[];
}

/** Reads a file in `config`, which can have comments and commas that JSON does not allow. */
async function readConfig(root: string, name: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path.join(root, 'config', name), 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const json = text
    .replace(/^\uFEFF/, '')
    .replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, '$1')
    .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, '$1');
  return JSON.parse(json) as unknown;
}

async function readCdn(root: string): Promise<ICdn> {
  const read = async (name: string): Promise<Record<string, unknown> | undefined> => {
    try {
      return (await readConfig(root, name)) as Record<string, unknown> | undefined;
    } catch (error) {
      throw new Error(`Could not read config/${name}, to find out where the bundles are loaded from: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const solution = (await read('package-solution.json'))?.['solution'] as { includeClientSideAssets?: unknown } | undefined;
  // SharePoint serves the bundles, and does not use cdnBasePath.
  if (solution?.includeClientSideAssets) return { notes: [] };
  const address = (await read('write-manifests.json'))?.['cdnBasePath'];
  const origin = typeof address === 'string' ? originOf(address) : undefined;
  if (typeof address !== 'string' || !origin) return { notes: [] };
  const hasOpenPath = /^(?:https?:)?\/\/[^/]+\/.*[^/]$/i.test(address);
  return {
    origin,
    notes: hasOpenPath
      ? ['Add a slash to the end of "cdnBasePath" in config/write-manifests.json. SharePoint adds the address as it is, and without the slash it does not allow the files in that folder.']
      : []
  };
}

export default class CspPlugin implements IHeftTaskPlugin<ICspPluginOptions> {
  public apply(session: IHeftTaskSession, { buildFolderPath: root }: HeftConfiguration, options: ICspPluginOptions = {}): void {
    const { hooks, logger } = session;
    const writeLine = (text: string): void => void logger.terminal.writeLine(text);
    let hasWebpack = false;
    let declared: IDeclared[] | undefined;
    let mistake: unknown;
    try {
      declared = options.declared?.map(readDeclared);
    } catch (error) {
      mistake = error;
    }

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      hasWebpack = true;
      if (mistake) return;

      // An error that is thrown here fails the webpack task.
      webpack.hooks.onConfigure.tapPromise(PLUGIN_NAME, async (config) => {
        const configs = Array.isArray(config) ? config : [config];
        const cdn = await readCdn(root);
        // Every config in a list has its own bundles. An entry of the option
        // is unused only when none of them needs it.
        const results = new Map<number, Origins>();
        configs.forEach((item, index) => {
          let written = '';
          const plugin = new ScriptOriginsPlugin({
            root,
            writeLine,
            report: ({ origins, unread }) => {
              if (cdn.origin) needsOf(origins, cdn.origin).settings.add('"cdnBasePath" in config/write-manifests.json');
              results.set(index, origins);
              const all = results.size === configs.length ? [...results.values()].flatMap((result) => [...result.keys()]) : undefined;
              const { lines, errors } = createReport({ origins, unread, notes: cdn.notes, declared, all });
              // In watch mode, only what is new.
              if (lines.join('\n') !== written) lines.forEach(writeLine);
              written = lines.join('\n');
              return errors;
            }
          });
          // A new list, because configs can share one.
          item.plugins = [...(item.plugins ?? []), plugin];
        });
      });
    });

    // Heft gives access before any task runs, or never. Watch mode uses
    // this hook too, because there is no runIncremental.
    let told = false;
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (mistake) throw mistake;
      if (!hasWebpack && !told) {
        writeLine(`Nothing to check: this phase has no webpack task (${WEBPACK_PACKAGE}). Add this task to the phase that runs webpack.`);
      }
      told = true;
    });
  }
}
