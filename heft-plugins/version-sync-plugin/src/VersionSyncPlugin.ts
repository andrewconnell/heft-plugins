import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import { findTag } from './gitTag.js';
import { forgetPackageJson } from './heftCache.js';
import { findString, readText, replaceString, type IJsonString } from './jsonFile.js';
import { parseVersion, solutionCore, toSolutionVersion, type IVersion } from './versions.js';

export const PLUGIN_NAME: string = 'version-sync-plugin';

const PACKAGE: string = 'package.json';
// SPFx reads no other file.
const SOLUTION: string = 'config/package-solution.json';

/** What SPFx's generator writes in a new project. */
const GENERATED_PACKAGE_VERSION: string = '0.0.1';
const GENERATED_SOLUTION_VERSION: string = '1.0.0.0';

/** Every option is described in the JSON schema, which Heft checks. */
export interface IVersionSyncPluginOptions {
  fix?: boolean;
  source?: 'package.json' | 'git-tag';
}

/** The text of each file, or undefined for one that does not exist. */
interface IInputs {
  package: string | undefined;
  solution: string | undefined;
}

interface IResult {
  errors: string[];
  warnings: string[];
}

/** A version that is not the right one. */
interface IDifference {
  file: string;
  name: string;
  text: string;
  found: IJsonString;
  wanted: string;
}

