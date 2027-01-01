import KeyVaultPlugin, { type IKeyVaultPluginOptions } from './KeyVaultPlugin.js';
import { azAnswer, METADATA, REQUEST_ID, TOKEN, VAULT, withFakeAzure, type IFakeAzure, type IFakeAzureSetup } from './fakeAzure.spec.util.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';

const SECRET: string = 'not-a-real-secret';
const OTHER: string = 'also-not-a-real-secret\nwith "two" lines = $HOME';
const OPTIONS: IKeyVaultPluginOptions = { vaultUrl: VAULT, secrets: { KV_TOKEN: 'upload-token' } };
const SECRETS: Record<string, unknown> = { 'upload-token': SECRET, 'other-key': OTHER };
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

/** What must never be in a message: the secrets, the token, and parts of them. */
const PRIVATE: RegExp = /not-a-real-secret|fake-(header|payload|signature)|client-secret-value/;

/** One build. No message, and nothing that the process prints, may hold a secret or the token. */
async function run(
  options: IKeyVaultPluginOptions | undefined,
  azure: IFakeAzureSetup,
  check: (outcome: IOutcome) => void | Promise<void>,
  setup: { production?: boolean } = {}
): Promise<void> {
  const printed: string[] = [];
  const streams = [process.stdout, process.stderr];
  const writes = streams.map((stream) => stream.write);
  await withFakeAzure({ secrets: SECRETS, ...azure, env: { ...CLI, ...azure.env } }, async (fake) => {
    await withFakeHeft(
      new KeyVaultPlugin(),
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

const fail = (status: number, body: unknown = {}, headers: Record<string, string> = {}): IFakeAzureSetup => ({
  answer: () => ({ status, body, headers })
});

/** What Key Vault sends. The message is made up, to show that it is not printed. */
const refusal = (code: string): unknown => ({ error: { code: 'Forbidden', message: SECRET, innererror: { code } } });

describe('loading', () => {
  for (const production of [false, true]) {
    it(`sets the variables in a ${production ? 'production' : 'development'} build, and prints only names`, async () => {
      const options = { vaultUrl: `${VAULT}/`, secrets: { KV_TOKEN: 'upload-token', KV_OTHER: 'other-key' } };
      await run(
        options,
        {},
        ({ error, lines, azure }) => {
          expect(error).toBe('');
          expect(process.env.KV_TOKEN).toBe(SECRET);
          expect(process.env.KV_OTHER).toBe(OTHER);
          expect(lines).toEqual([`Loaded from ${VAULT}: KV_TOKEN, KV_OTHER`]);
          expect(azure.commands()).toEqual(['account get-access-token --output json --resource https://vault.azure.net']);
          expect(azure.requests.map(({ url }) => url)).toEqual([
            `${VAULT}/secrets/upload-token?api-version=7.6`,
            `${VAULT}/secrets/other-key?api-version=7.6`
          ]);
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
      expect(process.env.KV_TOKEN).toBe(SECRET);
      expect([...new Set(azure.refused)]).toEqual([METADATA]);
    });
  });

  for (const [vault, resource] of [
    ['https://contoso.vault.usgovcloudapi.net', 'https://vault.usgovcloudapi.net'],
    ['https://contoso.vault.azure.cn', 'https://vault.azure.cn']
  ]) {
    it(`asks for a token for ${resource}`, async () => {
      await run({ ...OPTIONS, vaultUrl: vault }, { vault }, ({ error, azure }) => {
        expect(error).toBe('');
        expect(process.env.KV_TOKEN).toBe(SECRET);
        expect(azure.commands()).toEqual([`account get-access-token --output json --resource ${resource}`]);
      });
    });
  }

  for (const [vault, host] of [
    [VAULT, 'login.microsoftonline.com'],
    ['https://contoso.vault.usgovcloudapi.net', 'login.microsoftonline.us'],
    // Microsoft's library uses this name of login.chinacloudapi.cn.
    ['https://contoso.vault.azure.cn', 'login.partner.microsoftonline.cn']
  ]) {
    it(`sends the AZURE_ variables to ${host} only`, async () => {
      const env = {
        AZURE_TOKEN_CREDENTIALS: 'EnvironmentCredential',
        AZURE_TENANT_ID: TENANT,
        AZURE_CLIENT_ID: REQUEST_ID,
        AZURE_CLIENT_SECRET: 'client-secret-value',
        // The cloud of the vault decides.
        AZURE_AUTHORITY_HOST: 'https://login.example.com'
      };
      await run({ ...OPTIONS, vaultUrl: vault }, { vault, env }, ({ error, azure }) => {
        expect(error).toMatch(/^Could not sign in to Azure\. If AZURE_ variables are set/);
        expect([...new Set(azure.refused)]).toEqual([host]);
        expect(azure.requests).toEqual([]);
      });
    }, 90_000);
  }
});

describe('overwrite', () => {
  const both: IKeyVaultPluginOptions = { vaultUrl: VAULT, secrets: { KV_TOKEN: 'upload-token', KV_OTHER: 'other-key' } };

  it('keeps a variable that has a value, and does not ask for its secret', async () => {
    await run(both, { env: { KV_TOKEN: 'mine' } }, ({ error, lines, azure }) => {
      expect(error).toBe('');
      expect(process.env.KV_TOKEN).toBe('mine');
      expect(process.env.KV_OTHER).toBe(OTHER);
      expect(lines).toEqual(['Kept the value that is already set: KV_TOKEN', `Loaded from ${VAULT}: KV_OTHER`]);
      expect(azure.requests).toHaveLength(1);
    });
  });

  it('needs no sign-in when every variable has a value', async () => {
    await run(OPTIONS, { env: { KV_TOKEN: 'mine' }, az: null }, ({ error, azure }) => {
      expect(error).toBe('');
      expect([...azure.commands(), ...azure.requests, ...azure.refused]).toEqual([]);
    });
  });

  for (const overwrite of [false, true]) {
    it(`loads a variable that is set but empty, with overwrite ${overwrite}`, async () => {
      await run({ ...OPTIONS, overwrite }, { env: { KV_TOKEN: '' } }, ({ error, lines }) => {
        expect(error).toBe('');
        expect(process.env.KV_TOKEN).toBe(SECRET);
        expect(lines).toEqual([`Loaded from ${VAULT}: KV_TOKEN`]);
      });
    });
  }

  it('does not take a name that every object has for a variable that is set', async () => {
    await run({ ...OPTIONS, secrets: { constructor: 'upload-token' } as unknown as Record<string, string> }, {}, ({ error, lines }) => {
      expect(error).toBe('');
      expect(lines).toEqual([`Loaded from ${VAULT}: constructor`]);
      expect(process.env.constructor).toBe(SECRET);
    });
  });

  it('replaces a value when it is true', async () => {
    await run({ ...OPTIONS, overwrite: true }, { env: { KV_TOKEN: 'mine' } }, ({ error }) => {
      expect(error).toBe('');
      expect(process.env.KV_TOKEN).toBe(SECRET);
    });
  });
});

describe('options', () => {
  for (const options of [undefined, {}, { overwrite: true }]) {
    it(`names the options to set, and passes, with ${JSON.stringify(options)}`, async () => {
      await run(options, {}, ({ error, lines, azure }) => {
        expect(error).toBe('');
        expect(lines).toEqual(['Nothing to load. Set the "vaultUrl" and "secrets" options in config/heft.json.']);
        expect([...azure.commands(), ...azure.requests, ...azure.refused]).toEqual([]);
      });
    });
  }

  it('fails when only one of the two is set', async () => {
    await run({ vaultUrl: VAULT }, {}, ({ error }) => expect(error).toContain('"secrets" is not'));
    await run({ secrets: { KV_TOKEN: 'upload-token' } }, {}, ({ error }) => expect(error).toContain('"vaultUrl" is not'));
  });

  for (const vaultUrl of [
    '',
    'contoso',
    'contoso.vault.azure.net',
    'http://contoso.vault.azure.net',
    'https://contoso.vault.azure.net:8443',
    'https://contoso.vault.azure.net.example.com',
    'https://contoso.vault.azure.net.',
    'https://example.com/contoso.vault.azure.net',
    'https://examplevault.azure.net',
    'https://vault.azure.net',
    'https://a.b.vault.azure.net',
    'https://contoso.managedhsm.azure.net',
    'https://contoso.vault.azure.net/secrets/not-a-real-secret',
    'https://contoso.vault.azure.net/?code=not-a-real-secret',
    'https://contoso.vault.azure.net/#not-a-real-secret',
    'https://user:not-a-real-secret@contoso.vault.azure.net',
    'https://contoso.vault.azure.net@example.com',
    'https://contoso.vault.azure.net\\@example.com',
    'http://127.0.0.1:8080',
    'https://localhost'
  ]) {
    it(`sends no token to ${JSON.stringify(vaultUrl)}`, async () => {
      // `run` checks that the message does not have the value.
      await run({ ...OPTIONS, vaultUrl }, {}, ({ error, azure }) => {
        expect(error).toContain('The "vaultUrl" option is not the address of an Azure Key Vault');
        expect([...azure.commands(), ...azure.requests, ...azure.refused]).toEqual([]);
      });
    });
  }

  for (const secret of ['', 'not-a-real-secret!', `${VAULT}/secrets/not-a-real-secret`, '../keys/x', 'name/version', 'a'.repeat(128), 42, null, [SECRET]]) {
    it(`does not accept ${JSON.stringify(secret)?.slice(0, 60)} as the name of a secret, or show it`, async () => {
      const secrets = { KV_OTHER: 'other-key', KV_TOKEN: secret } as Record<string, string>;
      await run({ ...OPTIONS, secrets }, {}, ({ error, azure }) => {
        expect(error).toContain('In entry 2 of the "secrets" option, the second text cannot be the name of a secret');
        expect(error).not.toContain('KV_TOKEN');
        expect(azure.commands()).toEqual([]);
      });
    });
  }

  for (const variable of ['', '1A', 'A-B', 'A=B', 'A B', 'not-a-real-secret/value+abc==']) {
    it(`does not accept ${JSON.stringify(variable)} as the name of a variable, or show it`, async () => {
      await run({ ...OPTIONS, secrets: { KV_OTHER: 'other-key', [variable]: 'UPLOAD_TOKEN' } }, {}, ({ error, azure }) => {
        expect(error).toContain('In entry 2 of the "secrets" option, the first text cannot be the name of a variable');
        if (variable) expect(error).not.toContain(variable);
        expect(error).not.toContain('UPLOAD_TOKEN');
        expect(azure.commands()).toEqual([]);
      });
    });
  }

  it('gives no position for a name of digits only, which JavaScript moves to the front', async () => {
    await run({ ...OPTIONS, secrets: { KV_OTHER: 'other-key', 123456: 'upload-token' } }, {}, ({ error }) => {
      expect(error).toContain('In an entry of the "secrets" option that starts with only digits');
      expect(error).not.toContain('123456');
    });
  });

  it('shows neither side when a secret that looks like a variable is on the wrong side', async () => {
    await run({ ...OPTIONS, secrets: { s3cr3tvalue: 'UPLOAD_TOKEN' } }, {}, ({ error }) => {
      expect(error).toContain('In entry 1 of the "secrets" option');
      expect(error).not.toMatch(/s3cr3tvalue|UPLOAD_TOKEN/);
    });
  });
});

describe('a secret that cannot be used', () => {
  it('fails for each one that is not found, and then sets no variable', async () => {
    const secrets = { KV_TOKEN: 'upload-token', KV_A: 'missing-a', KV_B: 'missing-b' };
    await run({ vaultUrl: VAULT, secrets }, {}, ({ error, lines }) => {
      expect(error.split('\n')).toEqual([
        `${VAULT} does not have the secret "missing-a" for KV_A (HTTP 404, request ${REQUEST_ID}). Create it, or correct its name in the "secrets" option in config/heft.json.`,
        expect.stringContaining('"missing-b" for KV_B')
      ]);
      expect(process.env.KV_TOKEN).toBeUndefined();
      expect(lines).toEqual([]);
    });
  });

  for (const [value, text] of [
    ['', 'is empty'],
    [undefined, 'has no value'],
    [42, 'has no value'],
    [`${SECRET}\0more`, 'has a zero character']
  ] as const) {
    it(`fails when it ${text} (${typeof value})`, async () => {
      await run(OPTIONS, { secrets: { 'upload-token': value } }, ({ error }) => {
        expect(error).toContain(`the secret "upload-token" for KV_TOKEN ${text}`);
        expect(process.env.KV_TOKEN).toBeUndefined();
      });
    });
  }

  it('does not show an answer that is not JSON', async () => {
    await run(OPTIONS, { answer: () => ({ body: `<html>${SECRET}` }) }, ({ error }) => expect(error).toContain('has no value'));
  });

  it('says what is missing for each secret that the account may not read', async () => {
    const secrets = { KV_TOKEN: 'upload-token', KV_OTHER: 'other-key' };
    await run({ vaultUrl: VAULT, secrets }, fail(403, refusal('ForbiddenByRbac')), ({ error }) => {
      expect(error).toContain('Could not read the secret "upload-token" for KV_TOKEN');
      expect(error).toContain('"Key Vault Secrets User"');
      expect(error).toContain('"other-key" for KV_OTHER');
    });
    await run(OPTIONS, fail(403, refusal('SecretDisabled')), ({ error }) => expect(error).toContain('The secret is disabled'));
  });
});

describe('several answers', () => {
  const secrets = { KV_A: 'a', KV_B: 'b', KV_C: 'c' };
  const answers = (...statuses: number[]): IFakeAzureSetup => ({ answer: (_request, count) => ({ status: statuses[count - 1] ?? 500 }) });

  it('reports each secret that the vault refuses, also with another status', async () => {
    await run({ vaultUrl: VAULT, secrets }, answers(404, 400, 404), ({ error, azure }) => {
      expect(azure.requests).toHaveLength(3);
      expect(error.split('\n')).toEqual([
        expect.stringContaining('"a" for KV_A (HTTP 404'),
        `Could not read the secret "b" for KV_B from ${VAULT} (HTTP 400, request ${REQUEST_ID}).`,
        expect.stringContaining('"c" for KV_C (HTTP 404')
      ]);
    });
  });

  it('reports what it found before a failure of the whole vault, and then stops', async () => {
    await run({ vaultUrl: VAULT, secrets }, answers(404, 401), ({ error, azure }) => {
      expect(azure.requests).toHaveLength(2);
      expect(error.split('\n')).toEqual([expect.stringContaining('"a" for KV_A'), expect.stringContaining('did not accept the sign-in')]);
      expect(process.env.KV_A).toBeUndefined();
    });
  });
});

describe('a vault that does not answer', () => {
  const two: IKeyVaultPluginOptions = { vaultUrl: VAULT, secrets: { KV_TOKEN: 'upload-token', KV_OTHER: 'other-key' } };

  it('says once that the network is not allowed', async () => {
    for (const [code, text] of [
      ['ForbiddenByFirewall', 'firewall'],
      ['ForbiddenByConnection', 'private connections']
    ]) {
      await run(two, fail(403, refusal(code)), ({ error, azure }) => {
        expect(error).toContain(text);
        expect(azure.requests).toHaveLength(1);
      });
    }
  });

  it('names the tenant of the vault when the sign-in is for another one', async () => {
    const header = (tenant: string): Record<string, string> => ({
      'www-authenticate': `Bearer authorization="https://login.microsoftonline.com/${tenant}", resource="https://vault.azure.net"`
    });
    await run(two, fail(401, {}, header(TENANT)), ({ error, azure }) => {
      expect(error).toContain(`az login --tenant ${TENANT}`);
      expect(azure.requests).toHaveLength(1);
    });
    await run(OPTIONS, fail(401, {}, header(SECRET)), ({ error }) => expect(error).toContain('to the tenant of the vault'));
  });

  it('waits as long as the vault says, and tries again', async () => {
    const answer: IFakeAzureSetup['answer'] = (_request, count) =>
      count === 1 ? { status: 429, headers: { 'retry-after': '7' }, body: SECRET } : count === 2 ? { status: 503 } : undefined;
    await run(OPTIONS, { answer }, ({ error, lines, azure }) => {
      expect(error).toBe('');
      expect(process.env.KV_TOKEN).toBe(SECRET);
      expect(azure.waits).toEqual([7, 5]);
      expect(lines[0]).toBe(`${VAULT} is busy (HTTP 429, request ${REQUEST_ID}). Trying again in 7 seconds`);
    });
  });

  it('gives up after four tries, and at once when the wait is long', async () => {
    await run(two, fail(500, SECRET), ({ error, azure }) => {
      expect(error).toBe(`${VAULT} answered with an error (HTTP 500, request ${REQUEST_ID}).`);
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
    await run(OPTIONS, fail(400, {}, { 'x-ms-request-id': SECRET }), ({ error }) => expect(error).toContain('(HTTP 400)'));
  });

  it('tries again after a dropped connection', async () => {
    await run(OPTIONS, { answer: (_request, count) => (count === 1 ? { hangUp: true } : undefined) }, ({ error, lines, azure }) => {
      expect(error).toBe('');
      expect(process.env.KV_TOKEN).toBe(SECRET);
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
    await run(OPTIONS, { az: `echo 'ERROR: AADSTS50076: ${SECRET}' >&2; exit 1` }, ({ error }) => {
      expect(error).toMatch(/^Not signed in to Azure \(AADSTS50076\)\. /);
    });
  });

  it('does not use a token that is not one', async () => {
    await run(OPTIONS, { az: azAnswer('not-a-real-secret, and more') }, ({ error, azure }) => {
      expect(error).toContain('is not a token');
      noRequest(azure);
    });
  });

  it('names AZURE_TOKEN_CREDENTIALS when its value is wrong, and does not show the value', async () => {
    await run(OPTIONS, { env: { AZURE_TOKEN_CREDENTIALS: SECRET } }, ({ error, azure }) => {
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
    const answer: IFakeAzureSetup['answer'] = (_request, count) => (count === 1 ? { status: 404 } : undefined);
    await run(OPTIONS, { answer }, async ({ error, heft }) => {
      expect(error).toContain('does not have');
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(process.env.KV_TOKEN).toBe(SECRET);
    });
  });
});
