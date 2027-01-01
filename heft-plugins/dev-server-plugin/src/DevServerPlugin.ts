import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import { asObject, findDevServer, movePort } from './movePort.js';
import { findPortProblem } from './portInUse.js';

export const PLUGIN_NAME: string = 'dev-server-plugin';

// The plugin that runs webpack in SPFx's rig, since SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';

export interface IOverlayOptions {
  errors?: boolean;
  warnings?: boolean;
  runtimeErrors?: boolean;
}

export interface IClientOptions {
  logging?: 'none' | 'error' | 'warn' | 'info' | 'log' | 'verbose';
  overlay?: boolean | IOverlayOptions;
  progress?: boolean;
  reconnect?: boolean | number;
  webSocketURL?: string;
}

/** Every option is described in the JSON schema, which Heft checks. */
export interface IDevServerPluginOptions {
  port?: number;
  client?: IClientOptions;
}

const INSTEAD: string = 'Remove the option from config/heft.json';

export default class DevServerPlugin implements IHeftTaskPlugin<IDevServerPluginOptions> {
  public apply(session: IHeftTaskSession, _configuration: HeftConfiguration, options: IDevServerPluginOptions = {}): void {
    const { hooks, logger } = session;
    const { terminal } = logger;
    const { port, client } = options;
    let what = `Nothing to do: this phase has no webpack task (${WEBPACK_PACKAGE}). Add this task to the phase that runs webpack.`;
    let isProblem = true;

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      isProblem = false;
      if (!webpack.parameters.isServeMode) {
        what = 'Nothing to do: this plugin changes only "heft start".';
        return;
      }
      if (port === undefined && client === undefined) {
        isProblem = true;
        what = 'Changed nothing: set the "port" or "client" option of heft-dev-server-plugin in config/heft.json.';
        return;
      }
      what = '';

      // These hooks run inside the webpack task. SPFx creates the dev server's
      // config at stage 0, and the project's own files change it at the end.
      webpack.hooks.onConfigure.tapPromise({ name: PLUGIN_NAME, stage: 1 }, async (config) => {
        const configs = Array.isArray(config) ? config : [config];
        const devServer = findDevServer(configs);
        if (!devServer) {
          return stop(
            'heft-dev-server-plugin found no dev server settings of SPFx to change. ' +
              'Check that config/heft.json still has the "configure-webpack-serve" task of Microsoft\'s rig.'
          );
        }
        if (port !== undefined) {
          const result = movePort(configs, devServer, port);
          if ('missing' in result) {
            return stop(
              `The "port" option of heft-dev-server-plugin does not work with this version of SPFx: ${result.missing} is not where it was in SPFx 1.22 to 1.24. ` +
                `${INSTEAD}, and set "port" in config/serve.json.`
            );
          }
          terminal.writeLine(
            `The dev server uses port ${port}${result.from === port ? '' : `, and not ${result.from} from config/serve.json`}.` +
              (typeof devServer.open === 'string' ? ` The page that opens is ${devServer.open}` : '')
          );
        }
        if (client) {
          devServer.client = { ...asObject(devServer.client), ...client };
          terminal.writeLine(`Changed client settings of the dev server: ${Object.keys(client).join(', ')}`);
        }
      });

      // After the project's own files changed the config. This only reads it.
      webpack.hooks.onAfterConfigure.tapPromise({ name: PLUGIN_NAME, stage: Number.MAX_SAFE_INTEGER }, async (config) => {
        const devServer = findDevServer(Array.isArray(config) ? config : [config]);
        const final = Number(devServer?.port);
        if (port !== undefined && final !== port) {
          return stop(
            `The "port" option of heft-dev-server-plugin is ${port}, and the project's own webpack changes set devServer.port to ${String(devServer?.port)}. ` +
              'The debug addresses would have the wrong port. Remove the port from config/spfx-customize-webpack.js or config/webpack-patch.json.'
          );
        }
        // Without a number, webpack looks for a free port.
        if (!Number.isInteger(final) || final < 1) return;
        const problem = await findPortProblem(typeof devServer?.host === 'string' ? devServer.host : undefined, final);
        if (!problem) return;
        const change = `set another "port" in the options of heft-dev-server-plugin in config/heft.json`;
        await stop(
          problem.reason === 'in use'
            ? `Port ${final} is in use on ${problem.address}. Stop the program that uses it, which can be another "heft start", or ${change}.`
            : `This user may not open port ${final} on ${problem.address}. Use a port above 1023: ${change}.`
        );
      });
    });

    /**
     * Ends Heft. An error that is only thrown here leaves `heft start` waiting
     * for a change to a file, with no dev server. Without this plugin, a port
     * that is in use ends Heft too, with the stack of an unhandled error.
     */
    async function stop(message: string): Promise<never> {
      terminal.writeErrorLine(message);
      // On Windows, text for a pipe is lost when the process ends before it is written.
      for (const stream of [process.stdout, process.stderr]) await new Promise<void>((resolve) => void stream.write('', () => resolve()));
      process.exit(1);
    }

    // Heft gives access before any task runs, or never. Watch mode uses
    // this hook too, because there is no runIncremental.
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (what) terminal[isProblem ? 'writeLine' : 'writeVerboseLine'](what);
      what = '';
    });
  }
}
