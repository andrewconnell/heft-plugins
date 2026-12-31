import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import { AppCatalog } from './appCatalog.js';
import { getToken } from './signIn.js';
import { findDevelopmentBundle, readPackage } from './solutionPackage.js';
import { readTarget, type IAppCatalogDeployPluginOptions } from './target.js';

export type { IAppCatalogDeployPluginOptions } from './target.js';

export const PLUGIN_NAME: string = 'app-catalog-deploy-plugin';

// npm passes on what comes after "--" to the last command of the script.
const COMMAND: string = 'npm run build -- --deploy';

/** Waits for `work`, and adds to its error what the person must know. */
async function explain<T>(work: Promise<T>, message: (reason: string) => string): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw new Error(message(error instanceof Error ? error.message : String(error)));
  }
}

export default class AppCatalogDeployPlugin implements IHeftTaskPlugin<IAppCatalogDeployPluginOptions> {
  public apply(
    { hooks, logger, parameters }: IHeftTaskSession,
    heftConfiguration: HeftConfiguration,
    options: IAppCatalogDeployPluginOptions = {}
  ): void {
    const deploy = parameters.getFlagParameter('--deploy').value;
    const log = (line: string): void => logger.terminal.writeLine(line);
    let told = false;

    // Watch mode uses this hook too, because there is no runIncremental.
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      // A wrong option fails every build, and not only the one that deploys.
      const target = readTarget(options);

      if (!deploy) {
        if (!told) {
          log(
            target
              ? `Nothing deployed. To deploy to ${target.name}, run: ${COMMAND}`
              : 'Nothing to deploy to. Set the "siteUrl" option in config/heft.json.'
          );
        }
        told = true;
        return;
      }

      const notYet = (reason: string): string => `${reason} Nothing was uploaded.`;
      // The person asked to deploy, so a build that does not is a failure.
      if (parameters.watch) {
        throw new Error(notYet('--deploy does not work in watch mode, which would deploy again after each change.'));
      }
      if (!parameters.production) {
        throw new Error(notYet(`--deploy needs a production build. Run the whole build again, and not only this command with --production: ${COMMAND}.`));
      }
      if (!target) {
        throw new Error(notYet('--deploy needs the "siteUrl" option in config/heft.json: the site that has the app catalog.'));
      }

      const { name, content } = await explain(readPackage(heftConfiguration, logger), notYet);
      const bundle = await findDevelopmentBundle(heftConfiguration.buildFolderPath);
      if (bundle) {
        throw new Error(
          notYet(`${bundle} is from a development build, and SPFx put it in the package. Run the whole production build again: ${COMMAND}.`)
        );
      }
      log(`Deploying ${name} to ${target.name}`);
      const catalog = new AppCatalog(target, await explain(getToken(target.origin), notYet), log);
      await explain(catalog.check(), notYet);

      const id = await explain(
        catalog.upload(name, content),
        (reason) => `Could not upload ${name} to ${target.name}: ${reason} It was not deployed. Look in the app catalog for what is there now.`
      );
      await explain(
        catalog.deploy(id, options.skipFeatureDeployment ?? false),
        (reason) =>
          `Uploaded ${name} to ${target.name}, but could not deploy it: ${reason} The new package is in the app catalog, ` +
          'in place of an earlier one with this name. Run this again, or deploy or delete it in the app catalog.'
      );
      await explain(
        catalog.confirm(id),
        (reason) =>
          `Uploaded ${name} to ${target.name}. SharePoint accepted the deploy, but does not confirm it: ${reason} ` +
          'Look at the package in the app catalog. It is safe to run this again.'
      );
      log(`Deployed ${name} to ${target.name}`);
    });
  }
}
