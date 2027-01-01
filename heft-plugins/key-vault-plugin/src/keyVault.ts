import { getJson, RefusedError } from './azureRequest.js';
import { findProblem } from './environment.js';
import type { IVault } from './options.js';

// https://learn.microsoft.com/rest/api/keyvault/secrets/get-secret/get-secret
const API_VERSION: string = '7.6';

/** What Key Vault's codes for HTTP 403 mean, when it is about the whole vault. */
const CLOSED: Record<string, string> = {
  ForbiddenByFirewall: 'The firewall of the vault does not let this computer in. Allow its address in the network settings of the vault.',
  ForbiddenByConnection: 'The vault allows only private connections. Run the build in a network that can reach it.'
};
const NO_RIGHTS: string =
  'The account that is signed in may not read it. It needs the role "Key Vault Secrets User" on the vault, or an access policy with the ' +
  'secret permission "Get" if the vault uses those. A new role can take some minutes to work.';

/** A problem with one secret. The others can still be fine. */
class SecretError extends Error {}

/** The values by variable. `problems` has one safe message for each failure. */
export interface ILoaded {
  values: Map<string, string>;
  problems: string[];
}

/** Reads the newest version of each secret. `secrets` has a name for each variable. */
export async function loadSecrets(
  { origin }: IVault,
  secrets: ReadonlyMap<string, string>,
  token: string,
  log: (line: string) => void
): Promise<ILoaded> {
  const read = async (secret: string, variable: string): Promise<string> => {
    const url = new URL(`/secrets/${encodeURIComponent(secret)}`, origin);
    url.searchParams.set('api-version', API_VERSION);
    const name = `the secret "${secret}" for ${variable}`;
    let value: unknown;
    try {
      ({ value } = await getJson(url, token, log));
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      const { status, what, codes, tenant } = error;
      if (status === 401) {
        throw new Error(
          `${origin} did not accept the sign-in (${what}). ` +
            (tenant
              ? `The vault belongs to the tenant ${tenant}. Sign in to that one, with "az login --tenant ${tenant}" on your computer.`
              : 'Sign in again with "az login", to the tenant of the vault.')
        );
      }
      if (status === 403) {
        const closed = codes.find((code) => Object.hasOwn(CLOSED, code));
        if (closed) throw new Error(`Could not read from ${origin} (${what}). ${CLOSED[closed]}`);
        const reason = codes.includes('SecretDisabled') ? 'The secret is disabled. Enable it in the vault.' : NO_RIGHTS;
        throw new SecretError(`Could not read ${name} from ${origin} (${what}). ${reason}`);
      }
      if (status === 404) {
        throw new SecretError(`${origin} does not have ${name} (${what}). Create it, or correct its name in the "secrets" option in config/heft.json.`);
      }
      // Any other 4xx can be about this secret only. Not a busy vault.
      if (status >= 400 && status < 500 && status !== 429) throw new SecretError(`Could not read ${name} from ${origin} (${what}).`);
      throw error;
    }
    const problem = findProblem(value);
    if (problem) throw new SecretError(`In ${origin}, ${name} ${problem}. Give it a value that the build can use.`);
    return value as string;
  };

  const values = new Map<string, string>();
  const problems: string[] = [];
  // One after another, so that a failure of the sign-in or the whole vault
  // is asked for and reported once, after what was found before it.
  for (const [variable, secret] of secrets) {
    try {
      values.set(variable, await read(secret, variable));
    } catch (error) {
      problems.push((error as Error).message);
      if (!(error instanceof SecretError)) break;
    }
  }
  return { values, problems };
}
