/** A version as npm and Git tags have it, such as `1.2.3-beta.1+5`. */
export interface IVersion {
  /** Without build metadata, which does not count in a comparison. */
  text: string;
  /** Major, minor and patch. */
  core: string;
  prerelease: string[];
}

const NUMBER: string = '(?:0|[1-9]\\d*)';
const IDENTIFIERS: string = '[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*';
const VERSION: RegExp = new RegExp(`^((${NUMBER}\\.${NUMBER}\\.${NUMBER})(?:-(${IDENTIFIERS}))?)(?:\\+${IDENTIFIERS})?$`);
const SOLUTION_VERSION: RegExp = /^0*(\d+)\.0*(\d+)\.0*(\d+)\.\d+$/;

/** Returns undefined for text that is not a semantic version. */
export function parseVersion(version: string): IVersion | undefined {
  const match = VERSION.exec(version);
  if (!match) return undefined;
  const [, text = '', core = '', prerelease] = match;
  return { text, core, prerelease: prerelease?.split('.') ?? [] };
}

/**
 * The first three numbers of a `solution.version`, or undefined when it is
 * not four numbers. The fourth has no counterpart in `package.json`.
 */
export function solutionCore(version: string): string | undefined {
  return SOLUTION_VERSION.exec(version)?.slice(1).join('.');
}

/** What `solution.version` becomes. It cannot hold a prerelease. */
export function toSolutionVersion({ core }: IVersion): string {
  return `${core}.0`;
}

/** Compares as numbers of any length, without leading zeros. */
function compareNumbers(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

function compareIdentifiers(a: string, b: string): number {
  const [aIsNumber, bIsNumber] = [/^\d+$/.test(a), /^\d+$/.test(b)];
  if (aIsNumber && bIsNumber) return compareNumbers(a, b);
  if (aIsNumber !== bIsNumber) return aIsNumber ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Whether the change lowers a version. Nothing is lower than text that is not one. */
export function isLower(version: IVersion, than: IVersion | undefined): boolean {
  return than !== undefined && compareVersions(version, than) < 0;
}

/** The order of semantic versions: negative when `a` is the lower one. */
export function compareVersions(a: IVersion, b: IVersion): number {
  const [aCore, bCore] = [a.core.split('.'), b.core.split('.')];
  for (let index = 0; index < 3; index++) {
    const order = compareNumbers(aCore[index]!, bCore[index]!);
    if (order !== 0) return order;
  }
  // A version without a prerelease is higher than one with.
  if (a.prerelease.length === 0 || b.prerelease.length === 0) return b.prerelease.length - a.prerelease.length;
  for (const [index, identifier] of a.prerelease.entries()) {
    const other = b.prerelease[index];
    if (other === undefined) return 1;
    const order = compareIdentifiers(identifier, other);
    if (order !== 0) return order;
  }
  return a.prerelease.length - b.prerelease.length;
}
