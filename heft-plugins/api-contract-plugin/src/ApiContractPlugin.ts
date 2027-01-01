import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import { compare, type IFinding, type Note } from './compare.js';
import { OpenApiFile } from './openApi.js';
import { addInput, toState, TypeReader, type Inputs, type TypeScript } from './typeReader.js';

export const PLUGIN_NAME: string = 'api-contract-plugin';

export interface IContract {
  openApiFile: string;
  schema: string;
  typeFile: string;
  type: string;
}

/** Every option is described in the JSON schema, which Heft checks. */
export interface IApiContractPluginOptions {
  contracts?: IContract[];
}

interface IProblems {
  errors: string[];
  warnings: string[];
}

const NOTES: Record<Note, string> = {
  optional: 'Optional in the API and required in the type, so the code can read undefined there',
  writeOnly: 'writeOnly in the API and required in the type, so in a response the code reads undefined there',
  onlyInType: 'Only in the type',
  narrower: 'The API does not list the values, and the type does',
  oneDirection: 'readOnly or writeOnly in the API, and not in the type',
  index: 'Read through the index signature of the type',
  moreFields: 'The API can send more fields than the type has, or leave these out',
  length: 'The API does not fix the length of the list, and the type does',
  order: 'The API can send these items in any order, and the type has one order',
  null: 'Can be null in the API. Not compared, because strictNullChecks is off in tsconfig.json',
  union: 'Compared with all parts of the union together'
};

function isFile(file: string): boolean {
  return statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
}

/** Loads the TypeScript that the project builds with. */
async function loadTypeScript(configuration: HeftConfiguration, { logger }: IHeftTaskSession): Promise<TypeScript> {
  // The same lookup as Heft's TypeScript task: first the project, then the
  // SPFx rig.
  const folder = await configuration.rigPackageResolver.resolvePackageAsync('typescript', logger.terminal);
  const typescript = createRequire(path.join(folder, 'package.json'))(folder) as TypeScript;
  if (typeof typescript.createProgram !== 'function') {
    throw new Error(
      `The project's TypeScript ${typescript.version ?? ''} has no API that this plugin can use. Use the TypeScript version that your SPFx version supports.`
    );
  }
  return typescript;
}

/** Compares every contract, and adds each file that it reads to `inputs`. */
function check(contracts: IContract[], typescript: TypeScript, root: string, inputs: Inputs, log: (line: string) => void): IProblems {
  const problems: IProblems = { errors: [], warnings: [] };
  const resolve = (file: string): string => path.resolve(root, file);
  for (const { openApiFile, typeFile } of contracts) for (const file of [openApiFile, typeFile]) addInput(inputs, resolve(file));

  const typeFiles = [...new Set(contracts.map(({ typeFile }) => resolve(typeFile)))].filter(isFile);
  const reader = new TypeReader(typescript, root, typeFiles, inputs);
  reader.checkSyntax();

  // Keeps an error too, so that each contract that uses the file has it.
  const files = new Map<string, () => OpenApiFile>();
  const open = (file: string): OpenApiFile => {
    let result = files.get(file);
    if (!result) {
      try {
        const api = new OpenApiFile(readFileSync(resolve(file), 'utf-8'), /\.json$/i.test(file));
        result = () => api;
      } catch (error) {
        result = () => {
          throw error;
        };
      }
      files.set(file, result);
    }
    return result();
  };

  for (const [position, contract] of contracts.entries()) {
    const { openApiFile, schema, typeFile, type } = contract;
    const pair = `${schema} in ${openApiFile}`;
    // For a contract that cannot be compared because of an option.
    const fail = (option: keyof IContract, reason: string): void => {
      problems.errors.push(
        `The "${option}" option of contracts[${position}] is "${contract[option]}", and ${reason}. Fix the file, or the option in config/heft.json.`
      );
    };
    for (const option of ['openApiFile', 'typeFile'] as const) {
      if (!isFile(resolve(contract[option]))) fail(option, `${resolve(contract[option])} is not a file`);
    }
    if (!isFile(resolve(openApiFile)) || !isFile(resolve(typeFile))) continue;

    let api: OpenApiFile;
    try {
      api = open(openApiFile);
    } catch (error) {
      // The YAML parser adds a drawing of the line
      fail('openApiFile', (error as Error).message.split('\n')[0].replace(/[.:]$/, ''));
      continue;
    }
    let node;
    try {
      node = api.getSchema(schema);
    } catch (error) {
      fail('schema', `in ${openApiFile}, ${(error as Error).message}`);
      continue;
    }
    let found;
    try {
      found = reader.findType(resolve(typeFile), type);
    } catch (error) {
      fail('type', `in ${typeFile}, ${(error as Error).message}`);
      continue;
    }

    let result;
    try {
      result = compare(api, node, reader, found.type);
    } catch (error) {
      problems.errors.push(`${pair} cannot be compared with ${type}: ${(error as Error).message}.`);
      continue;
    }
    const toMessage = ({ path: where, text, at }: IFinding): string => {
      const place = at ?? found.declaration;
      return `${place ? reader.locate(place) : typeFile} - ${type}${where}: ${text} (${pair})`;
    };
    for (const finding of result.errors) problems.errors.push(toMessage(finding));
    for (const finding of result.warnings) {
      // Otherwise a contract that compares nothing would pass.
      problems[finding.whole ? 'errors' : 'warnings'].push(toMessage({ ...finding, text: `not compared, because ${finding.text}` }));
    }
    const count = result.fieldCount === 1 ? '1 field' : `${result.fieldCount} fields`;
    log(`Compared ${type} in ${typeFile} with ${pair}: ${count}`);
    for (const [note, text] of Object.entries(NOTES)) {
      const paths = new Set(result.notes.filter((item) => item.note === note).map((item) => `${type}${item.path}`));
      if (paths.size > 0) log(`  ${text}: ${[...paths].join(', ')}`);
    }
  }
  return { errors: [...new Set(problems.errors)], warnings: [...new Set(problems.warnings)] };
}

