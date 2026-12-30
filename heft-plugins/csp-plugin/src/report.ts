import { readDeclared, type IDeclared } from './declared.js';
import type { INeeds, Origins } from './ScriptOriginsPlugin.js';

const MOST_FILES: number = 5;

// Microsoft's own origins, in the policy that its documentation shows as an
// example (December 2026):
// https://learn.microsoft.com/sharepoint/dev/spfx/content-securty-policy-trusted-script-sources
// It is not a promise, so the report says to check. Two entries for parts
// of www.bing.com are left out, because they do not allow all of it.
const MICROSOFT: IDeclared[] = [
  '*.cdn.office.net',
  '*.fluidpreview.office.net',
  '*.onecdn.static.microsoft',
  'https://ajax.aspnetcdn.com',
  'https://amcdn.msftauth.net',
  'https://by2.uservoice.com',
  'https://contentstorage.osi.office.net',
  'https://df.loki.delve.office.com',
  'https://fabriciss.azureedge.net',
  'https://js.monitor.azure.com',
  'https://lpcres.delve.office.com',
  'https://public-cdn.sharepointonline.com',
  'https://r4.res.office365.com',
  'https://res.delve.office.com',
  'https://swx.cdn.skype.com',
  'https://teams.microsoft.com',
  'https://webshell.suite.office.com',
  'https://webshell.suite.officeppe.com',
  'https://widget.uservoice.com'
].map(readDeclared);

export interface IReportInput {
  origins: Origins;
  /** Files whose code could not be read. */
  unread: string[];
  /** More that a person must do. */
  notes: string[];
  declared: IDeclared[] | undefined;
  /** The origins of every config, when all of them are known. */
  all: string[] | undefined;
}

function list(names: Iterable<string>): string {
  const sorted = [...new Set(names)].sort();
  const more = sorted.length - MOST_FILES;
  return more > 0 ? `${sorted.slice(0, MOST_FILES).join(', ')} and ${more} more` : sorted.join(', ');
}

/** What is needed for one origin, one line for each way to get it allowed. */
function describe(origin: string, { settings, files }: INeeds): string[] {
  if (origin.startsWith('http:')) {
    return [`Change the address to https. Browsers block http scripts on SharePoint's https pages: ${list([...settings, ...files])}`];
  }
  const lines: string[] = [];
  if (settings.size > 0) lines.push(`SharePoint adds it when the solution is installed: ${list(settings)}`);
  if (files.size > 0) {
    const isMicrosofts = MICROSOFT.some((entry) => entry.covers(origin));
    const task = isMicrosofts
      ? 'SharePoint Online allows it by default, according to Microsoft. Check that in your tenant'
      : 'Add it to "Trusted script sources" in the SharePoint admin center';
    lines.push(`${task}: ${list(files)}`);
  }
  return lines;
}

export function createReport({ origins, unread, notes, declared, all }: IReportInput): { lines: string[]; errors: string[] } {
  const sorted = [...origins].sort(([a], [b]) => (a < b ? -1 : 1));
  const count = `${sorted.length || 'no'} script origin${sorted.length === 1 ? '' : 's'}`;
  const lines = [`Found ${count} in the bundles. Addresses that are put together at run time, or passed through a function, an object or a package's own loader, can be missing.`];
  for (const [origin, needs] of sorted) lines.push(`  ${origin}`, ...describe(origin, needs).map((line) => `    ${line}`));
  lines.push(...notes);
  if (unread.length > 0) lines.push(`Could not read the code of ${list(unread)}. Look for scripts in it yourself.`);

  const unused = all && declared?.filter((entry) => !all.some((origin) => entry.covers(origin)));
  if (unused?.length) {
    lines.push(`In the "declared" option, and not found in the bundles: ${list(unused.map(({ text }) => text))}. Remove what the solution does not load at run time.`);
  }

  const errors = sorted
    .filter(([origin]) => declared && !declared.some((entry) => entry.covers(origin)))
    .map(([origin, { settings, files }]) => {
      const sources = list([...settings, ...files]);
      return `The bundles load scripts from ${origin}, which is not in the "declared" option: ${sources}. If that is right, add it to "declared" in config/heft.json. If not, remove what loads it.`;
    });
  return { lines, errors };
}
