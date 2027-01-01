import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import { loadSettings } from './appConfiguration.js';
import { setVariables, sortNames } from './environment.js';
import { readOptions, type IAppConfigurationPluginOptions } from './options.js';
import { getToken } from './signIn.js';

export type { IAppConfigurationPluginOptions } from './options.js';

export const PLUGIN_NAME: string = 'app-configuration-plugin';

export default class AppConfigurationPlugin implements IHeftTaskPlugin<IAppConfigurationPluginOptions> {
  public apply({ hooks, logger }: IHeftTaskSession, _configuration: HeftConfiguration, options: IAppConfigurationPluginOptions = {}): void {
    const log = (line: string): void => logger.terminal.writeLine(line);

    const load = async (): Promise<boolean> => {
      const source = readOptions(options);
      if (!source) {
        log('Nothing to load. Set the "endpoint" and "settings" options in config/heft.json.');
        return true;
      }
      const { store, settings } = source;
      const { toLoad, kept } = sortNames([...settings.keys()], options.overwrite ?? false);
      if (kept.length > 0) log(`Kept the value that is already set: ${kept.join(', ')}`);
      // Then nobody has to be signed in.
      if (toLoad.length === 0) return true;

      const token = await getToken(store.signIn);
      const wanted = new Map(toLoad.map((name) => [name, settings.get(name)!]));
      const { values, problems } = await loadSettings(store, wanted, token, log);
      // An error fails the task. Then no variable is set.
      for (const problem of problems) logger.emitError(new Error(problem));
      if (problems.length > 0) return false;
      setVariables(values);
      log(`Loaded from ${store.origin}: ${toLoad.join(', ')}`);
      return true;
    };

    // Watch mode uses this hook in each round, because there is no
    // runIncremental. The options cannot change while it runs, so once is
    // enough. After a failure, the next round tries again.
    let isDone = false;
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (!isDone) isDone = await load();
    });
  }
}
