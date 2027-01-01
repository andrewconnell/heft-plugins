import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import { Exceptions } from './exceptions.js';
import { isAllowed, parseAllowed } from './licenses.js';
import { findPackages, type IMissing, type IPackage } from './packages.js';
import { printable } from './printable.js';
import { writeReport, type Result } from './report.js';

export const PLUGIN_NAME: string = 'license-checker-plugin';

const DEFAULT_REPORT_FILE: string = 'temp/licenses.json';

// What npm, pnpm and Yarn write at the end of each install. To watch the
// packages themselves would start a check in the middle of an install.
const WATCHED: string[] = [
  'package.json',
  'node_modules/.package-lock.json',
  'node_modules/.modules.yaml',
  'node_modules/.yarn-integrity',
  'node_modules/.yarn-state.yml'
];

/** How many packages a message names. The report has all of them. */
const MOST: number = 5;

/** How much of a license's text a message shows. */
const MOST_TEXT: number = 100;

/** Every option is described in the JSON schema, which Heft checks. */
export interface ILicenseCheckerPluginOptions {
  allowed?: string[];
  exceptions?: string[];
  reportFile?: string;
}

function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups];
}

const describe = ({ name, version, neededBy }: IMissing & { version?: string }): string =>
  `${printable(name)}${version ? ` ${printable(version)}` : ''}${neededBy.length > 0 ? ` (needed by ${neededBy.map((item) => printable(item)).join(' > ')})` : ''}`;

const toException = ({ name, version }: IPackage): string => JSON.stringify(printable(version ? `${name}@${version}` : name, 500));

/** Such as `MIT (164), ISC (1), no license (1)`, with the most used first. */
const summarize = (packages: IPackage[]): string =>
  groupBy(packages, ({ license }) => license?.text ?? 'no license')
    .sort(([, a], [, b]) => b.length - a.length)
    .map(([license, items]) => `${printable(license, MOST_TEXT)} (${items.length})`)
    .join(', ');

/** One message for each license, and one for each package without one. */
function explain(packages: IPackage[], reportFile: string): string[] {
  const unnamed = packages
    .filter(({ license }) => !license)
    .map(
      (item) =>
        `${describe(item)} has no license in its package.json. Read the files in ${printable(item.folder, 500)}, and if you accept its license, add ${toException(item)} to "exceptions".`
    );
  const named = groupBy(
    packages.filter(({ license }) => license),
    ({ license }) => license!.text
  ).map(([license, items]) => {
    const more = items.length > MOST ? ` and ${items.length - MOST} more, which are in ${reportFile}` : '';
    return (
      `The license "${printable(license, MOST_TEXT)}" is not in "allowed": ${items.slice(0, MOST).map(describe).join(', ')}${more}. ` +
      `Add the license to "allowed", or a package to "exceptions", such as ${toException(items[0]!)}, or stop using what needs it.`
    );
  });
  return [...named, ...unnamed];
}

export default class LicenseCheckerPlugin implements IHeftTaskPlugin<ILicenseCheckerPluginOptions> {
  public apply(
    { hooks, logger }: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: ILicenseCheckerPluginOptions = {}
  ): void {
    const { exceptions: accepted = [], reportFile = DEFAULT_REPORT_FILE } = options;
    const allowed = options.allowed && parseAllowed(options.allowed);
    // Finds a wrong entry before the build starts.
    new Exceptions(accepted);

    /** Writes the report, and returns the errors that fail the build. */
    const check = async (): Promise<string[]> => {
      const { terminal } = logger;
      const { packages, missing, missingPeers } = findPackages(root);
      const exceptions = new Exceptions(accepted);
      const judge = ({ name, version, license }: IPackage): Result => {
        if (license && isAllowed(license.license, allowed!)) return 'allowed';
        return exceptions.has(name, version) ? 'exception' : 'not-allowed';
      };
      const judged = packages.map((item) => ({ item, result: allowed && judge(item) }));

      await writeReport(root, reportFile, {
        packages: judged.map(({ item: { name, version, license, neededBy }, result }) => ({
          name,
          version,
          license: license?.text ?? null,
          neededBy,
          ...(result && { result })
        })),
        missing: missing.map(({ name, neededBy }) => ({ name, neededBy }))
      });
      const count = packages.length === 1 ? '1 production package' : `${packages.length} production packages`;
      terminal.writeLine(`Found ${count}${packages.length > 0 ? `: ${summarize(packages)}` : ''}`);
      terminal.writeLine(`Wrote ${reportFile}`);
      if (missingPeers.length > 0) {
        terminal.writeLine(`These peer dependencies are not installed, so they are not in the report: ${missingPeers.map(describe).join(', ')}`);
      }

      const absent = missing
        .filter(({ name }) => !allowed || !exceptions.has(name))
        .map(
          (item) => `${item.problem ?? `${describe(item)} is not installed, so its license is not known`}. Install the packages again.`
        );
      if (!allowed) {
        for (const message of absent) terminal.writeWarningLine(message);
        if (accepted.length > 0) terminal.writeLine('The "exceptions" option does nothing, because "allowed" is not set.');
        return [];
      }

      const { unused } = exceptions;
      if (unused.length > 0) {
        terminal.writeLine(`No package needs these entries of "exceptions", so you can remove them: ${unused.join(', ')}`);
      }
      const problems = [...explain(judged.flatMap(({ item, result }) => (result === 'not-allowed' ? item : [])), reportFile), ...absent];
      if (problems.length === 0) {
        const excepted = judged.filter(({ result }) => result === 'exception').length;
        terminal.writeLine(`Every package is allowed${excepted > 0 ? `, ${excepted} of them by "exceptions"` : ''}`);
      }
      return problems;
    };

    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      for (const problem of await check()) logger.emitError(new Error(problem));
    });

    // Heft uses this hook in watch mode, which is how `heft start` runs. It
    // also runs when a task before this one does, so skip the work when no
    // file changed.
    let checked: string | undefined;
    let last: string[] = [];
    hooks.runIncremental.tapPromise(PLUGIN_NAME, async ({ watchGlobAsync }) => {
      // Heft says only once that a file changed. Forget the last result
      // until this run is done, so that the next run checks again if this
      // one throws.
      const before = checked;
      checked = undefined;
      const states = await watchGlobAsync(WATCHED, { cwd: root, absolute: true, dot: true });
      const files = [...states.keys()].sort().join('\n');
      if (files !== before || [...states.values()].some(({ changed }) => changed)) last = await check();
      checked = files;
      for (const problem of last) logger.emitError(new Error(problem));
    });
  }
}
