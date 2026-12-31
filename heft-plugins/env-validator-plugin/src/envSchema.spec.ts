import { readEnvSchema } from './envSchema.js';

const SECRET = 'not-a-real-secret';

/** Checks `env`, which is set in the environment, with a schema. */
function check(schema: object, env: Record<string, string>): string[] {
  return readEnvSchema(JSON.stringify(schema), '.env').check(env, new Set(Object.keys(env)));
}

/** Checks `env`, which is set in `.env`, with a schema. */
function checkFile(schema: object, env: Record<string, string>): string[] {
  return readEnvSchema(JSON.stringify(schema), '.env').check(env, new Set());
}

const one = (schema: object): object => ({ properties: { A: schema } });

describe('readEnvSchema', () => {
  it('reports a required variable that is missing or empty', () => {
    const schema = { properties: { A: { type: 'string' } }, required: ['A', 'B'] };
    expect(check(schema, { A: 'x', B: 'x' })).toEqual([]);
    expect(check(schema, { B: '' })).toEqual([
      'A is missing. Set it in the environment or in .env',
      'B is empty (set in the environment)'
    ]);
  });

  it('does not check the value of an optional variable that is empty', () => {
    expect(check(one({ type: 'integer' }), { A: '' })).toEqual([]);
  });

  it('does not mistake a name that every object has for a variable', () => {
    expect(check({ required: ['constructor'] }, {})).toHaveLength(1);
  });

  it.each([
    ['integer', ['0', '-1', '8080', '1e3'], ['', ' 5', '5 ', '0x1F', '007', '+5', '1.5', 'five', '1e999']],
    ['number', ['1.5', '-0.5', '2'], ['.5', '1,5', 'NaN', 'Infinity']],
    ['boolean', ['true', 'false'], ['TRUE', '1', 'yes']]
  ])('reads text as %s', (type, good, bad) => {
    const schema = { ...one({ type }), required: ['A'] };
    for (const value of good) expect([value, check(schema, { A: value })]).toEqual([value, []]);
    for (const value of bad) expect([value, check(schema, { A: value }).length]).toEqual([value, 1]);
  });

  it('keeps text as text when the schema allows that', () => {
    expect(check(one({ type: ['integer', 'string'], minLength: 4 }), { A: '8080' })).toEqual([]);
    expect(check(one({ const: '8080' }), { A: '8080' })).toEqual([]);
  });

  it('finds a type through a $ref', () => {
    const definitions = { port: { type: 'integer', maximum: 9 }, loop: { $ref: '#/definitions/loop' } };
    expect(check({ definitions, ...one({ $ref: '#/definitions/port' }) }, { A: '8' })).toEqual([]);
    expect(check({ definitions, ...one({ $ref: '#/definitions/port' }) }, { A: '10' })).toEqual(['A must be <= 9 (set in the environment)']);
  });

  it.each([
    [{ type: 'integer' }, 'must be integer'],
    [{ enum: ['dev', 'prod'] }, 'must be one of: dev, prod'],
    [{ const: 'dev' }, 'must be dev'],
    [{ type: 'string', pattern: '^https:' }, 'must match pattern "^https:"'],
    [{ type: 'string', format: 'uri' }, 'must match format "uri"'],
    [{ type: 'string', format: 'email' }, 'must match format "email"'],
    [{ type: 'string', minLength: 40 }, 'must NOT have fewer than 40 characters'],
    [{ type: 'string', maxLength: 2 }, 'must NOT have more than 2 characters'],
    [{ not: { const: SECRET } }, 'does not meet "not"'],
    [false, 'must not be set']
  ])('reports %j without the value', (schema, message) => {
    const problems = check({ properties: { A: schema } }, { A: SECRET });
    expect(problems).toEqual([`A ${message} (set in the environment)`]);
  });

  it('supports rules between variables', () => {
    const schema = {
      properties: { MODE: { type: 'string' }, KEY: { type: 'string' }, ID: { type: 'string' } },
      if: { properties: { MODE: { const: 'live' } }, required: ['MODE'] },
      then: { required: ['KEY'] },
      dependencies: { KEY: ['ID'] }
    };
    expect(check(schema, { MODE: 'test' })).toEqual([]);
    expect(check(schema, { MODE: 'live' })).toEqual(['KEY is missing. Set it in the environment or in .env']);
    expect(check(schema, { KEY: SECRET })).toEqual([
      'ID is missing, and is required because KEY is set. Set it in the environment or in .env'
    ]);
  });

  it('reports a choice as one problem', () => {
    const schema = { anyOf: [{ required: ['KEY'] }, { required: ['CERT'] }] };
    expect(check(schema, { CERT: 'x' })).toEqual([]);
    expect(check(schema, {})).toEqual([
      'One of these must be fixed: KEY is missing; CERT is missing. Set it in the environment or in .env'
    ]);
    expect(check({ oneOf: schema.anyOf }, { KEY: SECRET, CERT: SECRET })).toEqual(['the variables do not meet "oneOf"']);
  });

  it('reports a choice through a $ref as one problem', () => {
    const definitions = {
      key: { type: 'object', required: ['KEY'], properties: { ID: { $ref: '#/definitions/id' } } },
      cert: { type: 'object', required: ['CERT'] },
      id: { type: 'string', minLength: 2 },
      choice: { type: 'object', anyOf: [{ $ref: '#/definitions/key' }, { $ref: '#/definitions/cert' }] }
    };
    const expected = ['One of these must be fixed: KEY is missing; CERT is missing. Set it in the environment or in .env'];
    expect(check({ definitions, anyOf: definitions.choice.anyOf }, {})).toEqual(expected);
    expect(check({ definitions, allOf: [{ $ref: '#/definitions/choice' }] }, {})).toEqual(expected);
    expect(check({ definitions, anyOf: [{ $ref: '#/definitions/choice' }, { required: ['CERT'] }] }, {})).toEqual(expected);
    // the same rule outside the choice is a problem of its own
    expect(check({ definitions, allOf: [{ $ref: '#/definitions/key' }], ...definitions.choice }, {})).toHaveLength(2);
  });

  it('reports the same choice once for each variable that breaks it', () => {
    const schema = { patternProperties: { '^KEY': { anyOf: [{ type: 'integer' }, { type: 'boolean' }] } } };
    const problem = (name: string): string =>
      `One of these must be fixed: ${name} must be integer (set in the environment); ${name} must be boolean (set in the environment)`;
    expect(check(schema, { KEY_A: 'x', KEY_B: 'x' })).toEqual([problem('KEY_A'), problem('KEY_B')]);
  });

  it('does not copy a schema without limit', () => {
    // each step uses the next one twice, so a full copy doubles at each step
    const chain = (steps: number): object => {
      const definitions: Record<string, object> = { [`d${steps}`]: { type: 'string', minLength: 2 } };
      for (let i = 0; i < steps; i++) definitions[`d${i}`] = { anyOf: [{ $ref: `#/definitions/d${i + 1}` }, { $ref: `#/definitions/d${i + 1}` }] };
      return { definitions, ...one({ $ref: '#/definitions/d0' }) };
    };
    const start = performance.now();
    expect(check(chain(20), { A: 'long enough' })).toEqual([]);
    // Every way to a wrong value is an error, so 15 steps give 65,535 of them.
    // That is over the limit too, and slow unless the same errors are merged.
    expect(check(chain(15), { A: 'x' })).toContain('A must NOT have fewer than 2 characters (set in the environment)');
    expect(performance.now() - start).toBeLessThan(4000);
  });

  it('still reads a $ref that leads back to itself, or to a schema with an $id', () => {
    const loop = { definitions: { a: { type: 'object', required: ['A'], allOf: [{ anyOf: [true, { $ref: '#/definitions/a' }] }] } }, $ref: '#/definitions/a' };
    expect(check(loop, {})).toEqual(['A is missing. Set it in the environment or in .env']);
    const id = { definitions: { a: { $id: 'a', type: 'object', required: ['A'] } }, allOf: [{ $ref: '#/definitions/a' }, { $ref: '#/definitions/a' }] };
    expect(check(id, {})).toEqual(['A is missing. Set it in the environment or in .env']);
    // Ajv takes these types through a $ref, and refuses them in one place
    const items = { a: { type: 'number', allOf: [{ $ref: '#/definitions/b' }] }, b: { type: 'number', maximum: 5 } };
    expect(check({ definitions: items, ...one({ type: 'integer', $ref: '#/definitions/a' }) }, { A: '6' })).toHaveLength(1);
  });

  it('ignores the variables that the schema does not list', () => {
    expect(check({ ...one({ type: 'string' }), additionalProperties: false }, { A: 'x', PATH: '/bin' })).toEqual([]);
  });

  it('does not name a variable that a nested additionalProperties finds', () => {
    const problems = check({ allOf: [{ additionalProperties: false }] }, { [SECRET]: 'x' });
    expect(problems).toEqual(['the variables do not meet "additionalProperties"']);
  });

  // A broken line in .env can put a part of a value in a name.
  it.each([
    ['patternProperties', { patternProperties: { '^KEY': { type: 'integer' } } }],
    ['a nested additionalProperties', { allOf: [{ additionalProperties: { type: 'integer' } }] }],
    ['a $ref', { definitions: { a: { type: 'object', patternProperties: { '^KEY': { type: 'integer' } } } }, allOf: [{ $ref: '#/definitions/a' }] }],
    ['then', { if: true, then: { patternProperties: { '^KEY': { type: 'integer' } } } }],
    ['anyOf', { anyOf: [{ patternProperties: { '^KEY': { type: 'integer' } } }] }],
    ['a nested propertyNames', { allOf: [{ propertyNames: { maxLength: 2 } }] }],
    ['a choice for one variable', { patternProperties: { '^KEY': { anyOf: [{ type: 'integer' }, { type: 'boolean' }] } } }],
    ['dependentSchemas', { dependencies: { MODE: { patternProperties: { '^KEY': false } } } }]
  ])('does not show a name that only .env has, with %s', (_keyword, schema) => {
    for (const name of [`KEY: https://h/?tok${SECRET}`, 'KEYs3cr3t', `KEY ${SECRET}`]) {
      // also next to variables that the schema lists and that the pattern matches
      for (const properties of [{}, { KEY: { type: 'string' }, KEY_A: { type: 'integer' }, MODE: { type: 'string' } }]) {
        const problems = checkFile({ ...schema, properties }, { MODE: 'x', [name]: 'x' });
        // MODE is a second one where the rule is for every variable
        expect(problems.filter((problem) => !problem.startsWith('MODE '))).toHaveLength(1);
        expect(problems.join()).not.toMatch(/s3cr3t|not-a-real|https/);
      }
    }
  });

  it('names a variable that is in properties and also matches patternProperties', () => {
    const uri = { type: 'string', format: 'uri' };
    const schema = { properties: { CONTOSO_API_URL: { type: 'string' } }, patternProperties: { '^CONTOSO_': uri } };
    expect(checkFile(schema, { CONTOSO_API_URL: 'https://example.com' })).toEqual([]);
    expect(checkFile(schema, { CONTOSO_API_URL: SECRET, [`CONTOSO_KEY ${SECRET}`]: 'x', CONTOSO_KEYs3cr3t: 'x' })).toEqual([
      'CONTOSO_API_URL must match format "uri" (set in .env)',
      'A variable whose name is not in the schema must match format "uri" (set in .env)'
    ]);
  });

  it('shows a name that the schema or the environment has', () => {
    const schema = { patternProperties: { '^KEY': { type: 'integer' } }, then: { properties: { KEY_A: { type: 'integer' } } }, if: false };
    expect(checkFile(schema, { KEY_A: 'x' })).toEqual(['KEY_A must be integer (set in .env)']);
    expect(checkFile(schema, { KEY_B: 'x' })).toEqual([
      'A variable whose name is not in the schema must be integer (set in .env)'
    ]);
    expect(check(schema, { KEY_B: 'x' })).toEqual(['KEY_B must be integer (set in the environment)']);
  });

  it.each(['http://json-schema.org/draft-07/schema#', 'https://json-schema.org/draft-07/schema', 'https://json-schema.org/draft/2020-12/schema'])(
    'supports %s',
    ($schema) => {
      expect(check({ $schema, ...one({ type: 'integer' }) }, { A: 'x' })).toHaveLength(1);
    }
  );

  it.each([
    ['{\n  "a": 1,\n}', /^it is not valid JSON \(line 3 column 1\)/],
    [SECRET, /^it is not valid JSON\. Comments/],
    ['', /^it is not valid JSON/],
    ['[]', /^it must be an object/],
    ['{ "type": "array" }', /^its "type" must be "object"/],
    ['{ "$schema": "http://json-schema.org/draft-04/schema#" }', /^its "\$schema" is not supported/],
    ['{ "propertyNames": {} }', /"propertyNames", which cannot work/],
    ['{ "requird": ["A"] }', /unknown keyword: "requird"/],
    ['{ "required": "A" }', /data\/required must be array/],
    ['{ "properties": { "A": { "type": "text" } } }', /data\/properties\/A\/type must be/],
    ['{ "properties": { "A": { "type": "string", "minimum": 5 } } }', /minimum/],
    ['{ "properties": { "A": { "type": "string", "format": "url-ish" } } }', /unknown format "url-ish"/],
    ['{ "properties": { "A": { "type": "string", "pattern": "(" } } }', /regular expression|format "regex"/],
    ['{ "properties": { "A": { "type": "array" } } }', /^A has the type array/],
    ['{ "properties": { "A": { "$ref": "https://example.com/a.json" } } }', /can't resolve reference/],
    ['{ "properties": { "A=1\\nB": { "type": "string" } } }', /cannot be the name of a variable/]
  ])('refuses the schema %j', (text, message) => {
    let found = '';
    try {
      readEnvSchema(text, '.env');
    } catch (error) {
      found = (error as Error).message;
    }
    expect(found).toMatch(message);
    expect(found).not.toContain(SECRET);
  });
});
