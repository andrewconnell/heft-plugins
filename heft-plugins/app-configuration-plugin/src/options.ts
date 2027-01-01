import type { ISignIn } from './signIn.js';

/** Every option is described in the JSON schema, which Heft checks. */
export interface IAppConfigurationPluginOptions {
  endpoint?: string;
  settings?: Record<string, string>;
  label?: string;
  overwrite?: boolean;
}

export interface IStore {
  /** Such as https://contoso.azconfig.io. */
  origin: string;
  signIn: ISignIn;
  /** Nothing stands for the settings that have no label, not for any label. */
  label: string | undefined;
}

export interface ISource {
  store: IStore;
  /** The key of a setting for each variable. */
  settings: ReadonlyMap<string, string>;
}

// The plugin sends a token to the store, so it must be one of Microsoft's.
// There is no way to add an address here from outside, for tests either.
// https://learn.microsoft.com/azure/azure-app-configuration/concept-enable-rbac#app-configuration-audience
const CLOUDS: Record<string, ISignIn> = {
  'azconfig.io': { scope: 'https://appconfig.azure.com/.default', authorityHost: 'https://login.microsoftonline.com' },
  'azconfig.azure.us': { scope: 'https://appconfig.azure.us/.default', authorityHost: 'https://login.microsoftonline.us' },
  'azconfig.azure.cn': { scope: 'https://appconfig.azure.cn/.default', authorityHost: 'https://login.chinacloudapi.cn' }
};
/** A replica has its own name after the name of the store, so this can be long. */
const STORE_NAME: RegExp = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const CONNECTION_STRING: RegExp = /(^|;)\s*(endpoint|id|secret)\s*=/i;
const VARIABLE_NAME: RegExp = /^[a-z_][a-z0-9_]*$/i;
/** Control characters, and halves of a character, which cannot be in an address. */
const NOT_IN_A_NAME: RegExp = /[\p{Cc}\p{Cs}]/u;

function readEndpoint(endpoint: string): Omit<IStore, 'label'> {
  // The value can hold a key, so no message has it.
  if (CONNECTION_STRING.test(endpoint)) {
    throw new Error(
      'The "endpoint" option is a connection string, which holds a key to the store. The plugin does not use keys: it uses your Azure sign-in. ' +
        'In config/heft.json, set the option to the address only, such as "https://contoso.azconfig.io", and make a new key for the store.'
    );
  }
  const url = URL.canParse(endpoint) ? new URL(endpoint) : undefined;
  const dot = url?.host.indexOf('.') ?? -1;
  const suffix = url?.host.slice(dot + 1) ?? '';
  const isStore =
    url?.protocol === 'https:' &&
    // `host` has the port too, so another port does not match.
    STORE_NAME.test(url.host.slice(0, dot)) &&
    Object.hasOwn(CLOUDS, suffix) &&
    url.pathname === '/' &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash;
  if (!isStore) {
    throw new Error(
      'The "endpoint" option is not the address of an Azure App Configuration store. In config/heft.json, set it to the "Endpoint" that the ' +
        `Azure portal shows, such as "https://contoso.azconfig.io", without a key. It must end with ${Object.keys(CLOUDS).join(', ')}.`
    );
  }
  return { origin: url.origin, signIn: CLOUDS[suffix] };
}

/**
 * Narrower than the check of the endpoint, because almost every text can be
 * a key or a label. The parts of a connection string can have any order.
 */
function isConnectionString(text: string): boolean {
  const parts = text.split(';').filter((part) => part.includes('='));
  const names = parts.map((part) => part.split('=')[0].trim().toLowerCase());
  return names.includes('secret') && (names.includes('id') || names.includes('endpoint'));
}

/** App Configuration allows almost every text as a key or a label. */
function isName(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && !NOT_IN_A_NAME.test(value) && !isConnectionString(value);
}

/** Returns nothing when there is nothing to load, and throws when an option is wrong. */
export function readOptions({ endpoint, settings, label }: IAppConfigurationPluginOptions): ISource | undefined {
  if (endpoint === undefined && settings === undefined) return undefined;
  if (endpoint === undefined) {
    throw new Error('The "settings" option is set, and "endpoint" is not. Set it in config/heft.json to the address of the Azure App Configuration store.');
  }
  const store = readEndpoint(endpoint);
  if (settings === undefined) {
    throw new Error('The "endpoint" option is set, and "settings" is not. Set it in config/heft.json to the variables to load, and the key of the setting for each.');
  }
  if (label !== undefined && !isName(label)) {
    throw new Error(
      'The "label" option cannot be the label of a setting, which is not empty, has no control characters, and is not a connection string. ' +
        'In config/heft.json, set it to the label of the settings, or remove it to read the settings that have no label. ' +
        'If you put a connection string there, make a new key for the store.'
    );
  }
  // No text from this option gets into a message. Somebody can have put a
  // value here, also in the place of the variable.
  for (const [index, [variable, key]] of Object.entries<unknown>(settings).entries()) {
    // JavaScript moves a name of digits to the front, so its position is unknown.
    const entry = /^\d+$/.test(variable)
      ? 'In an entry of the "settings" option that starts with only digits'
      : `In entry ${index + 1} of the "settings" option`;
    const advice =
      'In config/heft.json, each entry is "name of the variable": "key of the setting". If you put a private value there, remove it, and replace it where it is used.';
    if (!VARIABLE_NAME.test(variable)) {
      throw new Error(`${entry}, the first text cannot be the name of a variable, which has only letters, digits and "_", and no digit at the start. ${advice}`);
    }
    // An address drops "." and "..", also when they are encoded.
    if (!isName(key) || key === '.' || key === '..') {
      throw new Error(`${entry}, the second text cannot be the key of a setting, which is not empty, "." or "..", has no control characters, and is not a connection string. ${advice}`);
    }
  }
  return { store: { ...store, label }, settings: new Map(Object.entries(settings)) };
}
