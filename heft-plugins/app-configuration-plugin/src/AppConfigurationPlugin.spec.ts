import AppConfigurationPlugin, { type IAppConfigurationPluginOptions } from './AppConfigurationPlugin.js';
import { azAnswer, METADATA, REQUEST_ID, TOKEN, withFakeAzure, type IFakeAnswer, type IFakeAzure, type IFakeAzureSetup } from './fakeAzure.spec.util.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';

const STORE: string = 'https://contoso.azconfig.io';
const VERSION: string = 'api-version=2024-09-01';
const VALUE: string = 'not-a-real-value';
const OTHER: string = 'also-not-a-real-value\nwith "two" lines = $HOME';
const OPTIONS: IAppConfigurationPluginOptions = { endpoint: STORE, settings: { AC_TOKEN: 'Api:Url' } };
/** What is in the store, by the key and label of the address. */
const SETTINGS: Record<string, unknown> = {
  'Api%3AUrl': { value: VALUE, content_type: null },
  'Other%2FKey': { value: OTHER, content_type: '' },
  'Api%3AUrl&label=prod': { value: `${VALUE} for prod`, label: 'prod' }
};
// Goes straight to `az`, and does not look for a virtual machine first.
const CLI: Record<string, string> = { AZURE_TOKEN_CREDENTIALS: 'AzureCliCredential' };
const TENANT: string = '11111111-2222-4333-8444-555555555555';

interface IOutcome {
  /** Everything that failed the build, or an empty text. */
  error: string;
  lines: string[];
  azure: IFakeAzure;
  heft: IFakeHeft;
}

/** What must never be in a message: the values, the token, and parts of them. */
const PRIVATE: RegExp = /not-a-real-value|fake-(header|payload|signature)|client-secret-value/;

/** The fake belongs to Key Vault, so this makes it a store. It answers as the REST API documentation says. */
function findSetting(url: string, settings: Record<string, unknown>): IFakeAnswer {
  const [, key, label = ''] = /^https:\/\/[^/]+\/kv\/([^/?]+)\?api-version=2024-09-01(&label=[^&]+)?$/.exec(url) ?? [];
  const id = `${key}${label}`;
  if (!key || !Object.hasOwn(settings, id)) return { status: 404, body: '' };
  return { headers: { 'content-type': 'application/vnd.microsoft.appconfig.kv+json; charset=utf-8' }, body: settings[id] };
}

interface IFakeStoreSetup extends Omit<IFakeAzureSetup, 'secrets' | 'vault'> {
  settings?: Record<string, unknown>;
  /** The address that the store has. */
  store?: string;
}

/** One build. No message, and nothing that the process prints, may hold a value or the token. */
async function run(
  options: IAppConfigurationPluginOptions | undefined,
  { settings = SETTINGS, store = STORE, answer, env, ...azure }: IFakeStoreSetup,
  check: (outcome: IOutcome) => void | Promise<void>,
  setup: { production?: boolean } = {}
): Promise<void> {
  const printed: string[] = [];
  const streams = [process.stdout, process.stderr];
  const writes = streams.map((stream) => stream.write);
  const fakeStore: IFakeAzureSetup = {
    ...azure,
    vault: store,
    env: { ...CLI, ...env },
    answer: (request, count) => answer?.(request, count) ?? findSetting(request.url, settings)
  };
  await withFakeAzure(fakeStore, async (fake) => {
    await withFakeHeft(
      new AppConfigurationPlugin(),
      options,
      {},
      async (heft) => {
        for (const stream of streams) stream.write = ((text: string) => printed.push(String(text)) > 0) as typeof stream.write;
        let thrown: unknown;
        try {
          await heft.run().catch((reason: unknown) => (thrown = reason));
        } finally {
          streams.forEach((stream, index) => (stream.write = writes[index]));
        }
        // With --debug, Heft prints the stack. Other tools print the cause.
        const { message = '', stack = '', cause } = (thrown ?? {}) as Error;
        expect(cause).toBeUndefined();
        expect([...printed, stack, ...heft.lines, ...heft.errors, ...heft.warnings].join('\n')).not.toMatch(PRIVATE);
        await check({ error: [...(message ? [message] : []), ...heft.errors].join('\n'), lines: [...heft.lines], azure: fake, heft });
      },
      setup
    );
  });
}

