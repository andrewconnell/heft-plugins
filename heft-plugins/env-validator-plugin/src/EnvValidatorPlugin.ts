import { isUtf8 } from 'node:buffer';
import { appendFile, readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { parseEnv } from 'node:util';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import { readEnvSchema, type IEnvSchema } from './envSchema.js';
import { addToExample } from './example.js';

export const PLUGIN_NAME: string = 'env-validator-plugin';

const DEFAULT_SCHEMA_FILE: string = 'env.schema.json';
const DEFAULT_ENV_FILE: string = '.env';
const EXAMPLE_FILE: string = '.env.example';

/** Every option is described in the JSON schema, which Heft checks. */
export interface IEnvValidatorPluginOptions {
  schemaFile?: string;
  envFile?: string;
  writeExample?: boolean;
}

/** The text of each file, or undefined for one that does not exist. */
interface IInputs {
  schema: string | undefined;
  env: string | undefined;
}

/** Returns undefined for a file that does not exist. */
async function read(file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Throws when the text has another encoding, such as Latin-1 or UTF-16. */
function decode(bytes: Buffer): string {
  // UTF-16 without a mark is valid UTF-8, with zeros in it.
  if (isUtf8(bytes) && !bytes.includes(0)) return bytes.toString('utf-8');
  throw new Error('it is not UTF-8 text. Save it as UTF-8, or delete it to have it written again');
}

export default class EnvValidatorPlugin implements IHeftTaskPlugin<IEnvValidatorPluginOptions> {
  public apply(
    { hooks, logger }: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: IEnvValidatorPluginOptions = {}
  ): void {
    const { schemaFile = DEFAULT_SCHEMA_FILE, envFile = DEFAULT_ENV_FILE, writeExample = false } = options;
    const schemaPath = path.resolve(root, schemaFile);
    const envPath = path.resolve(root, envFile);
    const examplePath = path.join(root, EXAMPLE_FILE);

    const readInput = async (option: string, name: string, file: string): Promise<string | undefined> => {
      try {
        return (await read(file))?.toString('utf-8');
      } catch (error) {
        throw new Error(
          `Could not read ${name}: ${(error as Error).message}. Make it a file that the build can read, or change the "${option}" option in config/heft.json.`
        );
      }
    };
    const readInputs = async (): Promise<IInputs> => ({
      schema: await readInput('schemaFile', schemaFile, schemaPath),
      env: await readInput('envFile', envFile, envPath)
    });

    const updateExample = async ({ variables }: IEnvSchema): Promise<void> => {
      if (examplePath === envPath || examplePath === schemaPath) {
        const option = examplePath === envPath ? 'envFile' : 'schemaFile';
        throw new Error(
          `"writeExample" writes ${EXAMPLE_FILE}, which is also the "${option}" option. Change one of them in config/heft.json.`
        );
      }
      try {
        const bytes = await read(examplePath);
        const existing = bytes && decode(bytes);
        const { text, added } = addToExample(existing, variables);
        if (!text) return;
        // Only adds, so that what is in the file stays as it is.
        await appendFile(examplePath, text);
        logger.terminal.writeLine(existing === undefined ? `Wrote ${EXAMPLE_FILE}` : `Added to ${EXAMPLE_FILE}: ${added.join(', ')}`);
      } catch (error) {
        throw new Error(
          `Could not write ${EXAMPLE_FILE}: ${(error as Error).message}. Make it a file that the build can write, or remove the "writeExample" option in config/heft.json.`
        );
      }
    };

    /** Returns one message for each problem with a variable. */
    const check = async (inputs: IInputs): Promise<string[]> => {
      if (inputs.schema === undefined) {
        if (options.schemaFile !== undefined) {
          throw new Error(`The "schemaFile" option is "${schemaFile}", and ${schemaPath} does not exist. Fix the path in config/heft.json.`);
        }
        logger.terminal.writeLine(
          `Nothing to check: there is no ${schemaFile}. Create it, or set the "schemaFile" option in config/heft.json.`
        );
        return [];
      }

      let schema: IEnvSchema;
      try {
        schema = readEnvSchema(inputs.schema, envFile);
      } catch (error) {
        throw new Error(`${schemaFile} is not a schema that this plugin can use: ${(error as Error).message}`);
      }
      // Before the check, because a new developer needs it when that fails.
      if (writeExample) await updateExample(schema);

      const fromFile = inputs.env === undefined ? {} : parseEnv(inputs.env.replace(/^\uFEFF/, ''));
      // Read now and not in apply(), because an earlier task can set variables.
      const env: NodeJS.Dict<string> = { ...fromFile, ...process.env };
      const inEnvironment = new Set(Object.keys(process.env));
      for (const { name } of schema.variables) {
        // On Windows, only a lookup by name ignores upper and lower case.
        const value = process.env[name];
        if (value === undefined) continue;
        env[name] = value;
        inEnvironment.add(name);
      }
      const count = schema.variables.length === 1 ? '1 variable' : `${schema.variables.length} variables`;
      const source = inputs.env === undefined ? `the environment. There is no ${envFile}` : `the environment and ${envFile}`;
      logger.terminal.writeLine(`Checked ${count} with ${schemaFile}, from ${source}`);
      return schema.check(env, inEnvironment);
    };

    const report = (problems: string[]): void => {
      // An error fails the task.
      for (const problem of problems) logger.emitError(new Error(problem));
    };

    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      report(await check(await readInputs()));
    });

    // Heft uses this hook in watch mode, which is how `heft start` runs.
    // .env.example is not tracked, so writing it does not start a new run.
    let checked: IInputs | undefined;
    let last: string[] = [];
    hooks.runIncremental.tapPromise(PLUGIN_NAME, async ({ watchFs }) => {
      // stat() also tells Heft to watch for a file that does not exist.
      for (const file of [schemaPath, envPath]) await new Promise<void>((done) => watchFs.stat(file, () => done()));
      // Forget the last result until this run is done, so that the next run
      // checks again if this one throws.
      const before = checked;
      checked = undefined;
      const inputs = await readInputs();
      if (!before || inputs.schema !== before.schema || inputs.env !== before.env) last = await check(inputs);
      checked = inputs;
      report(last);
    });
  }
}
