/** Every option is described in the JSON schema, which Heft checks. */
export interface IAppCatalogDeployPluginOptions {
  siteUrl?: string;
  scope?: 'tenant' | 'site';
  skipFeatureDeployment?: boolean;
}

/** The app catalog to deploy to. */
export interface ITarget {
  /** The site that has the catalog, without a slash at the end. */
  site: string;
  /** What a token must be for. */
  origin: string;
  scope: 'tenant' | 'site';
  /** For messages. */
  name: string;
}

// The plugin sends a token to this address, so it must be SharePoint
// Online: the public cloud, the US government's, or China's.
const SHAREPOINT: RegExp = /^[a-z0-9-]+\.(sharepoint\.com|sharepoint\.us|sharepoint-mil\.us|sharepoint\.cn)$/;
// The root site, or a site collection. Never a page or a library in it.
const SITE_PATH: RegExp = /^(\/|\/(sites|teams|portals)\/[^/]+\/?)$/i;

/** Returns nothing when `siteUrl` is not set, and throws when it is wrong. */
export function readTarget({ siteUrl, scope = 'tenant' }: IAppCatalogDeployPluginOptions): ITarget | undefined {
  if (siteUrl === undefined) return undefined;
  const url = URL.canParse(siteUrl) ? new URL(siteUrl) : undefined;
  const isSite =
    url?.protocol === 'https:' &&
    SHAREPOINT.test(url.host) &&
    !url.hostname.split('.')[0].endsWith('-admin') &&
    SITE_PATH.test(url.pathname) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash;
  if (!isSite) {
    // The value can hold a password or a key, so the message leaves it out.
    throw new Error(
      'The "siteUrl" option is not the address of a SharePoint Online site. In config/heft.json, set it to the site ' +
        'that has the app catalog, such as "https://contoso.sharepoint.com/sites/appcatalog", without a page or a library.'
    );
  }
  const site = `${url.origin}${url.pathname}`.replace(/\/$/, '');
  return { site, origin: url.origin, scope, name: `the ${scope} app catalog at ${site}` };
}
