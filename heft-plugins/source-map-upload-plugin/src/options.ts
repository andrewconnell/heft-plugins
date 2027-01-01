import type { ISignIn } from './signIn.js';

/** Every option is described in the JSON schema, which Heft checks. */
export interface ISourceMapUploadPluginOptions {
  accountUrl?: string;
  container?: string;
  pathPrefix?: string;
}

export interface IDestination {
  /** Such as https://contoso.blob.core.windows.net. */
  origin: string;
  container: string;
  /** Empty, or with a slash at the end. */
  prefix: string;
  signIn: ISignIn;
}

// The plugin sends a token to the account, so it must be one of Microsoft's.
// There is no way to add an address here from outside, for tests either.
// https://learn.microsoft.com/azure/storage/common/storage-account-overview
const CLOUDS: Record<string, string> = {
  'blob.core.windows.net': 'https://login.microsoftonline.com',
  'blob.core.usgovcloudapi.net': 'https://login.microsoftonline.us',
  'blob.core.chinacloudapi.cn': 'https://login.chinacloudapi.cn'
};
// Storage has the same resource in every cloud.
// https://learn.microsoft.com/azure/storage/blobs/authorize-access-azure-active-directory
const SCOPE: string = 'https://storage.azure.com/.default';
const ACCOUNT_NAME: RegExp = /^[a-z0-9]{3,24}$/;
// Not $web, which a static website shows to everyone whatever its access is.
const CONTAINER_NAME: RegExp = /^(?=.{3,63}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
// What starts a query, and what keys and connection strings have.
const NOT_IN_PREFIX: RegExp = /[\\?#%&=:\p{Cc}]/u;

// A wrong value can hold a key or a token, so no message shows one.
const wrong = (option: string, text: string): Error => new Error(`The "${option}" option ${text}`);

function readAccount(accountUrl: string): Pick<IDestination, 'origin' | 'signIn'> {
  const url = URL.canParse(accountUrl) ? new URL(accountUrl) : undefined;
  const dot = url?.host.indexOf('.') ?? -1;
  const suffix = url?.host.slice(dot + 1) ?? '';
  const isAccount =
    url?.protocol === 'https:' &&
    // `host` has the port too, so another port does not match.
    ACCOUNT_NAME.test(url.host.slice(0, dot)) &&
    Object.hasOwn(CLOUDS, suffix) &&
    url.pathname === '/' &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash;
  if (!isAccount) {
    throw wrong(
      'accountUrl',
      'is not the address of an Azure Blob Storage account. In config/heft.json, set it to the "Blob service" address that the Azure portal ' +
        'shows, such as "https://contoso.blob.core.windows.net", without a container, a key or a SAS token. A connection string does not work. ' +
        `The address must end with ${Object.keys(CLOUDS).join(', ')}.`
    );
  }
  return { origin: url.origin, signIn: { scope: SCOPE, authorityHost: CLOUDS[suffix] } };
}

function readPrefix(pathPrefix: string): string {
  const parts = pathPrefix.replace(/\/$/, '').split('/');
  if (pathPrefix === '') return '';
  // Azure and browsers change a path with these parts.
  if (NOT_IN_PREFIX.test(pathPrefix) || parts.some((part) => part === '' || part.endsWith('.'))) {
    throw wrong(
      'pathPrefix',
      'is not a folder in the container. In config/heft.json, set it to names with "/" between them, such as "my-solution/1.2.0". It must not ' +
        'start with "/", have an empty name or one that ends with ".", or have one of these characters: \\ ? # % & = :'
    );
  }
  return `${parts.join('/')}/`;
}

/** Returns nothing when there is nowhere to upload to, and throws when an option is wrong. */
export function readOptions({ accountUrl, container, pathPrefix }: ISourceMapUploadPluginOptions): IDestination | undefined {
  if (accountUrl === undefined && container === undefined && pathPrefix === undefined) return undefined;
  if (accountUrl === undefined) {
    throw wrong('accountUrl', 'is not set, and another option is. Set it in config/heft.json to the address of the Azure Blob Storage account.');
  }
  const account = readAccount(accountUrl);
  if (container === undefined) {
    throw wrong('container', 'is not set, and "accountUrl" is. Set it in config/heft.json to the name of a private container.');
  }
  if (!CONTAINER_NAME.test(container)) {
    throw wrong(
      'container',
      'is not the name of a container that the plugin can use. Names have 3 to 63 lowercase letters, digits and single "-". "$web" does not ' +
        'work, because a static website shows its files to everyone.'
    );
  }
  return { ...account, container, prefix: readPrefix(pathPrefix ?? '') };
}
