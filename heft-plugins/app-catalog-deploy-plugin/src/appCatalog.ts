import { readFileSync } from 'node:fs';
import { readTarget, type ITarget } from './target.js';

// The app catalog's REST API:
// https://learn.microsoft.com/sharepoint/dev/apis/alm-api-for-spfx-add-ins

const TRIES: number = 4;
/** In seconds. */
const LONGEST_WAIT: number = 120;
const DEFAULT_WAIT: number = 10;
const TIMEOUT: number = 5 * 60_000;
/** SharePoint can need a moment before it says that a package is deployed. */
const CONFIRM_TRIES: number = 4;
/** In seconds. */
const CONFIRM_WAIT: number = 5;
const GUID: RegExp = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface IRequest {
  method?: 'POST';
  headers?: Record<string, string>;
  body?: Uint8Array<ArrayBuffer> | string;
}

// Without a person, Microsoft plans to ask for the second permission from
// January 31, 2027:
// https://learn.microsoft.com/sharepoint/dev/spfx/tenant-app-catalog-app-only-permissions
const PERMISSIONS: string =
  'When a person signs in, the app that "m365" signs in with needs the SharePoint permission AllSites.FullControl. Without a person it ' +
  'needs Sites.FullControl.All, and for the tenant app catalog also SharePointTenantSettings.ReadWrite.All, both of ' +
  '"Office 365 SharePoint Online" and not of Microsoft Graph.';

/** SharePoint answered with an error. The message is safe to print. */
class RefusedError extends Error {
  public constructor(
    message: string,
    public readonly status: number,
    /** The status, the code and the id. */
    public readonly what: string
  ) {
    super(message);
  }
}

