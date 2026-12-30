/** Every finding, by its ID. The README explains each one. */
export const FINDING_IDS = [
  'spfx-version-mismatch',
  'unsupported-package-version',
  'unsupported-node-version',
  'sass-import',
  'sass-not-module',
  'bundled-external',
  'duplicate-package',
  'whole-lodash'
] as const;

export type FindingId = (typeof FINDING_IDS)[number];

export interface IFinding {
  id: FindingId;
  /** What is wrong, and where. */
  problem: string;
  fix: string;
}

const MAX_LISTED: number = 10;

/** `a, b and 3 more` */
export function list(items: string[]): string {
  const more = items.length - MAX_LISTED;
  return items.slice(0, MAX_LISTED).join(', ') + (more > 0 ? ` and ${more} more` : '');
}

/** The IDs in the "ignore" option. An unknown one fails the build. */
export function parseIgnore(ignore: string[]): Set<string> {
  const unknown = ignore.filter((id) => !(FINDING_IDS as readonly string[]).includes(id));
  if (unknown.length > 0) {
    throw new Error(
      `The "ignore" option has an unknown ID: ${unknown.map((id) => `"${id}"`).join(', ')}. ` +
        `Fix it in config/heft.json. The IDs are ${FINDING_IDS.join(', ')}.`
    );
  }
  return new Set(ignore);
}
