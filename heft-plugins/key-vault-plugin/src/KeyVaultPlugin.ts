import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import { setVariables, sortNames } from './environment.js';
import { loadSecrets } from './keyVault.js';
import { readOptions, type IKeyVaultPluginOptions } from './options.js';
import { getToken } from './signIn.js';

export type { IKeyVaultPluginOptions } from './options.js';

export const PLUGIN_NAME: string = 'key-vault-plugin';

export default class KeyVaultPlugin implements IHeftTaskPlugin<IKeyVaultPluginOptions> {
  public apply({ hooks, logger }: IHeftTaskSession, _configuration: HeftConfiguration, options: IKeyVaultPluginOptions = {}): void {
    const log = (line: string): void => logger.terminal.writeLine(line);

    const load = async (): Promise<boolean> => {
      const settings = readOptions(options);
      if (!settings) {
        log('Nothing to load. Set the "vaultUrl" and "secrets" options in config/heft.json.');
        return true;
      }
      const { vault, secrets } = settings;
      const { toLoad, kept } = sortNames([...secrets.keys()], options.overwrite ?? false);
      if (kept.length > 0) log(`Kept the value that is already set: ${kept.join(', ')}`);
      // Then nobody has to be signed in.
      if (toLoad.length === 0) return true;

      const token = await getToken(vault.signIn);
      const wanted = new Map(toLoad.map((name) => [name, secrets.get(name)!]));
      const { values, problems } = await loadSecrets(vault, wanted, token, log);
      // An error fails the task. Then no variable is set.
      for (const problem of problems) logger.emitError(new Error(problem));
      if (problems.length > 0) return false;
      setVariables(values);
      log(`Loaded from ${vault.origin}: ${toLoad.join(', ')}`);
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
