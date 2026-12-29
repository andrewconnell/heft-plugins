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
      symbol: '[Symbol(mark)]',
      limit: '[Infinity]',
      none: '[NaN]',
      date: '[Date 1970-01-01T00:00:00.000Z]',
      invalid: '[Date invalid]',
      bytes: '[Buffer, 3 bytes]',
      map: { $class: 'Map', a: 1, '#1 /b/': 2 },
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

  it('keeps a key named __proto__', () => {
    expect(toJson(JSON.parse('{"__proto__":{"a":1}}'), {})).toContain('"__proto__"');
  });
});

describe('toJson hides secrets', () => {
  it('in the values that DefinePlugin and EnvironmentPlugin put into the bundle', () => {
    const text = toJson(
      {
        plugins: [
          new webpack.DefinePlugin({
            DEBUG: true,
            ENDPOINT: JSON.stringify('endpoint-value'),
            PIN: 90210,
            'process.env': { OTHER: '"other-value"' }
          }),
          new webpack.EnvironmentPlugin({ PLAIN: 'plain-value' })
        ]
      },
      {}
    );
    expect(text).not.toMatch(/endpoint-value|90210|other-value|plain-value/);
    const { plugins } = JSON.parse(text);
    expect(plugins[0]).toEqual({
      $class: 'DefinePlugin',
      definitions: { DEBUG: true, ENDPOINT: '[hidden]', PIN: '[hidden]', 'process.env': { OTHER: '[hidden]' } }
    });
    expect(plugins[1]).toMatchObject({ $class: 'EnvironmentPlugin', keys: ['PLAIN'], defaultValues: { PLAIN: '[hidden]' } });
  });

  it('when the same object is also somewhere else', () => {
    const definitions = { ENDPOINT: 'endpoint-value' };
    const plugin = new webpack.DefinePlugin(definitions);
    expect(toJson({ infrastructure: definitions, plugins: [plugin] }, {})).not.toContain('endpoint-value');
  });

  it('under a name that says so', () => {
    const config = {
      authToken: 'v1',
      clientSecret: 'v2',
      auth: { user: 'v3', list: ['v4'] },
      headers: { Authorization: 'v5', Cookie: 'v6', Accept: 'json' },
      server: { options: { key: 'v7', cert: Buffer.from('v8'), minVersion: 'TLSv1.3' } },
      settings: new Map([['apiKey', 'v9']])
    };
    const text = toJson(config, {});
    expect(text).not.toMatch(/"v\d"/);
    expect(JSON.parse(text)).toMatchObject({
      auth: { user: '[hidden]', list: ['[hidden]'] },
      headers: { Accept: 'json' },
      server: { options: { minVersion: 'TLSv1.3' } }
    });
  });

  it('that come from an environment variable, wherever they are', () => {
    const env = { DEPLOY_TOKEN: 'abc123xyz', NODE_ENV: 'production', SHORT_KEY: 'on' };
    const config = {
      mode: 'production',
      banner: `built with abc123xyz`,
      test: /abc123xyz/,
      ['name-abc123xyz']: 'on',
      [Symbol.for('x')]: 1
    };
    expect(read(config, env)).toEqual({
      mode: 'production',
      banner: 'built with [hidden]',
      test: '/[hidden]/',
      'name-[hidden]': 'on'
    });
  });

  it('but not the project folder, which is in PWD', () => {
    const config = { context: '/work/project' };
    expect(read(config, { PWD: '/work/project', OLDPWD: '/work' })).toEqual(config);
  });

  it('inside addresses, connection strings and keys', () => {
    const config = {
      proxy: 'https://me:hunter2@example.com/feed',
      upload: 'https://example.com/a?sv=1&sig=abc%2Fdef&x=1',
      storage: 'AccountName=me;AccountKey=abc==;Suffix=x',
      code: '{"token":"abc-def","a":1}',
      pem: '-----BEGIN PRIVATE KEY-----\nabcdef\n-----END PRIVATE KEY-----',
      header: 'Bearer abc.def'
    };
    expect(read(config)).toEqual({
      proxy: 'https://[hidden]@example.com/feed',
      upload: 'https://example.com/a?sv=1&sig=[hidden]&x=1',
      storage: 'AccountName=me;AccountKey=[hidden];Suffix=x',
      code: '{"token":"[hidden]","a":1}',
      pem: '[hidden]',
      header: 'Bearer [hidden]'
    });
  });

  it('and leaves ordinary settings readable', () => {
    const config = {
      entry: '/src/tokenizer/authors.js',
      output: { hashFunction: 'md5', path: '/dist' },
      optimization: { splitChunks: { cacheGroups: { vendors: { name: 'vendors' } } } }
    };
    expect(read(config)).toEqual(config);
  });
});
