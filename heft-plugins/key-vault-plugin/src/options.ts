import type { ISignIn } from './signIn.js';

/** Every option is described in the JSON schema, which Heft checks. */
export interface IKeyVaultPluginOptions {
  vaultUrl?: string;
  secrets?: Record<string, string>;
  overwrite?: boolean;
}

export interface IVault {
  /** Such as https://contoso.vault.azure.net. */
  origin: string;
  signIn: ISignIn;
}

export interface ISettings {
  vault: IVault;
  /** The name of a secret for each variable. */
  secrets: ReadonlyMap<string, string>;
}

// The plugin sends a token to the vault, so it must be one of Microsoft's.
// There is no way to add an address here from outside, for tests either.
// https://learn.microsoft.com/azure/key-vault/general/about-keys-secrets-certificates
const CLOUDS: Record<string, string> = {
  'vault.azure.net': 'https://login.microsoftonline.com',
  'vault.usgovcloudapi.net': 'https://login.microsoftonline.us',
  'vault.azure.cn': 'https://login.chinacloudapi.cn'
};
const VAULT_NAME: RegExp = /^[a-z][a-z0-9-]{1,22}[a-z0-9]$/;
const SECRET_NAME: RegExp = /^[a-z0-9-]{1,127}$/i;
const VARIABLE_NAME: RegExp = /^[a-z_][a-z0-9_]*$/i;

function readVault(vaultUrl: string): IVault {
  const url = URL.canParse(vaultUrl) ? new URL(vaultUrl) : undefined;
  const dot = url?.host.indexOf('.') ?? -1;
  const suffix = url?.host.slice(dot + 1) ?? '';
  const isVault =
    url?.protocol === 'https:' &&
    // `host` has the port too, so another port does not match.
    VAULT_NAME.test(url.host.slice(0, dot)) &&
    Object.hasOwn(CLOUDS, suffix) &&
    url.pathname === '/' &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash;
  if (!isVault) {
    // The value can hold a password or a key, so the message leaves it out.
    throw new Error(
      'The "vaultUrl" option is not the address of an Azure Key Vault. In config/heft.json, set it to the "Vault URI" that the ' +
        `Azure portal shows, such as "https://contoso.vault.azure.net", without the name of a secret. It must end with ${Object.keys(CLOUDS).join(', ')}.`
    );
  }
  return { origin: url.origin, signIn: { scope: `https://${suffix}/.default`, authorityHost: CLOUDS[suffix] } };
}

/** Returns nothing when there is nothing to load, and throws when an option is wrong. */
export function readOptions({ vaultUrl, secrets }: IKeyVaultPluginOptions): ISettings | undefined {
  if (vaultUrl === undefined && secrets === undefined) return undefined;
  if (vaultUrl === undefined) {
    throw new Error('The "secrets" option is set, and "vaultUrl" is not. Set it in config/heft.json to the address of the Azure Key Vault.');
  }
  const vault = readVault(vaultUrl);
  if (secrets === undefined) {
    throw new Error('The "vaultUrl" option is set, and "secrets" is not. Set it in config/heft.json to the variables to load, and the name of the secret for each.');
  }
  for (const [variable, secret] of Object.entries(secrets)) {
    if (!VARIABLE_NAME.test(variable)) {
      throw new Error(
        `The "secrets" option has ${JSON.stringify(variable)}, which cannot be the name of a variable. Use letters, digits and "_", and no digit at the start. ` +
          'The name of the variable comes first, and then the name of the secret.'
      );
    }
    if (!SECRET_NAME.test(secret)) {
      // Somebody may have put the secret itself here.
      throw new Error(
        `The "secrets" option has for ${variable} a text that cannot be the name of a secret. In config/heft.json, use the name that it has in the ` +
          'vault, which has only letters, digits and "-". Not its address, its version or its value.'
      );
    }
  }
  return { vault, secrets: new Map(Object.entries(secrets)) };
}