export default class ApiContractPlugin implements IHeftTaskPlugin<IApiContractPluginOptions> {
  public apply(session: IHeftTaskSession, configuration: HeftConfiguration, options: IApiContractPluginOptions = {}): void {
    const { hooks, logger } = session;
    const { contracts = [] } = options;
    const root = configuration.buildFolderPath;

    if (contracts.length === 0) {
      // Watch mode uses this hook too when there is no runIncremental.
      let told = false;
      hooks.run.tapPromise(PLUGIN_NAME, async () => {
        if (!told) logger.terminal.writeLine('Nothing to check. Set the "contracts" option in config/heft.json.');
        told = true;
      });
      return;
    }

    const checkAll = async (inputs: Inputs): Promise<IProblems> =>
      check(contracts, await loadTypeScript(configuration, session), root, inputs, (line) => logger.terminal.writeLine(line));

    const report = ({ errors, warnings }: IProblems): void => {
      // An error fails the task. A warning does not.
      for (const message of errors) logger.emitError(new Error(message));
      for (const message of warnings) logger.emitWarning(new Error(message));
    };

    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      report(await checkAll(new Map()));
    });

    // Heft uses this hook in watch mode, which is how `heft start` runs.
    // It runs again when a watched file changes, and also when a task
    // before this one does, so skip the work when no file changed.
    let checked: Inputs | undefined;
    let last: IProblems = { errors: [], warnings: [] };
    hooks.runIncremental.tapPromise(PLUGIN_NAME, async ({ watchFs }) => {
      /** Tells Heft to watch the files, and says whether one changed. */
      const watch = async (inputs: Inputs): Promise<boolean> => {
        let changed = false;
        for (const [file, state] of inputs) {
          // stat() also tells Heft to watch for a file that does not exist.
          const now = await new Promise<string>((done) => watchFs.stat(file, (error, stats) => done(toState(error ? undefined : stats))));
          if (now !== state) changed = true;
        }
        return changed;
      };

      if (checked && !(await watch(checked))) {
        report(last);
        return;
      }
      // The types decide which files there are to watch. When one was saved
      // during the check, check again, because Heft can have missed that.
      let inputs: Inputs;
      let attempts = 0;
      do {
        inputs = new Map();
        attempts += 1;
        try {
          last = await checkAll(inputs);
        } catch (error) {
          last = { errors: [(error as Error).message], warnings: [] };
        }
      } while ((await watch(inputs)) && attempts < 3);
      checked = inputs;
      report(last);
    });
  }
}
