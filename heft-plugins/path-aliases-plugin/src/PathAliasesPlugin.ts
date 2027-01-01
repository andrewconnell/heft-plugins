import { createRequire } from 'node:module';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type * as TypeScript from 'typescript';
import AliasResolverPlugin from './AliasResolverPlugin.js';
import { DEFAULT_TSCONFIG, readAliases, type IAliases, type IPathAliasesPluginOptions } from './aliases.js';
import { writeAliasesFile } from './aliasesFile.js';

export const PLUGIN_NAME: string = 'path-aliases-plugin';

// The plugin that runs webpack in SPFx's rig, since SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';

const load = createRequire(import.meta.url);

export default class PathAliasesPlugin implements IHeftTaskPlugin<IPathAliasesPluginOptions> {
  public apply(session: IHeftTaskSession, configuration: HeftConfiguration, options: IPathAliasesPluginOptions = {}): void {
    const { hooks, logger } = session;
    const { buildFolderPath: root, rigPackageResolver } = configuration;
    const { tsconfig = DEFAULT_TSCONFIG } = options;
    let hasWebpack = false;

    // The task and webpack both need the aliases, in either order. They are
    // read once, and again only after an error, because TypeScript does not
    // read a changed tsconfig.json in watch mode either.
    let reading: Promise<IAliases> | undefined;
    const read = (): Promise<IAliases> =>
      (reading ??= (async () => {
        // the TypeScript of the project or its rig, which compiles the code
        const folder = await rigPackageResolver.resolvePackageAsync('typescript', logger.terminal);
        return readAliases(load(folder) as typeof TypeScript, root, options);
      })().catch((error: unknown) => {
        reading = undefined;
        throw error;
      }));

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      hasWebpack = true;
      webpack.hooks.onConfigure.tapPromise(PLUGIN_NAME, async (config) => {
        // An error that is thrown here fails the webpack task. This plugin's
        // own task gives the details.
        const found = await read().catch(() => {
          throw new Error(`The bundle has no aliases, because the task "${session.taskName}" failed. See its error.`);
        });
        if (found.aliases.length === 0) return;
        const plugin = new AliasResolverPlugin(root, found);
        // new arrays, because configs in a list can share one
        for (const one of Array.isArray(config) ? config : [config]) one.plugins = [...(one.plugins ?? []), plugin];
      });
    });

    // Watch mode uses this hook too, because there is no runIncremental.
    let done = false;
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (done) return;
      const { aliases, skipped } = await read();
      writeAliasesFile(root, aliases);
      const { terminal } = logger;
      if (aliases.length === 0) terminal.writeLine(`Nothing to do: ${tsconfig} has no "paths".`);
      else {
        const count = aliases.length === 1 ? '1 alias' : `${aliases.length} aliases`;
        terminal.writeLine(`Found ${count} in ${tsconfig}: ${aliases.map(({ name }) => name).join(', ')}`);
      }
      if (skipped.length > 0) terminal.writeLine(`Skipped, because it does not exist: ${skipped.join(', ')}`);
      if (!hasWebpack) {
        terminal.writeLine(
          `The bundle has no aliases: this phase has no webpack task (${WEBPACK_PACKAGE}). Add this task to the phase that runs webpack.`
        );
      }
      done = true;
    });
  }
}
