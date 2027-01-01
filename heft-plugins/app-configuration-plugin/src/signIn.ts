// Signing in belongs to Azure Identity, which finds the sign-in that the
// computer or the build server already has. Its errors are never passed on:
// they can quote what a command or a server answered, which can be a token.

/** In milliseconds. */
const TIMEOUT: number = 60_000;
/** What an Authorization header can hold. */
const TOKEN: RegExp = /^[\w.~+/-]+=*$/;

/** What a token is for. Both addresses are the plugin's own, never an option. */
export interface ISignIn {
  /** Such as https://vault.azure.net/.default. */
  scope: string;
  /** Microsoft Entra in the cloud of the resource. */
  authorityHost: string;
}

/** Microsoft Entra's error numbers, which are safe to show and can be looked up. */
function findCodes(error: unknown): string[] {
  const { message, errors } = (error ?? {}) as { message?: unknown; errors?: unknown };
  const own = String(message ?? '').match(/\bAADSTS\d{1,10}\b/g) ?? [];
  const inner = Array.isArray(errors) ? errors.flatMap(findCodes) : [];
  return [...new Set([...own, ...inner])];
}

/** Azure Identity found nothing to sign in with, as opposed to a sign-in that failed. */
function isUnavailable(error: unknown): boolean {
  const { name } = (error ?? {}) as { name?: unknown };
  return name === 'AggregateAuthenticationError' || name === 'CredentialUnavailableError';
}

export async function getToken({ scope, authorityHost }: ISignIn): Promise<string> {
  // Only now, so that a build that needs no token does not load it.
  const { DefaultAzureCredential } = await import('@azure/identity');

  let credential: InstanceType<typeof DefaultAzureCredential>;
  try {
    credential = new DefaultAzureCredential({ authorityHost, processTimeoutInMs: TIMEOUT });
  } catch {
    throw new Error(
      'Could not sign in to Azure: the AZURE_TOKEN_CREDENTIALS variable has a value that Azure Identity does not know. ' +
        'Remove it, or set it to "dev", "prod" or the name of a credential, such as "AzureCliCredential".'
    );
  }

  const signal = AbortSignal.timeout(TIMEOUT);
  let token: unknown;
  try {
    ({ token } = await credential.getToken(scope, { abortSignal: signal }));
  } catch (error) {
    const codes = findCodes(error);
    const reason = codes.length > 0 ? ` (${codes.join(', ')})` : '';
    if (signal.aborted) {
      throw new Error(`Could not sign in to Azure: there was no token in ${TIMEOUT / 1000} seconds${reason}. Sign in again, and run this again.`);
    }
    if (isUnavailable(error)) {
      throw new Error(
        `Not signed in to Azure${reason}. On your computer, run "az login". On a build server, sign in before the build. Then run this again.`
      );
    }
    throw new Error(
      `Could not sign in to Azure${reason}. If AZURE_ variables are set, they are used first: check them. Otherwise, sign in again with "az login". ` +
        'Check also that this computer can reach Microsoft Entra. Then run this again.'
    );
  }
  if (typeof token !== 'string' || !TOKEN.test(token)) {
    throw new Error('Could not sign in to Azure: what the sign-in returned is not a token. Update the Azure CLI, or the tool that you sign in with.');
  }
  return token;
}