export default class VersionSyncPlugin implements IHeftTaskPlugin<IVersionSyncPluginOptions> {
  public apply(
    { hooks, logger }: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: IVersionSyncPluginOptions = {}
  ): void {
    const { fix = false, source = 'package.json' } = options;

    const read = async (file: string): Promise<string | undefined> => {
      try {
        return await readText(path.join(root, file));
      } catch (error) {
        throw new Error(`Could not read ${file}: ${(error as Error).message}. Make it a UTF-8 file that the build can read.`);
      }
    };
    const readInputs = async (): Promise<IInputs> => ({ package: await read(PACKAGE), solution: await read(SOLUTION) });

    const find = (file: string, text: string, keys: string[]): IJsonString | undefined => {
      try {
        return findString(text, keys);
      } catch (error) {
        throw new Error(`Could not read ${file}: ${(error as Error).message}. Fix the file.`);
      }
    };

    const write = async ({ file, name, text, found, wanted }: IDifference): Promise<string> => {
      try {
        const changed = await replaceString(path.join(root, file), text, found, wanted);
        logger.terminal.writeLine(`Changed "${name}" in ${file} from ${found.value} to ${wanted}`);
        return changed;
      } catch (error) {
        throw new Error(
          `Could not write ${file}: ${(error as Error).message}. Make it a file that the build can write, or remove the "fix" option in config/heft.json.`
        );
      }
    };

    const reloadPackageJson = (): void => {
      try {
        forgetPackageJson();
      } catch (error) {
        throw new Error(
          `Changed ${PACKAGE}, and this build still has the old version: ${(error as Error).message}. Run the build again.`
        );
      }
    };

    /** Compares the versions, and with "fix" changes `inputs` and the files. */
    const check = async (inputs: IInputs): Promise<IResult> => {
      if (inputs.solution === undefined) {
        logger.terminal.writeLine(`Nothing to check: there is no ${SOLUTION}.`);
        return { errors: [], warnings: [] };
      }
      const packageText = inputs.package ?? '';
      const packageVersion = find(PACKAGE, packageText, ['version']);
      const solutionVersion = find(SOLUTION, inputs.solution, ['solution', 'version']);
      if (!packageVersion) throw new Error(`${PACKAGE} has no "version". Add one, such as "1.0.0".`);

      const inPackage = parseVersion(packageVersion.value);
      let right: IVersion;
      let rightText: string;
      let from: string;
      if (source === 'git-tag') {
        try {
          const tag = await findTag(root, find(PACKAGE, packageText, ['name'])?.value ?? '');
          right = tag.version;
          rightText = tag.full;
          from = `the Git tag ${tag.name}`;
        } catch (error) {
          throw new Error(`The "source" option is "git-tag", and the version could not be read: ${(error as Error).message}.`);
        }
      } else {
        if (!inPackage) {
          throw new Error(`"version" in ${PACKAGE} is "${packageVersion.value}", which is not a version such as 1.2.3. Change it.`);
        }
        right = inPackage;
        rightText = packageVersion.value;
        from = PACKAGE;
      }

      const wantedSolution = toSolutionVersion(right);
      if (!solutionVersion) {
        throw new Error(`${SOLUTION} has no "version" in "solution". Add "version": "${wantedSolution}" there. The "fix" option does not add it.`);
      }

      const differences: IDifference[] = [];
      if (inPackage?.text !== right.text) {
        differences.push({ file: PACKAGE, name: 'version', text: packageText, found: packageVersion, wanted: rightText });
      }
      if (solutionCore(solutionVersion.value) !== right.core) {
        differences.push({ file: SOLUTION, name: 'solution.version', text: inputs.solution, found: solutionVersion, wanted: wantedSolution });
      }

      if (differences.length === 0) {
        const tag = source === 'git-tag' ? `, and ${from}` : '';
        logger.terminal.writeLine(`The versions match: ${packageVersion.value} in ${PACKAGE}, ${solutionVersion.value} in ${SOLUTION}${tag}`);
        return { errors: [], warnings: [] };
      }

      if (fix) {
        for (const difference of differences) {
          const changed = await write(difference);
          if (difference.file === SOLUTION) {
            inputs.solution = changed;
          } else {
            inputs.package = changed;
            reloadPackageJson();
          }
        }
        return { errors: [], warnings: [] };
      }

      if (
        source === 'package.json' &&
        packageVersion.value === GENERATED_PACKAGE_VERSION &&
        solutionVersion.value === GENERATED_SOLUTION_VERSION
      ) {
        return {
          errors: [],
          warnings: [
            `The versions are those of a new SPFx project, and they differ: ${GENERATED_PACKAGE_VERSION} in ${PACKAGE}, and ${GENERATED_SOLUTION_VERSION} in ${SOLUTION}. ` +
              `To make them equal, set "version" in ${PACKAGE} to "1.0.0". Any other difference fails the build.`
          ]
        };
      }

      return {
        errors: differences.map(
          ({ file, name, found, wanted }) =>
            `"${name}" in ${file} is "${found.value}", and the version in ${from} is ${rightText}. ` +
            `Set "${name}" to "${wanted}", ${source === 'git-tag' ? 'create the tag for the new version' : `correct ${from}`}, or set the "fix" option in config/heft.json to true.`
        ),
        warnings: []
      };
    };

    const report = ({ errors, warnings }: IResult): void => {
      for (const warning of warnings) logger.emitWarning(new Error(warning));
      // An error fails the task.
      for (const error of errors) logger.emitError(new Error(error));
    };

    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      report(await check(await readInputs()));
    });

    // Heft uses this hook in watch mode, which is how `heft start` runs.
    let checked: IInputs | undefined;
    let last: IResult | undefined;
    hooks.runIncremental.tapPromise(PLUGIN_NAME, async ({ watchFs }) => {
      // stat() also tells Heft to watch for a file that does not exist.
      for (const file of [PACKAGE, SOLUTION]) await new Promise<void>((done) => watchFs.stat(path.join(root, file), () => done()));
      const inputs = await readInputs();
      // What "fix" wrote starts a new run. It has the text in `checked`, so
      // that run does nothing.
      if (!last || inputs.package !== checked?.package || inputs.solution !== checked?.solution) {
        // Forget the last result until this run is done, so that the next
        // run checks again if this one throws.
        last = undefined;
        last = await check(inputs);
        checked = inputs;
      }
      report(last);
    });
  }
}
