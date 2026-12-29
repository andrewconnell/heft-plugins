import webpack from 'webpack';
import { toJson } from './toJson.js';

/** What a reader of the file gets. */
const read = (config: unknown, env: Record<string, string> = {}): any => JSON.parse(toJson(config, env)); // reason: each test knows the shape

describe('toJson', () => {
  it('keeps plain data as it is', () => {
    const config = { mode: 'production', devtool: false, output: { filename: '[name].js' }, resolve: { extensions: ['.js'] }, bail: null };
    expect(read(config)).toEqual(config);
    expect(read([config, config.output])).toEqual([config, '[see $[0].output]']);
  });

  it('names functions and classes, and never writes their source', () => {
    class Resolver {}
    const text = toJson({ a: function pick() { return 'inner-text'; }, b: [() => 1], c: Resolver }, {});
    expect(JSON.parse(text)).toEqual({ a: '[function pick]', b: ['[function]'], c: '[class Resolver]' });
    expect(text).not.toContain('inner-text');
  });

  it('writes what JSON does not have as text', () => {
    expect(
      read({
        test: /\.s?css$/i,
        nothing: undefined,
        big: 10n,
        boxed: new String('text'),
        symbol: Symbol('mark'),
        limit: Infinity,
        none: NaN,
        date: new Date(0),
        invalid: new Date(NaN),
        bytes: Buffer.from('abc'),
        map: new Map<unknown, unknown>([['a', 1], [/b/, 2]]),
        set: new Set(['x'])
      })
    ).toEqual({
      test: '/\\.s?css$/i',
      nothing: '[undefined]',
      big: '[BigInt 10]',
      boxed: 'text',
      symbol: '[Symbol(mark)]',
      limit: '[Infinity]',
      none: '[NaN]',
      date: '[Date 1970-01-01T00:00:00.000Z]',
      invalid: '[Date invalid]',
      bytes: '[Buffer, 3 bytes]',
      map: { $class: 'Map', entries: [['a', 1], ['/b/', 2]] },
      set: { $class: 'Set', values: ['x'] }
    });
  });

  it('names plugins and shows their settings, but not the objects they work with', () => {
    class Terminal {
      public colors: boolean = true;
    }
    class ReportPlugin {
      public options: object = { terminal: new Terminal(), file: 'a.html', names: new Set(['b']) };
      public apply(): void {}
    }
    expect(read({ plugins: [new ReportPlugin(), new webpack.HotModuleReplacementPlugin()] })).toEqual({
      plugins: [
        {
          $class: 'ReportPlugin',
          options: { terminal: '[Terminal]', file: 'a.html', names: { $class: 'Set', values: ['b'] } }
        },
        expect.objectContaining({ $class: 'HotModuleReplacementPlugin' })
      ]
    });
  });

  it('writes an object once, and then says where it is', () => {
    const shared = { a: 1 };
    const config: Record<string, unknown> = { first: shared, 'second-one': { shared }, list: [shared], empty: [[], []] };
    config['self'] = config;
    config['deep'] = { back: config['second-one'] };
    expect(read(config)).toEqual({
      first: { a: 1 },
      'second-one': { shared: '[see $.first]' },
      list: ['[see $.first]'],
      empty: [[], []],
      self: '[see $]',
      deep: { back: '[see $["second-one"]]' }
    });
  });

  it('does not run getters, and survives a value that cannot be read', () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    const config = {
      get port(): number {
        throw new Error('ran');
      },
      proxy,
      after: 1
    };
    expect(read(config)).toEqual({ port: '[getter]', proxy: '[unreadable]', after: 1 });
  });

  it('keeps every key of a Map, and points only to places that are in the file', () => {
    const key = { x: 1 };
    const config = { names: new Map([['a', 1]]), objects: new Map([[key, 'v']]), later: key };
    expect(read(config)).toEqual({
      names: { $class: 'Map', a: 1 },
      objects: { $class: 'Map', entries: [[{ x: 1 }, 'v']] },
      later: '[see $.objects.entries[0][0]]'
    });
  });

  it('keeps two keys that become the same text', () => {
    expect(read({ 'a-abc123xyz': 1, 'a-[hidden]': 2 }, { TOKEN: 'abc123xyz' })).toEqual({ 'a-[hidden]': 1, 'a-[hidden] #2': 2 });
  });

  it('keeps a key named __proto__', () => {
    expect(toJson(JSON.parse('{"__proto__":{"a":1}}'), {})).toContain('"__proto__"');
  });
});

