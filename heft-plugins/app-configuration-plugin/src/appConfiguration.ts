import { getJson, RefusedError } from './azureRequest.js';
import { findProblem } from './environment.js';
import type { IStore } from './options.js';

// https://learn.microsoft.com/azure/azure-app-configuration/rest-api-key-value#get-key-value
const API_VERSION: string = '2024-09-01';
const ACCEPT: string = 'application/vnd.microsoft.appconfig.kv+json, application/json, application/problem+json';

/**
 * What App Configuration's codes for HTTP 403 mean, when it is about the
 * whole store. Any other 403 is about the role.
 * https://learn.microsoft.com/azure/azure-app-configuration/network-access-errors
 */
const CLOSED: Record<string, string> = {
  'https://azconfig.io/errors/ip-address-rejected':
    'The store does not allow public network access. Run the build in a network that can reach it, through a private endpoint.',
  'https://azconfig.io/errors/nsp-rejected':
    'The network security perimeter of the store does not let this computer in. Add an access rule for it, or run the build inside the perimeter.'
};
const NO_RIGHTS: string =
  'The account that is signed in may not read it. It needs the role "App Configuration Data Reader" on the store. ' +
  'Owner or Contributor is not enough. A new role can take up to 15 minutes to work.';

/** A problem with one setting. The others can still be fine. */
class SettingError extends Error {}

/** The values by variable. `problems` has one safe message for each failure. */
export interface ILoaded {
  values: Map<string, string>;
  problems: string[];
}

/** Returns what to do about a setting whose value only points to something else. */
function findReference(contentType: unknown): string | undefined {
  if (typeof contentType !== 'string') return undefined;
  const [type] = contentType.toLowerCase().split(';');
  switch (type.trim()) {
    case 'application/vnd.microsoft.appconfig.keyvaultref+json':
      return (
        'is a reference to a secret in Azure Key Vault, and this plugin does not read secrets. Take it out of the "settings" option in ' +
        'config/heft.json, and load the secret with @andrewconnell/heft-key-vault-plugin.'
      );
    case 'application/vnd.microsoft.appconfig.ff+json':
      return 'is a feature flag, which has no value for a variable. Take it out of the "settings" option in config/heft.json.';
    case 'application/json':
      // Other profiles are normal settings.
      if (!contentType.toLowerCase().includes('/mime-profiles/snapshot-ref')) return undefined;
      return 'is a reference to a snapshot, which has no value for a variable. Take it out of the "settings" option in config/heft.json.';
    default:
      return undefined;
  }
}

/** Reads each setting. `settings` has a key for each variable. */
export async function loadSettings(
  { origin, label }: IStore,
  settings: ReadonlyMap<string, string>,
  token: string,
  log: (line: string) => void
): Promise<ILoaded> {
  const labelText = label === undefined ? 'no label' : `label "${label}"`;
  // Without this parameter, the store looks for a setting that has no label.
  const labelQuery = label === undefined ? '' : `&label=${encodeURIComponent(label)}`;
  const read = async (key: string, variable: string): Promise<string> => {
    // A key can have "/", ":", "?" or "%", which are all part of its name.
    const url = new URL(`/kv/${encodeURIComponent(key)}?api-version=${API_VERSION}${labelQuery}`, origin);
    const name = `the setting "${key}" (${labelText}) for ${variable}`;
    let answer: Record<string, unknown>;
    try {
      answer = await getJson(url, token, log, ACCEPT);
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      const { status, what, codes } = error;
      if (status === 401) {
        // The store does not say which tenant it belongs to.
        throw new Error(
          `${origin} did not accept the sign-in (${what}). Sign in to the tenant of the store, with "az login --tenant <tenant>" on your computer.`
        );
      }
      if (status === 403) {
        const closed = codes.find((code) => Object.hasOwn(CLOSED, code));
        if (closed) throw new Error(`Could not read from ${origin} (${what}). ${CLOSED[closed]}`);
        throw new SettingError(`Could not read ${name} from ${origin} (${what}). ${NO_RIGHTS}`);
      }
      if (status === 404) {
        const hint =
          label === undefined
            ? 'If it has a label in the store, set the "label" option.'
            : 'The same key without a label, or with another one, is a different setting.';
        throw new SettingError(
          `${origin} does not have ${name} (${what}). Create it, or correct the "settings" or "label" option in config/heft.json. ${hint}`
        );
      }
      // Any other 4xx can be about this setting only. Not a busy store.
      if (status >= 400 && status < 500 && status !== 429) throw new SettingError(`Could not read ${name} from ${origin} (${what}).`);
      throw error;
    }
    const reference = findReference(answer.content_type);
    if (reference) throw new SettingError(`In ${origin}, ${name} ${reference}`);
    const problem = findProblem(answer.value);
    if (problem) throw new SettingError(`In ${origin}, ${name} ${problem}. Give it a value that the build can use.`);
    return answer.value as string;
  };

  const values = new Map<string, string>();
  const problems: string[] = [];
  // One after another, so that a failure of the sign-in or the whole store
  // is asked for and reported once, after what was found before it.
  for (const [variable, key] of settings) {
    try {
      values.set(variable, await read(key, variable));
    } catch (error) {
      problems.push((error as Error).message);
      if (!(error instanceof SettingError)) break;
    }
  }
  return { values, problems };
}
