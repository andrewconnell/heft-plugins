import { execFileSync } from 'node:child_process';
import { readdirSync, utimesSync } from 'node:fs';
import * as path from 'node:path';
import AppCatalogDeployPlugin, { type IAppCatalogDeployPluginOptions } from './AppCatalogDeployPlugin.js';
import { withFakeHeft, type IFakeHeft, type IFakeHeftSetup } from './fakeHeft.spec.util.js';
import {
  APP_ID,
  HOST,
  TOKEN,
  withFakeSharePoint,
  type IFakeSharePoint,
  type IFakeSharePointSetup
} from './fakeSharePoint.spec.util.js';

const TENANT: IAppCatalogDeployPluginOptions = { siteUrl: `${HOST}/sites/appcatalog` };
const SITE: IAppCatalogDeployPluginOptions = { siteUrl: `${HOST}/sites/marketing`, scope: 'site' };
const DEPLOY: IFakeHeftSetup = { production: true, flags: ['--deploy'] };
const FILES: Record<string, string> = {
  'config/package-solution.json': '{ "paths": { "zippedPackage": "solution/my-app.sppkg" } }',
  'sharepoint/solution/my-app.sppkg': 'the package'
};

interface IRun {
  options?: IAppCatalogDeployPluginOptions;
  files?: Record<string, string>;
  heft?: IFakeHeftSetup;
  sharePoint?: IFakeSharePointSetup;
  before?: (heft: IFakeHeft) => void;
}

interface IOutcome {
  /** The message that failed the build, or nothing. */
  error: string;
  lines: string[];
  sharePoint: IFakeSharePoint;
}

/** One build. No message may ever hold the token. */
async function run(
  { options = TENANT, files = FILES, heft: setup = DEPLOY, sharePoint = {}, before }: IRun,
  check: (outcome: IOutcome) => void
): Promise<void> {
  await withFakeSharePoint(sharePoint, async (fake) => {
    await withFakeHeft(
      new AppCatalogDeployPlugin(),
      options,
      files,
      async (heft) => {
        before?.(heft);
        const error = await heft.run().then(
          () => '',
          (reason: Error) => `${reason.message}${reason.cause ?? ''}`
        );
        expect([error, ...heft.lines, ...heft.errors, ...heft.warnings].join('\n')).not.toMatch(/fake-(header|payload|signature)/);
        check({ error, lines: [...heft.lines], sharePoint: fake });
      },
      setup
    );
  });
}

const paths = ({ requests }: IFakeSharePoint): string[] => requests.map(({ method, url }) => `${method} ${decodeURIComponent(url)}`);
const TENANT_API = '/sites/appcatalog/_api/web/tenantappcatalog';
const SITE_API = '/sites/marketing/_api/web/sitecollectionappcatalog';
const failOn = (part: string, status: number, body: unknown = {}, headers = {}): IFakeSharePointSetup => ({
  answer: ({ url }) => (url.includes(part) ? { status, body, headers } : undefined)
});

describe('without --deploy', () => {
  for (const production of [false, true]) {
    it(`asks for no token and makes no connection in a ${production ? 'production' : 'development'} build`, async () => {
      await run({ heft: { production } }, ({ error, lines, sharePoint }) => {
        expect(error).toBe('');
        expect(lines).toEqual([
          `Nothing deployed. To deploy to the tenant app catalog at ${HOST}/sites/appcatalog, run: npm run build -- --deploy`
        ]);
        expect(sharePoint.commands()).toEqual([]);
        expect(sharePoint.requests).toEqual([]);
      });
    });
  }

  it('names the option to set when there are none, and passes', async () => {
    await withFakeSharePoint({}, async ({ commands, requests }) => {
      await withFakeHeft(new AppCatalogDeployPlugin(), undefined, {}, async (heft) => {
        await heft.run();
        expect(heft.lines).toEqual([expect.stringContaining('"siteUrl"')]);
      });
      expect([...commands(), ...requests]).toEqual([]);
    });
  });

  it('says so once in watch mode', async () => {
    const rounds = async (heft: IFakeHeft): Promise<void> => {
      await heft.run();
      expect(heft.lines).toHaveLength(1);
      await heft.run();
      expect(heft.lines).toEqual([]);
    };
    await withFakeSharePoint({}, async ({ commands, requests }) => {
      await withFakeHeft(new AppCatalogDeployPlugin(), TENANT, {}, rounds, { watch: true });
      expect([...commands(), ...requests]).toEqual([]);
    });
  });
});

