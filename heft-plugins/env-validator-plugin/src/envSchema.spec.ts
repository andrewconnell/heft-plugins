import { readEnvSchema } from './envSchema.js';

const SECRET = 'not-a-real-secret';

/** Checks `env`, which is set in the environment, with a schema. */
function check(schema: object, env: Record<string, string>): string[] {
  const sources = Object.fromEntries(Object.keys(env).map((name) => [name, 'the environment']));
  return readEnvSchema(JSON.stringify(schema), '.env').check(env, sources);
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

  it('ignores the variables that the schema does not list', () => {
    expect(check({ ...one({ type: 'string' }), additionalProperties: false }, { A: 'x', PATH: '/bin' })).toEqual([]);
  });

  it('does not name a variable that a nested additionalProperties finds', () => {
    const problems = check({ allOf: [{ additionalProperties: false }] }, { [SECRET]: 'x' });
    expect(problems).toEqual(['the variables do not meet "additionalProperties"']);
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