describe('toJson hides secrets', () => {
  const SECRET = 'S3cr3tVal';
  const PLUGIN = (definitions: Record<string, any>): object => new webpack.DefinePlugin(definitions); // reason: webpack's own type is not exported

  it('in the values that DefinePlugin and EnvironmentPlugin put into the bundle', () => {
    const text = toJson(
      {
        plugins: [
          PLUGIN({ DEBUG: true, ENDPOINT: JSON.stringify(SECRET), PIN: 90210, 'process.env': { OTHER: SECRET } }),
          new webpack.EnvironmentPlugin({ PLAIN: SECRET })
        ]
      },
      {}
    );
    expect(text).not.toMatch(/S3cr3tVal|90210/);
    const { plugins } = JSON.parse(text);
    expect(plugins[0]).toEqual({
      $class: 'DefinePlugin',
      definitions: { DEBUG: true, ENDPOINT: '[hidden]', PIN: '[hidden]', 'process.env': { OTHER: '[hidden]' } }
    });
    expect(plugins[1]).toMatchObject({ $class: 'EnvironmentPlugin', keys: ['PLAIN'], defaultValues: { PLAIN: '[hidden]' } });
  });

  it('but shows NODE_ENV when it is development or production', () => {
    const shown = { 'process.env.NODE_ENV': '"production"', 'process.env': { NODE_ENV: '"development"' } };
    expect(read(PLUGIN(shown))).toEqual({ $class: 'DefinePlugin', definitions: shown });
    expect(read(PLUGIN({ NODE_ENV: `"production ${SECRET}"`, MODE: '"production"' }))).toMatchObject({
      definitions: { NODE_ENV: '[hidden]', MODE: '[hidden]' }
    });
  });

  it('when the same object is also somewhere else', () => {
    const definitions = { ENDPOINT: SECRET };
    expect(toJson({ infrastructure: definitions, plugins: [PLUGIN(definitions)] }, {})).not.toContain(SECRET);
  });

  it.each([
    'authToken', 'clientSecret', 'Authorization', 'Cookie', 'cert', 'password', 'dbpassword', 'passcode', 'jwt', 'bearer',
    'apiKey', 'api-key', 'apikey', 'apiKeys', 'API_KEY_2', 'key', 'Ocp-Apim-Subscription-Key', 'x-functions-key', 'subscriptionKey',
    'functionKey', 'masterKey', 'storageKey', 'licenseKey', 'adminKey', 'sasUrl', 'connectionString', 'env', 'processEnv'
  ])('under the name %s', (name) => {
    const config = { text: { [name]: SECRET }, list: { [name]: [SECRET, 123456] }, deep: { [name]: { a: SECRET } }, map: new Map([[name, SECRET]]) };
    expect(read(config)).toEqual({
      text: { [name]: '[hidden]' },
      list: { [name]: ['[hidden]', '[hidden]'] },
      deep: { [name]: { a: '[hidden]' } },
      map: { $class: 'Map', [name]: '[hidden]' }
    });
  });

  it('in a value whose name is beside it', () => {
    const headers = [
      { key: 'Authorization', value: SECRET },
      { name: 'apiKey', value: SECRET },
      { key: 'Accept', value: 'json' }
    ];
    expect(read({ headers })).toEqual({
      headers: [{ key: 'Authorization', value: '[hidden]' }, { name: 'apiKey', value: '[hidden]' }, headers[2]]
    });
  });

  it.each([
    `Server=x;Password=aa ${SECRET};`,
    `{"password":"aa,${SECRET}"}`,
    JSON.stringify(JSON.stringify({ token: SECRET })),
    `AccountName=me;AccountKey=${SECRET}==;Suffix=x`,
    `Authorization: ${SECRET}`,
    `Cookie: a=${SECRET}`,
    `Bearer ${SECRET}`,
    `Basic ${SECRET}==`,
    `/api/run?code=${SECRET}`,
    `-----BEGIN PRIVATE KEY-----\n${SECRET}`
  ])('by hiding all of the text %s', (text) => {
    expect(read({ text, list: [text] })).toEqual({ text: '[hidden]', list: ['[hidden]'] });
  });

  it('in an address, and keeps the rest of it', () => {
    expect(
      read([
        `https://me:p@${SECRET}@example.com/feed`,
        `https://example.com/run?code=${SECRET}`,
        `https://example.com/a?sv=1&sig=${SECRET}`,
        `see https://${SECRET}@example.com/feed?x=1 now`,
        `//me:${SECRET}@example.com/feed`,
        `HTTPS://example.com/a?x=${SECRET}`,
        `https://example.com/#/route?x=${SECRET}`
      ])
    ).toEqual([
      'https://[hidden]@example.com/feed',
      'https://example.com/run?[hidden]',
      'https://example.com/a?[hidden]',
      'see https://[hidden]@example.com/feed?[hidden] now',
      '//[hidden]@example.com/feed',
      'HTTPS://example.com/a?[hidden]',
      'https://example.com/#/route?[hidden]'
    ]);
  });

  it('beside a key and a name, when either one is telling', () => {
    expect(read([{ key: 'x', name: 'apiKey', value: SECRET }, { key: 'apiKey', name: 'x', value: SECRET }])).toEqual([
      { key: 'x', name: 'apiKey', value: '[hidden]' },
      { key: 'apiKey', name: 'x', value: '[hidden]' }
    ]);
  });

  it('in settings such as certs and oauth', () => {
    expect(read({ certs: [SECRET], oauth: SECRET })).toEqual({ certs: ['[hidden]'], oauth: '[hidden]' });
  });

  it('in a long list of addresses without spaces, in a moment', () => {
    const text = 'https://example.com/a,'.repeat(20_000);
    const start = performance.now();
    expect(read([text])).toEqual([text]);
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  it('and shows the module names of ProvidePlugin, which has the same setting as DefinePlugin', () => {
    const plugins = [new webpack.ProvidePlugin({ $: 'jquery' }), new webpack.DefinePlugin({ FLAG: '"x"' })];
    expect(read({ plugins }).plugins).toEqual([
      { $class: 'ProvidePlugin', definitions: { $: 'jquery' } },
      { $class: 'DefinePlugin', definitions: { FLAG: '[hidden]' } }
    ]);
  });

  describe('that come from an environment variable', () => {
    const env = { DEPLOY_TOKEN: 'ab/c1+2.xyz', PIN_TOKEN: '12345678', ZERO_KEY: '0087654321', NODE_ENV: 'production', SHORT_KEY: 'on' };

    it('wherever they are in a text', () => {
      const config = {
        mode: 'production',
        banner: `built with ${env.DEPLOY_TOKEN}`,
        encoded: encodeURIComponent(env.DEPLOY_TOKEN),
        [`name-${env.DEPLOY_TOKEN}`]: 'on'
      };
      expect(read(config, env)).toEqual({ mode: 'production', banner: 'built with [hidden]', encoded: '[hidden]', 'name-[hidden]': 'on' });
    });

    it('as a number, a BigInt or base64', () => {
      const base64 = Buffer.from(env.DEPLOY_TOKEN).toString('base64');
      expect(read([12345678, 12345678n, 87654321, 4321, base64, base64.replace(/=+$/, '')], env)).toEqual([
        '[hidden]', '[hidden]', '[hidden]', 4321, expect.stringMatching(/^\[hidden\]=*$/), '[hidden]'
      ]);
    });

    it('in a regular expression, also when it is escaped', () => {
      expect(read([new RegExp('ab/c1\\+2\\.xyz'), /\.css$/], env)).toEqual(['[hidden]', '/\\.css$/']);
    });

    it('but not the project folder, which is in PWD', () => {
      const config = { context: '/work/project' };
      expect(read(config, { PWD: '/work/project', OLDPWD: '/work' })).toEqual(config);
    });
  });

  it('and leaves ordinary settings readable', () => {
    const config = {
      entry: { 'token-panel-web-part': '/lib/token.js', 'api-key': { import: '/lib/tokenizer/authors.js' } },
      output: { hashFunction: 'md5', path: '/dist', devtoolFallbackModuleFilenameTemplate: 'webpack:///../[resource-path]?[contenthash]' },
      resolve: { alias: { 'design-tokens': '/x', 'my-secret': false } },
      externals: ['https://cdn.example.com/@scope/react@18/index.js', '//cdn.example.com/@scope/x'],
      optimization: { splitChunks: { cacheGroups: { vendors: { name: 'vendors' } } } }
    };
    expect(read(config)).toEqual(config);
    expect(read([config])).toEqual([config]);
  });
});