describe('--deploy', () => {
  it('uploads to the tenant app catalog, and deploys', async () => {
    await run({}, ({ error, lines, sharePoint }) => {
      expect(error).toBe('');
      expect(lines).toEqual([
        `Deploying my-app.sppkg to the tenant app catalog at ${HOST}/sites/appcatalog`,
        `Deployed my-app.sppkg to the tenant app catalog at ${HOST}/sites/appcatalog`
      ]);
      expect(sharePoint.commands()).toEqual([`util accesstoken get --resource ${HOST} --new --output text`]);
      expect(paths(sharePoint)).toEqual([
        'GET /sites/appcatalog/_api/SP_TenantSettings_Current',
        `POST ${TENANT_API}/Add(overwrite=true, url='my-app.sppkg')`,
        `POST ${TENANT_API}/AvailableApps/GetById('${APP_ID}')/Deploy`,
        `GET ${TENANT_API}/AvailableApps/GetById('${APP_ID}')`
      ]);
      const [, upload, deploy] = sharePoint.requests;
      expect(upload.body.toString()).toBe('the package');
      expect(upload.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(upload.headers['user-agent']).toMatch(/^NONISV\|AndrewConnell\|heft-app-catalog-deploy-plugin\/\d/);
      expect(JSON.parse(deploy.body.toString())).toEqual({ skipFeatureDeployment: false });
    });
  });

  it('uploads to the app catalog of a site', async () => {
    await run({ options: { ...SITE, skipFeatureDeployment: true } }, ({ error, sharePoint }) => {
      expect(error).toBe('');
      expect(paths(sharePoint)).toEqual([
        // Never the root site, which the fake server refuses.
        'GET /sites/marketing/_api/SP_TenantSettings_Current',
        "GET /sites/marketing/_api/web/GetFolderByServerRelativePath(DecodedUrl='AppCatalog')?$select=Exists",
        `POST ${SITE_API}/Add(overwrite=true, url='my-app.sppkg')`,
        `POST ${SITE_API}/AvailableApps/GetById('${APP_ID}')/Deploy`,
        `GET ${SITE_API}/AvailableApps/GetById('${APP_ID}')`
      ]);
      expect(JSON.parse(sharePoint.requests[3].body.toString())).toEqual({ skipFeatureDeployment: true });
    });
  });

  it('uses the default path of SPFx, and escapes the file name', async () => {
    const files = { 'config/package-solution.json': '{}', 'sharepoint/solution/ClientSolution.sppkg': 'x' };
    await run({ files }, ({ sharePoint }) => expect(paths(sharePoint)[1]).toContain("url='ClientSolution.sppkg'"));

    const odd = {
      'config/package-solution.json': `{ "paths": { "packageDir": "out", "zippedPackage": "It's #1.sppkg" } }`,
      "out/It's #1.sppkg": 'x'
    };
    await run({ files: odd }, ({ error, sharePoint }) => {
      expect(error).toBe('');
      expect(sharePoint.requests[1].url).toContain("url='It''s%20%231.sppkg'");
    });
  });

  it('does not care about case, or a slash at the end', async () => {
    const options = { siteUrl: `${HOST}/sites/AppCatalog/` };
    await run({ options, sharePoint: { tenantCatalog: `${HOST}/sites/appcatalog/` } }, ({ error }) => expect(error).toBe(''));
  });

  const expectNothing = ({ sharePoint }: IOutcome): void => {
    expect(sharePoint.commands()).toEqual([]);
    expect(sharePoint.requests).toEqual([]);
  };

  it('fails before it signs in, in a development build and in watch mode', async () => {
    await run({ heft: { flags: ['--deploy'] } }, (outcome) => {
      expect(outcome.error).toMatch(/needs a production build.*npm run build -- --deploy.*Nothing was uploaded/);
      expectNothing(outcome);
    });
    await run({ heft: { ...DEPLOY, watch: true } }, (outcome) => {
      expect(outcome.error).toMatch(/watch mode.*Nothing was uploaded/);
      expectNothing(outcome);
    });
  });

  it('fails before it signs in, when siteUrl is not set', async () => {
    await run({ options: { scope: 'site' } }, (outcome) => {
      expect(outcome.error).toContain('"siteUrl"');
      expectNothing(outcome);
    });
  });

  it('fails before it signs in, when there is no package, or an old one', async () => {
    await run({ files: {} }, (outcome) => {
      expect(outcome.error).toContain('There is no config/package-solution.json');
      expectNothing(outcome);
    });
    await run({ files: { 'config/package-solution.json': '{}' } }, (outcome) => {
      expect(outcome.error).toMatch(/no package at sharepoint\/solution\/ClientSolution\.sppkg.*"taskDependencies"/);
      expectNothing(outcome);
    });
    const old = (heft: IFakeHeft): void => utimesSync(path.join(heft.root, 'sharepoint/solution/my-app.sppkg'), 1e9, 1e9);
    await run({ before: old }, (outcome) => {
      expect(outcome.error).toMatch(/my-app\.sppkg is from an earlier build/);
      expectNothing(outcome);
    });
  });
});

describe('a development bundle', () => {
  const banner = '/*!*****************!*\\\n  !*** ./lib/a.js ***!\n  \\*****************/\n';
  const release = (bundle: string, text: string): Record<string, string> => ({
    ...FILES,
    'release/manifests/a.manifest.json': JSON.stringify({
      loaderConfig: { scriptResources: { a: { type: 'path', path: bundle }, react: { type: 'component', id: 'x' } } }
    }),
    [`release/assets/${bundle}`]: text
  });

  it('is refused before the plugin signs in', async () => {
    await run({ files: release('a.js', `define(() => {\n${banner}});`) }, ({ error, sharePoint }) => {
      expect(error).toMatch(/^release\/assets\/a\.js is from a development build.*npm run build -- --deploy.*Nothing was uploaded/);
      expect(sharePoint.commands()).toEqual([]);
    });
  });

  for (const [name, bundle, text] of [
    ['a production bundle', 'a_fdd3dff2238c11bea9d4.js', 'define(()=>{});'],
    ['a production bundle with a name of its own', 'a.js', 'define(()=>{});'],
    ['a library that was built for development', 'a_fdd3dff2238c11bea9d4.js', banner]
  ]) {
    it(`is not ${name}`, async () => {
      await run({ files: release(bundle, text) }, ({ error }) => expect(error).toBe(''));
    });
  }
});

describe('isolation', () => {
  it('gives a process without "env" no PATH and no home folder', () => {
    const env = JSON.parse(execFileSync(process.execPath, ['-p', 'JSON.stringify(process.env)'], { encoding: 'utf8' })) as NodeJS.ProcessEnv;
    expect(readdirSync(env.PATH!)).toEqual([]);
    expect(env.HOME).toBe(env.PATH);
  });
});

describe('siteUrl', () => {
  const wrong = [
    'contoso',
    'http://contoso.sharepoint.com/sites/appcatalog',
    'https://sharepoint.com.example.com/sites/appcatalog',
    'https://contoso.sharepoint.com.example.com',
    'https://contoso-admin.sharepoint.com',
    'https://contoso.sharepoint.com:8443',
    'https://user:hunter2@contoso.sharepoint.com',
    'https://contoso.sharepoint.com/sites/appcatalog?key=hunter2',
    'https://contoso.sharepoint.com/sites/appcatalog/AppCatalog/Forms/AllItems.aspx',
    'https://a&calc.sharepoint.com'
  ];
  for (const siteUrl of wrong) {
    it(`fails every build when it is ${siteUrl}`, async () => {
      await run({ options: { siteUrl }, heft: {} }, ({ error, sharePoint }) => {
        expect(error).toContain('"siteUrl"');
        expect(error).not.toContain('hunter2');
        expect(sharePoint.commands()).toEqual([]);
      });
    });
  }

  for (const siteUrl of [`${HOST}/`, 'https://contoso.sharepoint.us/teams/a', 'https://contoso.sharepoint.cn/sites/a']) {
    it(`accepts ${siteUrl}`, async () => {
      await run({ options: { siteUrl }, heft: {} }, ({ error }) => expect(error).toBe(''));
    });
  }
});

describe('sign-in', () => {
  const cases: [string, string | null, RegExp][] = [
    ['there is no CLI', null, /Not signed in: there is no "m365" command.*Nothing was uploaded/],
    ['nobody is signed in', 'echo "Error: Log in to Microsoft 365 first" >&2; exit 1', /Not signed in: .*"m365 login"/],
    ['Entra refuses', `echo "AADSTS500011: ${TOKEN}" >&2; exit 1`, /Not signed in: .*\(AADSTS500011\)/],
    ['the CLI prints something else', `echo "Hello ${TOKEN}"`, /is not a token/]
  ];
  for (const [name, m365, message] of cases) {
    it(`fails when ${name}, and sends nothing`, async () => {
      await run({ sharePoint: { m365 } }, ({ error, sharePoint }) => {
        expect(error).toMatch(message);
        expect(sharePoint.requests).toEqual([]);
      });
    });
  }
});

describe('SharePoint refuses', () => {
  const uploads = ({ requests }: IFakeSharePoint): number => requests.filter(({ method }) => method === 'POST').length;

  it('says that the tenant has no app catalog', async () => {
    await run({ sharePoint: { tenantCatalog: null } }, ({ error, sharePoint }) => {
      expect(error).toMatch(/There is no tenant app catalog at .*Nothing was uploaded/);
      expect(uploads(sharePoint)).toBe(0);
    });
  });

  it('never uploads to the tenant when siteUrl is another site', async () => {
    await run({ options: { siteUrl: SITE.siteUrl } }, ({ error, sharePoint }) => {
      expect(error).toContain(`which is ${HOST}/sites/appcatalog.`);
      expect(error).toContain('"scope" to "site"');
      expect(uploads(sharePoint)).toBe(0);
    });
  });

  for (const [name, status, body] of [
    ['is not found', 404, {}],
    ['does not exist', 200, { Exists: false }],
    ['gives an answer without the field', 200, {}]
  ] as const) {
    it(`says that the site has no app catalog when the library ${name}`, async () => {
      await run({ options: SITE, sharePoint: failOn('GetFolder', status, body) }, ({ error, sharePoint }) => {
        expect(error).toMatch(/There is no app catalog at .*marketing.*Nothing was uploaded/);
        expect(uploads(sharePoint)).toBe(0);
      });
    });
  }

  it('says that the person has no rights, and prints only a code and an id', async () => {
    const body = { 'odata.error': { code: '-2147024891, System.UnauthorizedAccessException', message: { value: `Denied ${TOKEN}` } } };
    await run({ sharePoint: failOn('/Add(', 403, body, { sprequestguid: APP_ID }) }, ({ error }) => {
      expect(error).toMatch(/Could not upload my-app\.sppkg.*no rights.*AllSites\.FullControl.*Sites\.FullControl\.All.*SharePointTenantSettings\.ReadWrite\.All/);
      expect(error).toContain(`(HTTP 403, -2147024891, System.UnauthorizedAccessException, request ${APP_ID})`);
      expect(error).not.toContain('Denied');
    });
  });

  it('prints no code or id that does not look like one', async () => {
    const body = { error: { code: `-1, ${TOKEN}` } };
    await run({ sharePoint: failOn('/Add(', 500, body, { sprequestguid: TOKEN }) }, ({ error }) => {
      expect(error).toContain('(HTTP 500)');
    });
  });

  it('says that the sign-in was not accepted, and follows no redirect', async () => {
    await run({ sharePoint: failOn('SP_Tenant', 401, 'not JSON') }, ({ error }) => {
      expect(error).toMatch(/did not accept the sign-in.*m365 login/);
    });
    await run({ sharePoint: failOn('SP_Tenant', 302, '', { location: '/sign-in' }) }, ({ error, sharePoint }) => {
      expect(error).toContain('did not accept the sign-in');
      expect(sharePoint.requests).toHaveLength(1);
    });
  });

  it('waits and tries again when it is throttled', async () => {
    const busy: Record<number, { status: number; headers: Record<string, string> }> = {
      1: { status: 429, headers: { 'retry-after': '1' } },
      3: { status: 503, headers: { 'retry-after': '0' } }
    };
    const start = performance.now();
    await run({ sharePoint: { answer: (_request, count) => busy[count] } }, ({ error, lines, sharePoint }) => {
      expect(error).toBe('');
      expect(lines).toContain('SharePoint is busy. Trying again in 1 seconds');
      expect(sharePoint.requests).toHaveLength(6);
      // The package is sent again as a whole.
      expect(sharePoint.requests[3].body.toString()).toBe('the package');
    });
    expect(performance.now() - start).toBeGreaterThan(950);
  });

  it('gives up when it stays throttled, or must wait too long', async () => {
    await run({ sharePoint: failOn('SP_Tenant', 429, {}, { 'retry-after': '0' }) }, ({ error, sharePoint }) => {
      expect(error).toMatch(/limiting requests/);
      expect(sharePoint.requests).toHaveLength(4);
    });
    await run({ sharePoint: failOn('SP_Tenant', 429, {}, { 'retry-after': '900' }) }, ({ error, sharePoint }) => {
      expect(error).toContain('Wait 900 seconds');
      expect(sharePoint.requests).toHaveLength(1);
    });
  });

  it('says that the upload worked when the deploy step fails', async () => {
    await run({ sharePoint: failOn('/Deploy', 500) }, ({ error, lines }) => {
      expect(error).toMatch(/^Uploaded my-app\.sppkg to .*, but could not deploy it: .*HTTP 500.*is in the app catalog/);
      expect(lines.join()).not.toContain('Deployed');
    });
  });

  it('does not say that nothing was uploaded when the connection breaks during the upload', async () => {
    await run({ sharePoint: { answer: ({ url }) => (url.includes('/Add(') ? { hangUp: true } : undefined) } }, ({ error }) => {
      expect(error).toMatch(/Could not upload .*connection to .* failed.*Look in the app catalog/);
      expect(error).not.toContain('Nothing was uploaded');
    });
  });

  it('never uploads to the tenant app catalog when the scope is "site"', async () => {
    await run({ options: { siteUrl: `${HOST}/sites/AppCatalog`, scope: 'site' } }, ({ error, sharePoint }) => {
      expect(error).toMatch(/has the app catalog of the whole tenant.*"scope".*Nothing was uploaded/);
      expect(uploads(sharePoint)).toBe(0);
    });
  });

  it('deploys to a site when the tenant has no app catalog of its own', async () => {
    await run({ options: SITE, sharePoint: { tenantCatalog: null } }, ({ error }) => expect(error).toBe(''));
  });

  for (const options of [TENANT, SITE]) {
    it(`uploads nothing to ${options.siteUrl} when the account may not read where the tenant app catalog is`, async () => {
      await run({ options, sharePoint: failOn('SP_Tenant', 403) }, ({ error, sharePoint }) => {
        expect(error).toMatch(/may not read at .* which site has the tenant app catalog \(HTTP 403\).*rights of the person.*Nothing was uploaded/);
        expect(uploads(sharePoint)).toBe(0);
      });
    });

    it(`uploads nothing to ${options.siteUrl} when SharePoint does not say where the tenant app catalog is`, async () => {
      for (const body of [{}, 'not JSON', { CorporateCatalogUrl: 1 }, { CorporateCatalogUrl: '' }]) {
        await run({ options, sharePoint: failOn('SP_Tenant', 200, body) }, ({ error, sharePoint }) => {
          expect(error).toMatch(/did not say at .* which site has the tenant app catalog.*Nothing was uploaded/);
          expect(uploads(sharePoint)).toBe(0);
        });
      }
    });

    it(`says that there is no site at ${options.siteUrl}`, async () => {
      await run({ options, sharePoint: failOn('SP_Tenant', 404) }, ({ error, sharePoint }) => {
        expect(error).toMatch(/There is no site at .*\(HTTP 404\).*"siteUrl".*Nothing was uploaded/);
        expect(sharePoint.requests).toHaveLength(1);
      });
    });
  }

  it('does not say "Deployed" when SharePoint does not confirm it', async () => {
    const app = { IsValidAppPackage: true, Deployed: false };
    const answer: IFakeSharePointSetup['answer'] = ({ method, url }) =>
      method === 'GET' && url.includes('AvailableApps') ? { body: app } : undefined;
    await run({ sharePoint: { answer } }, ({ error, lines, sharePoint }) => {
      expect(error).toMatch(/accepted the deploy, but does not confirm it: .*this is true: Deployed, CurrentVersionDeployed\..*safe to run this again/);
      expect(lines.join()).not.toContain('Deployed');
      expect(paths(sharePoint).filter((line) => line === `GET ${TENANT_API}/AvailableApps/GetById('${APP_ID}')`)).toHaveLength(4);
      expect(sharePoint.shortened()).toBe(3);
      // It asks again, and does not upload or deploy again.
      expect(uploads(sharePoint)).toBe(2);
    });
  });

  it('asks again when SharePoint confirms the deploy late', async () => {
    let asked = 0;
    const answer: IFakeSharePointSetup['answer'] = ({ method, url }) =>
      method === 'GET' && url.includes('AvailableApps') && ++asked < 3 ? { body: { IsValidAppPackage: true, Deployed: false } } : undefined;
    await run({ sharePoint: { answer } }, ({ error, lines, sharePoint }) => {
      expect(error).toBe('');
      expect(asked).toBe(3);
      expect(sharePoint.shortened()).toBe(2);
      expect(lines.at(-1)).toMatch(/^Deployed my-app\.sppkg/);
    });
  });

  it('does not ask again when the question itself fails', async () => {
    const answer: IFakeSharePointSetup['answer'] = ({ method, url }) =>
      method === 'GET' && url.includes('AvailableApps') ? { status: 500 } : undefined;
    await run({ sharePoint: { answer } }, ({ error, sharePoint }) => {
      expect(error).toMatch(/does not confirm it: .*HTTP 500/);
      expect(sharePoint.shortened()).toBe(0);
    });
  });

  it('does not deploy without an id', async () => {
    await run({ sharePoint: failOn('/Add(', 200, { UniqueId: "x')/evil" }) }, ({ error, sharePoint }) => {
      expect(error).toContain('did not say which id');
      expect(uploads(sharePoint)).toBe(1);
    });
  });
});