// The global timer, so that a test can shorten a wait.
const wait = (seconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** An address in a form that can be compared. */
function plain(url: string): string {
  try {
    return decodeURI(url).replace(/\/$/, '').toLowerCase();
  } catch {
    return url;
  }
}

function userAgent(): string {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  return `NONISV|AndrewConnell|heft-app-catalog-deploy-plugin/${version}`;
}

function parse(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * What identifies an error, for a search or a support request: SharePoint's
 * code and the request's id. Never the body, because it can quote what was
 * sent. Both are printed only when they look as they should.
 */
function details(response: Response, text: string): string {
  const body = parse(text);
  const error = (body['odata.error'] ?? body.error) as { code?: unknown } | undefined;
  const code = /^-?\d+, [\w.]{1,100}$/.exec(String(error?.code))?.[0];
  const id = response.headers.get('sprequestguid') ?? '';
  return [`HTTP ${response.status}`, ...(code ? [code] : []), ...(GUID.test(id) ? [`request ${id}`] : [])].join(', ');
}

export class AppCatalog {
  private readonly _headers: Record<string, string>;

  public constructor(
    private readonly _target: ITarget,
    token: string,
    private readonly _log: (line: string) => void
  ) {
    this._headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json;odata=nometadata',
      'User-Agent': userAgent()
    };
  }

  /** Throws when the target has no app catalog of its scope. */
  public async check(): Promise<void> {
    const { site, origin, scope } = this._target;
    // Also for the scope "site", so that it never writes to the tenant's.
    const tenantCatalog = await this._readTenantCatalog();
    const isTenantCatalog = tenantCatalog !== undefined && plain(tenantCatalog) === plain(site);

    if (scope === 'tenant') {
      if (!tenantCatalog) {
        throw new Error(`There is no tenant app catalog at ${origin}. A SharePoint administrator must create one first. If it is new, wait a few minutes.`);
      }
      if (!isTenantCatalog) {
        // Print the address only if it is one.
        let actual = '';
        try {
          actual = `, which is ${readTarget({ siteUrl: tenantCatalog })!.site}`;
        } catch {
          // Leave it out.
        }
        throw new Error(
          `The site ${site} does not have the tenant app catalog${actual}. In config/heft.json, correct the "siteUrl" ` +
            'option. If you want the app catalog of the site itself, set "scope" to "site".'
        );
      }
      return;
    }

    if (isTenantCatalog) {
      throw new Error(
        `The site ${site} has the app catalog of the whole tenant, and the "scope" option is "site". In config/heft.json, ` +
          'set "siteUrl" to the site that you want, or "scope" to "tenant" if the whole tenant must get the solution.'
      );
    }
    const missing = `There is no app catalog at ${site}. Check the "siteUrl" option in config/heft.json. The app catalog of a site is off until a SharePoint administrator turns it on.`;
    let folder: Record<string, unknown>;
    try {
      folder = await this._send(`${site}/_api/web/GetFolderByServerRelativePath(DecodedUrl='AppCatalog')?$select=Exists`);
    } catch (error) {
      throw error instanceof RefusedError && error.status === 404 ? new Error(missing) : error;
    }
    if (folder.Exists !== true) throw new Error(missing);
  }

  /** Uploads a package over an earlier one with the same name, and returns its id. */
  public async upload(name: string, content: Uint8Array<ArrayBuffer>): Promise<string> {
    // OData doubles a quote in a text.
    const file = encodeURIComponent(name.replaceAll("'", "''"));
    const { UniqueId: id } = await this._send(`${this._api}/Add(overwrite=true, url='${file}')`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', binaryStringRequestBody: 'true' },
      body: content
    });
    if (typeof id !== 'string' || !GUID.test(id)) throw new Error('SharePoint did not say which id the package has.');
    return id;
  }

  public async deploy(id: string, skipFeatureDeployment: boolean): Promise<void> {
    await this._send(`${this._api}/AvailableApps/GetById('${id}')/Deploy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json;odata=nometadata;charset=utf-8' },
      body: JSON.stringify({ skipFeatureDeployment })
    });
  }

  /** Asks SharePoint whether the package is deployed, and throws if not. */
  public async confirm(id: string): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      const app = await this._send(`${this._api}/AvailableApps/GetById('${id}')`);
      const wrong = ['IsValidAppPackage', 'Deployed', 'CurrentVersionDeployed'].filter((field) => app[field] !== true);
      if (wrong.length === 0) return;
      if (attempt === CONFIRM_TRIES) throw new Error(`SharePoint does not say that this is true: ${wrong.join(', ')}.`);
      this._log(`SharePoint does not confirm the deploy yet. Asking again in ${CONFIRM_WAIT} seconds`);
      await wait(CONFIRM_WAIT);
    }
  }

  /** The address of the tenant app catalog, or nothing when there is none. */
  private async _readTenantCatalog(): Promise<string | undefined> {
    // Every site answers this. Ask the target, because the account may have
    // no access to another site, such as the root site:
    // https://learn.microsoft.com/sharepoint/dev/sp-add-ins/retrieve-tenant-app-catalog-url-rest
    const { site } = this._target;
    let found: unknown;
    try {
      ({ CorporateCatalogUrl: found } = await this._send(`${site}/_api/SP_TenantSettings_Current`));
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      if (error.status === 404) {
        throw new Error(`There is no site at ${site} (${error.what}). Correct the "siteUrl" option in config/heft.json.`);
      }
      if (error.status !== 403) throw error;
      // Going on would mean uploading to a target that nobody checked.
      throw new Error(
        `The account that is signed in may not read at ${site} which site has the tenant app catalog (${error.what}), so the plugin ` +
          'cannot check the target. The rights of the person can be the cause: they need access to that site, and perhaps the role ' +
          `of a SharePoint administrator. Or it is the permissions of the app. ${PERMISSIONS}`
      );
    }
    // Only null means that there is none. Any other answer without an
    // address leaves the target unchecked.
    if (found === null) return undefined;
    if (typeof found !== 'string' || !found) {
      throw new Error(`SharePoint did not say at ${site} which site has the tenant app catalog, so the plugin cannot check the target.`);
    }
    return found;
  }

  private get _api(): string {
    return `${this._target.site}/_api/web/${this._target.scope === 'tenant' ? 'tenant' : 'sitecollection'}appcatalog`;
  }

  private async _send(url: string, { method, headers, body }: IRequest = {}): Promise<Record<string, unknown>> {
    const { origin, site } = this._target;
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      let text: string;
      try {
        response = await fetch(url, {
          method,
          headers: { ...this._headers, ...headers },
          body,
          // SharePoint sends a page to sign in on. Never follow it.
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT)
        });
        text = await response.text();
      } catch (error) {
        const { name, cause } = error as { name?: string; cause?: { code?: unknown } };
        const code = name === 'TimeoutError' ? 'no answer in 5 minutes' : String(cause?.code ?? 'no reason given');
        throw new Error(`The connection to ${origin} failed (${code}).`);
      }
      if (response.ok) return parse(text);

      const { status } = response;
      const what = details(response, text);
      if (status === 429 || status === 503) {
        const header = response.headers.get('retry-after');
        const seconds = header !== null && /^\d+$/.test(header) ? Number(header) : DEFAULT_WAIT;
        if (attempt < TRIES && seconds <= LONGEST_WAIT) {
          this._log(`SharePoint is busy. Trying again in ${seconds} seconds`);
          await wait(seconds);
          continue;
        }
        throw new RefusedError(`SharePoint is limiting requests (${what}). Wait ${seconds} seconds or more, and run this again.`, status, what);
      }
      if (status === 401 || (status >= 300 && status < 400)) {
        throw new RefusedError(`SharePoint did not accept the sign-in (${what}). Sign in again with "m365 login", to the tenant of ${origin}.`, status, what);
      }
      if (status === 403) {
        throw new RefusedError(
          `You have no rights to the app catalog at ${site} (${what}). A person who signs in must be able to manage it. ${PERMISSIONS}`,
          status,
          what
        );
      }
      throw new RefusedError(`SharePoint answered with an error (${what}).`, status, what);
    }
  }
}