const fail = (status: number, body: unknown = {}, headers: Record<string, string> = {}): IFakeStoreSetup => ({
  answer: () => ({ status, body, headers })
});

/** What App Configuration sends. The title is made up, to show that it is not printed. */
const refusal = (code: string): unknown => ({ type: `https://azconfig.io/errors/${code}`, title: VALUE, status: 403 });

describe('loading', () => {
  for (const production of [false, true]) {
    it(`sets the variables in a ${production ? 'production' : 'development'} build, and prints only names`, async () => {
      const options = { endpoint: `${STORE}/`, settings: { AC_TOKEN: 'Api:Url', AC_OTHER: 'Other/Key' } };
      await run(
        options,
        {},
        ({ error, lines, azure }) => {
          expect(error).toBe('');
          expect(process.env.AC_TOKEN).toBe(VALUE);
          expect(process.env.AC_OTHER).toBe(OTHER);
          expect(lines).toEqual([`Loaded from ${STORE}: AC_TOKEN, AC_OTHER`]);
          expect(azure.commands()).toEqual(['account get-access-token --output json --resource https://appconfig.azure.com']);
          expect(azure.requests.map(({ url }) => url)).toEqual([
            `${STORE}/kv/Api%3AUrl?${VERSION}`,
            `${STORE}/kv/Other%2FKey?${VERSION}`
          ]);
          expect(azure.requests[0].headers.accept).toContain('application/vnd.microsoft.appconfig.kv+json');
          expect(azure.requests[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
          expect(azure.refused).toEqual([]);
        },
        { production }
      );
    });
  }

  it('finds the sign-in of the Azure CLI without AZURE_TOKEN_CREDENTIALS', async () => {
    await run(OPTIONS, { env: { AZURE_TOKEN_CREDENTIALS: '' } }, ({ error, azure }) => {
      expect(error).toBe('');
      expect(process.env.AC_TOKEN).toBe(VALUE);
      expect([...new Set(azure.refused)]).toEqual([METADATA]);
    });
  });

  for (const [store, resource] of [
    ['https://contoso.azconfig.azure.us', 'https://appconfig.azure.us'],
    ['https://contoso.azconfig.azure.cn', 'https://appconfig.azure.cn']
  ]) {
    it(`asks for a token for ${resource}`, async () => {
      await run({ ...OPTIONS, endpoint: store }, { store }, ({ error, azure }) => {
        expect(error).toBe('');
        expect(process.env.AC_TOKEN).toBe(VALUE);
        expect(azure.commands()).toEqual([`account get-access-token --output json --resource ${resource}`]);
      });
    });
  }

  for (const [store, host] of [
    [STORE, 'login.microsoftonline.com'],
    ['https://contoso.azconfig.azure.us', 'login.microsoftonline.us'],
    // Microsoft's library uses this name of login.chinacloudapi.cn.
    ['https://contoso.azconfig.azure.cn', 'login.partner.microsoftonline.cn']
  ]) {
    it(`sends the AZURE_ variables to ${host} only`, async () => {
      const env = {
        AZURE_TOKEN_CREDENTIALS: 'EnvironmentCredential',
        AZURE_TENANT_ID: TENANT,
        AZURE_CLIENT_ID: REQUEST_ID,
        AZURE_CLIENT_SECRET: 'client-secret-value',
        // The cloud of the store decides.
        AZURE_AUTHORITY_HOST: 'https://login.example.com'
      };
      await run({ ...OPTIONS, endpoint: store }, { store, env }, ({ error, azure }) => {
        expect(error).toMatch(/^Could not sign in to Azure\. If AZURE_ variables are set/);
        expect([...new Set(azure.refused)]).toEqual([host]);
        expect(azure.requests).toEqual([]);
      });
    }, 90_000);
  }
});

describe('overwrite', () => {
  const both: IAppConfigurationPluginOptions = { endpoint: STORE, settings: { AC_TOKEN: 'Api:Url', AC_OTHER: 'Other/Key' } };

  it('keeps a variable that has a value, and does not ask for its setting', async () => {
    await run(both, { env: { AC_TOKEN: 'mine' } }, ({ error, lines, azure }) => {
      expect(error).toBe('');
      expect(process.env.AC_TOKEN).toBe('mine');
      expect(process.env.AC_OTHER).toBe(OTHER);
      expect(lines).toEqual(['Kept the value that is already set: AC_TOKEN', `Loaded from ${STORE}: AC_OTHER`]);
      expect(azure.requests).toHaveLength(1);
    });
  });

  it('needs no sign-in when every variable has a value', async () => {
    await run(OPTIONS, { env: { AC_TOKEN: 'mine' }, az: null }, ({ error, azure }) => {
      expect(error).toBe('');
      expect([...azure.commands(), ...azure.requests, ...azure.refused]).toEqual([]);
    });
  });

  for (const overwrite of [false, true]) {
    it(`loads a variable that is set but empty, with overwrite ${overwrite}`, async () => {
      await run({ ...OPTIONS, overwrite }, { env: { AC_TOKEN: '' } }, ({ error, lines }) => {
        expect(error).toBe('');
        expect(process.env.AC_TOKEN).toBe(VALUE);
        expect(lines).toEqual([`Loaded from ${STORE}: AC_TOKEN`]);
      });
    });
  }

  it('does not take a name that every object has for a variable that is set', async () => {
    await run({ ...OPTIONS, settings: { constructor: 'Api:Url' } as unknown as Record<string, string> }, {}, ({ error, lines }) => {
      expect(error).toBe('');
      expect(lines).toEqual([`Loaded from ${STORE}: constructor`]);
      expect(process.env.constructor).toBe(VALUE);
    });
  });

  it('replaces a value when it is true', async () => {
    await run({ ...OPTIONS, overwrite: true }, { env: { AC_TOKEN: 'mine' } }, ({ error }) => {
      expect(error).toBe('');
      expect(process.env.AC_TOKEN).toBe(VALUE);
    });
  });
});

describe('options', () => {
  for (const options of [undefined, {}, { overwrite: true }]) {
    it(`names the options to set, and passes, with ${JSON.stringify(options)}`, async () => {
      await run(options, {}, ({ error, lines, azure }) => {
        expect(error).toBe('');
        expect(lines).toEqual(['Nothing to load. Set the "endpoint" and "settings" options in config/heft.json.']);
        expect([...azure.commands(), ...azure.requests, ...azure.refused]).toEqual([]);
      });
    });
  }

  it('fails when only one of the two is set', async () => {
    await run({ endpoint: STORE }, {}, ({ error }) => expect(error).toContain('"settings" is not'));
    await run({ settings: { AC_TOKEN: 'Api:Url' } }, {}, ({ error }) => expect(error).toContain('"endpoint" is not'));
  });

  for (const endpoint of [
    '',
    'contoso',
    'contoso.azconfig.io',
    'http://contoso.azconfig.io',
    'https://contoso.azconfig.io:8443',
    'https://contoso.azconfig.io.example.com',
    'https://contoso.azconfig.io.',
    'https://example.com/contoso.azconfig.io',
    'https://exampleazconfig.io',
    'https://azconfig.io',
    'https://a.b.azconfig.io',
    'https://contoso.privatelink.azconfig.io',
    'https://contoso.appconfig.azure.com',
    'https://contoso.azconfig.azure.com',
    'https://contoso.vault.azure.net',
    'https://contoso.azconfig.io/kv/not-a-real-value',
    'https://contoso.azconfig.io/?code=not-a-real-value',
    'https://contoso.azconfig.io/#not-a-real-value',
    'https://user:not-a-real-value@contoso.azconfig.io',
    'https://contoso.azconfig.io@example.com',
    'https://contoso.azconfig.io\\@example.com',
    'http://127.0.0.1:8080',
    'https://localhost'
  ]) {
    it(`sends no token to ${JSON.stringify(endpoint)}`, async () => {
      // `run` checks that the message does not have the value.
      await run({ ...OPTIONS, endpoint }, {}, ({ error, azure }) => {
        expect(error).toContain('The "endpoint" option is not the address of an Azure App Configuration store');
        expect([...azure.commands(), ...azure.requests, ...azure.refused]).toEqual([]);
      });
    });
  }

  for (const endpoint of [
    'Endpoint=https://contoso.azconfig.io;Id=abcd;Secret=not-a-real-value',
    'Id=abcd;Secret=not-a-real-value;Endpoint=https://contoso.azconfig.io',
    'Secret=not-a-real-value',
    'https://contoso.azconfig.io;Id=abcd;Secret=not-a-real-value'
  ]) {
    it(`refuses the connection string ${endpoint.slice(0, 20)}…, and does not show it`, async () => {
      await run({ ...OPTIONS, endpoint }, {}, ({ error, azure }) => {
        expect(error).toContain('The "endpoint" option is a connection string');
        expect(error).not.toContain('abcd');
        expect([...azure.commands(), ...azure.requests, ...azure.refused]).toEqual([]);
      });
    });
  }

  const connectionStrings = [
    `Endpoint=${STORE};Id=abcd;Secret=not-a-real-value`,
    'Id=abcd;Secret=not-a-real-value',
    'Secret=not-a-real-value;Id=abcd',
    `secret = not-a-real-value ; ENDPOINT = ${STORE}`
  ];

  for (const key of ['', '.', '..', 'a\nnot-a-real-value', '\0', '\ud800', ...connectionStrings, 42, null, [VALUE]]) {
    it(`does not accept ${JSON.stringify(key).slice(0, 60)} as the key of a setting, or show it`, async () => {
      const settings = { AC_OTHER: 'Other/Key', AC_TOKEN: key } as Record<string, string>;
      await run({ ...OPTIONS, settings }, {}, ({ error, azure }) => {
        expect(error).toContain('In entry 2 of the "settings" option, the second text cannot be the key of a setting');
        expect(error).not.toMatch(/AC_TOKEN|abcd/);
        expect(azure.commands()).toEqual([]);
      });
    });
  }

  for (const label of ['', '\0', 'not-a-real-value\n', '\ud800', ...connectionStrings, 42, null]) {
    it(`does not accept ${JSON.stringify(label)} as the label, or show it`, async () => {
      await run({ ...OPTIONS, label: label as string }, {}, ({ error, azure }) => {
        expect(error).toContain('The "label" option cannot be the label of a setting');
        expect(error).not.toContain('abcd');
        expect(azure.commands()).toEqual([]);
      });
    });
  }

  for (const variable of ['', '1A', 'A-B', 'A=B', 'A B', 'not-a-real-value/value+abc==']) {
    it(`does not accept ${JSON.stringify(variable)} as the name of a variable, or show it`, async () => {
      await run({ ...OPTIONS, settings: { AC_OTHER: 'Other/Key', [variable]: 'UPLOAD_TOKEN' } }, {}, ({ error, azure }) => {
        expect(error).toContain('In entry 2 of the "settings" option, the first text cannot be the name of a variable');
        if (variable) expect(error).not.toContain(variable);
        expect(error).not.toContain('UPLOAD_TOKEN');
        expect(azure.commands()).toEqual([]);
      });
    });
  }

  it('gives no position for a name of digits only, which JavaScript moves to the front', async () => {
    await run({ ...OPTIONS, settings: { AC_OTHER: 'Other/Key', 123456: 'Api:Url' } }, {}, ({ error }) => {
      expect(error).toContain('In an entry of the "settings" option that starts with only digits');
      expect(error).not.toContain('123456');
    });
  });
});

describe('labels and keys', () => {
  it('reads only settings with the label', async () => {
    await run({ ...OPTIONS, label: 'prod' }, {}, ({ error, azure }) => {
      expect(error).toBe('');
      expect(process.env.AC_TOKEN).toBe(`${VALUE} for prod`);
      expect(azure.requests.map(({ url }) => url)).toEqual([`${STORE}/kv/Api%3AUrl?${VERSION}&label=prod`]);
    });
  });

  it('does not use a setting without a label, or with another one, in its place', async () => {
    await run({ ...OPTIONS, label: 'test' }, {}, ({ error }) => {
      expect(error).toContain('does not have the setting "Api:Url" (label "test") for AC_TOKEN (HTTP 404');
      expect(error).toContain('The same key without a label, or with another one, is a different setting.');
    });
    const settings = { 'Api%3AUrl&label=prod': { value: VALUE } };
    await run(OPTIONS, { settings }, ({ error }) => {
      expect(error).toContain('(no label)');
      expect(error).toContain('If it has a label in the store, set the "label" option.');
    });
  });

  for (const key of ['App/Api:Url', '100%', '%2F', '%2e%2e', '../kv/x', 'a?label=x&b#c', 'a b+c', 'a\\b', '.appconfig.x/y', 'naïve-日本-🚀', "it's(*)!", 'a,b', 'id=1;x=secret', 'Secret=x']) {
    it(`asks for ${JSON.stringify(key)} as it is, as a key and as a label`, async () => {
      await run({ endpoint: STORE, settings: { AC_TOKEN: key }, label: key }, { answer: () => ({ body: { value: VALUE } }) }, ({ error, azure }) => {
        expect(error).toBe('');
        const { pathname, searchParams, hash } = new URL(azure.requests[0].url);
        const [, kv, name, ...rest] = pathname.split('/');
        expect([kv, decodeURIComponent(name), rest, hash]).toEqual(['kv', key, [], '']);
        expect([...searchParams]).toEqual([
          ['api-version', '2024-09-01'],
          ['label', key]
        ]);
        expect(azure.requests[0].url).not.toContain('+');
      });
    });
  }
});

describe('a setting that points to something else', () => {
  const uri = `{"uri":"https://contoso.vault.azure.net/secrets/${VALUE}"}`;
  for (const [type, text] of [
    ['application/vnd.microsoft.appconfig.keyvaultref+json;charset=utf-8', '@andrewconnell/heft-key-vault-plugin'],
    ['application/vnd.microsoft.appconfig.keyvaultref+json', '@andrewconnell/heft-key-vault-plugin'],
    ['Application/VND.Microsoft.AppConfig.KeyVaultRef+JSON ; charset=utf-8', '@andrewconnell/heft-key-vault-plugin'],
    ['application/vnd.microsoft.appconfig.ff+json;charset=utf-8', 'is a feature flag'],
    ['application/json; profile="https://azconfig.io/mime-profiles/snapshot-ref"; charset=utf-8', 'is a reference to a snapshot']
  ]) {
    it(`fails for ${type}, sets nothing, and goes on with the others`, async () => {
      const settings = { 'Api%3AUrl': { value: uri, content_type: type } };
      const options = { endpoint: STORE, settings: { AC_TOKEN: 'Api:Url', AC_OTHER: 'missing' } };
      await run(options, { settings }, ({ error }) => {
        expect(error.split('\n')).toEqual([expect.stringContaining(text), expect.stringContaining('"missing"')]);
        expect(error).toContain('the setting "Api:Url" (no label) for AC_TOKEN is a');
        expect(error).not.toContain('vault.azure.net');
        expect(process.env.AC_TOKEN).toBeUndefined();
      });
    });
  }

  for (const type of ['application/json', 'text/plain', 'application/json; profile="https://azconfig.io/mime-profiles/ai/chat-completion"']) {
    it(`sets the text of a setting with the type ${type} as it is`, async () => {
      await run(OPTIONS, { settings: { 'Api%3AUrl': { value: '{ "a": 1 }', content_type: type } } }, ({ error }) => {
        expect(error).toBe('');
        expect(process.env.AC_TOKEN).toBe('{ "a": 1 }');
      });
    });
  }
});

describe('a setting that cannot be used', () => {
  it('fails for each one that is not found, and then sets no variable', async () => {
    const settings = { AC_TOKEN: 'Api:Url', AC_A: 'missing-a', AC_B: 'missing-b' };
    await run({ endpoint: STORE, settings }, {}, ({ error, lines }) => {
      expect(error.split('\n')).toEqual([
        `${STORE} does not have the setting "missing-a" (no label) for AC_A (HTTP 404, request ${REQUEST_ID}). Create it, or correct the "settings" or "label" option in config/heft.json. If it has a label in the store, set the "label" option.`,
        expect.stringContaining('"missing-b" (no label) for AC_B')
      ]);
      expect(process.env.AC_TOKEN).toBeUndefined();
      expect(lines).toEqual([]);
    });
  });

  for (const [value, text] of [
    ['', 'is empty'],
    [undefined, 'has no value'],
    [42, 'has no value'],
    [`${VALUE}\0more`, 'has a zero character']
  ] as const) {
    it(`fails when it ${text} (${typeof value})`, async () => {
      await run(OPTIONS, { settings: { 'Api%3AUrl': { value } } }, ({ error }) => {
        expect(error).toContain(`the setting "Api:Url" (no label) for AC_TOKEN ${text}`);
        expect(process.env.AC_TOKEN).toBeUndefined();
      });
    });
  }

  it('does not show an answer that is not JSON', async () => {
    await run(OPTIONS, { answer: () => ({ body: `<html>${VALUE}` }) }, ({ error }) => expect(error).toContain('has no value'));
  });

  it('says what is missing for each setting that the account may not read', async () => {
    const settings = { AC_TOKEN: 'Api:Url', AC_OTHER: 'Other/Key' };
    await run({ endpoint: STORE, settings }, fail(403, refusal('something-else')), ({ error }) => {
      expect(error).toContain('Could not read the setting "Api:Url" (no label) for AC_TOKEN');
      expect(error).toContain('"App Configuration Data Reader"');
      expect(error).toContain('"Other/Key" (no label) for AC_OTHER');
    });
    // The documentation shows no body for a missing role.
    await run(OPTIONS, fail(403, ''), ({ error }) => expect(error).toContain('"App Configuration Data Reader"'));
  });
});

describe('several answers', () => {
  const settings = { AC_A: 'a', AC_B: 'b', AC_C: 'c' };
  const answers = (...statuses: number[]): IFakeStoreSetup => ({ answer: (_request, count) => ({ status: statuses[count - 1] ?? 500 }) });

  it('reports each setting that the store refuses, also with another status', async () => {
    await run({ endpoint: STORE, settings }, answers(404, 400, 404), ({ error, azure }) => {
      expect(azure.requests).toHaveLength(3);
      expect(error.split('\n')).toEqual([
        expect.stringContaining('"a" (no label) for AC_A (HTTP 404'),
        `Could not read the setting "b" (no label) for AC_B from ${STORE} (HTTP 400, request ${REQUEST_ID}).`,
        expect.stringContaining('"c" (no label) for AC_C (HTTP 404')
      ]);
    });
  });

  it('reports what it found before a failure of the whole store, and then stops', async () => {
    await run({ endpoint: STORE, settings }, answers(404, 401), ({ error, azure }) => {
      expect(azure.requests).toHaveLength(2);
      expect(error.split('\n')).toEqual([expect.stringContaining('"a" (no label) for AC_A'), expect.stringContaining('did not accept the sign-in')]);
      expect(process.env.AC_A).toBeUndefined();
    });
  });
});

describe('a store that does not answer', () => {
  const two: IAppConfigurationPluginOptions = { endpoint: STORE, settings: { AC_TOKEN: 'Api:Url', AC_OTHER: 'Other/Key' } };

  it('says once that the network is not allowed', async () => {
    for (const [code, text] of [
      ['ip-address-rejected', 'does not allow public network access'],
      ['nsp-rejected', 'network security perimeter']
    ]) {
      await run(two, fail(403, refusal(code)), ({ error, azure }) => {
        expect(error).toContain(text);
        expect(azure.requests).toHaveLength(1);
      });
    }
  });

  it('says to use the tenant of the store when the sign-in is for another one, and does not show the answer', async () => {
    const header = {
      'www-authenticate': `HMAC-SHA256, Bearer error="invalid_token", error_description="The access token is from the wrong issuer. ${VALUE}"`
    };
    await run(two, fail(401, '', header), ({ error, azure }) => {
      expect(error).toContain('Sign in to the tenant of the store');
      expect(azure.requests).toHaveLength(1);
    });
  });

  it('waits as long as the store says, and tries again', async () => {
    const answer: IFakeStoreSetup['answer'] = (_request, count) =>
      count === 1 ? { status: 429, headers: { 'retry-after': '7' }, body: VALUE } : count === 2 ? { status: 503 } : undefined;
    await run(OPTIONS, { answer }, ({ error, lines, azure }) => {
      expect(error).toBe('');
      expect(process.env.AC_TOKEN).toBe(VALUE);
      expect(azure.waits).toEqual([7, 5]);
      expect(lines[0]).toBe(`${STORE} is busy (HTTP 429, request ${REQUEST_ID}). Trying again in 7 seconds`);
    });
  });

  it('gives up after four tries, and at once when the wait is long', async () => {
    await run(two, fail(500, VALUE), ({ error, azure }) => {
      expect(error).toBe(`${STORE} answered with an error (HTTP 500, request ${REQUEST_ID}).`);
      expect(azure.requests).toHaveLength(4);
    });
    await run(two, fail(429, {}, { 'retry-after': '3600' }), ({ azure }) => expect(azure.requests).toHaveLength(1));
  });

  it('never follows a redirect with the token', async () => {
    await run(OPTIONS, fail(302, {}, { location: 'https://example.com/' }), ({ error, azure }) => {
      expect(error).toContain('HTTP 302');
      expect(azure.requests).toHaveLength(1);
      expect(azure.refused).toEqual([]);
    });
  });

  it('prints an id only when it looks like one', async () => {
    await run(OPTIONS, fail(400, {}, { 'x-ms-request-id': VALUE }), ({ error }) => expect(error).toContain('(HTTP 400)'));
  });

  it('tries again after a dropped connection', async () => {
    await run(OPTIONS, { answer: (_request, count) => (count === 1 ? { hangUp: true } : undefined) }, ({ error, lines, azure }) => {
      expect(error).toBe('');
      expect(process.env.AC_TOKEN).toBe(VALUE);
      expect(azure.waits).toEqual([5]);
      expect(lines[0]).toMatch(/dropped the connection \(\w+\)\. Trying again in 5 seconds$/);
    });
  });

  it('gives up after four dropped connections', async () => {
    await run(two, { answer: () => ({ hangUp: true }) }, ({ error, azure }) => {
      expect(error).toMatch(/^The connection to https:\/\/contoso\S+ failed \(\w+\)\.$/);
      expect(azure.requests).toHaveLength(4);
    });
  });
});

describe('signing in', () => {
  const noRequest = ({ requests }: IFakeAzure): void => expect(requests).toEqual([]);

  for (const [name, az] of [
    ['the Azure CLI is not installed', null],
    ['nobody is signed in', 'echo "Please run az login to setup account." >&2; exit 1'],
    // Azure Identity puts a part of this in its error.
    ['the Azure CLI prints something else', `echo '${TOKEN}'`]
  ] as const) {
    it(`says what to do when ${name}`, async () => {
      await run(OPTIONS, { az }, ({ error, azure }) => {
        expect(error).toMatch(/^Not signed in to Azure\. .*"az login"/);
        noRequest(azure);
      });
    });
  }

  it('looks in every place, and then says what to do', async () => {
    await run(OPTIONS, { az: null, env: { AZURE_TOKEN_CREDENTIALS: '' } }, ({ error, azure }) => {
      expect(error).toMatch(/^Not signed in to Azure\. /);
      noRequest(azure);
    });
  });

  it("shows Microsoft Entra's error number, and nothing else of the error", async () => {
    await run(OPTIONS, { az: `echo 'ERROR: AADSTS50076: ${VALUE}' >&2; exit 1` }, ({ error }) => {
      expect(error).toMatch(/^Not signed in to Azure \(AADSTS50076\)\. /);
    });
  });

  it('does not use a token that is not one', async () => {
    await run(OPTIONS, { az: azAnswer('not-a-real-value, and more') }, ({ error, azure }) => {
      expect(error).toContain('is not a token');
      noRequest(azure);
    });
  });

  it('names AZURE_TOKEN_CREDENTIALS when its value is wrong, and does not show the value', async () => {
    await run(OPTIONS, { env: { AZURE_TOKEN_CREDENTIALS: VALUE } }, ({ error, azure }) => {
      expect(error).toContain('the AZURE_TOKEN_CREDENTIALS variable');
      noRequest(azure);
    });
  });
});

// Heft runs the task in each round of watch mode, with the same hook.
describe('watch mode', () => {
  it('loads once', async () => {
    await run({ ...OPTIONS, overwrite: true }, {}, async ({ azure, heft }) => {
      await heft.run();
      expect(heft.lines).toEqual([]);
      expect(azure.requests).toHaveLength(1);
      expect(azure.commands()).toHaveLength(1);
    });
  });

  it('says once that there is nothing to load', async () => {
    await run(undefined, {}, async ({ heft }) => {
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });

  it('tries again in the next round after a failure', async () => {
    const answer: IFakeStoreSetup['answer'] = (_request, count) => (count === 1 ? { status: 404 } : undefined);
    await run(OPTIONS, { answer }, async ({ error, heft }) => {
      expect(error).toContain('does not have');
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(process.env.AC_TOKEN).toBe(VALUE);
    });
  });
});
