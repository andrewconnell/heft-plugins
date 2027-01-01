import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';
import { stringify } from 'yaml';
import { compare, type IFinding } from './compare.js';
import { OpenApiFile } from './openApi.js';
import { TypeReader } from './typeReader.js';

interface IOutcome {
  errors: string[];
  warnings: string[];
  notes: string[];
}

interface ISetup {
  version?: string;
  /** Other schemas next to T. */
  schemas?: Record<string, unknown>;
  files?: Record<string, string>;
  strict?: boolean;
}

const STRING = { type: 'string' };
const NUMBER = { type: 'number' };

function object(properties: Record<string, unknown>, required: string[] = Object.keys(properties)): object {
  return { type: 'object', properties, required };
}
function ref(name: string): object {
  return { $ref: `#/components/schemas/${name}` };
}

/** Compares a schema with the type T in `source`, in real files. */
function runAll(schema: unknown, source: string, { version = '3.0.3', schemas = {}, files = {}, strict = true }: ISetup = {}): { outcome: IOutcome; whole: boolean } {
  const root = mkdtempSync(path.join(tmpdir(), 'compare-'));
  try {
    const config = { compilerOptions: { strict, types: [], lib: ['es2020', 'dom'], module: 'esnext', moduleResolution: 'node' } };
    const all: Record<string, string> = { ...files, 'tsconfig.json': JSON.stringify(config), 'T.ts': source };
    for (const [file, text] of Object.entries(all)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    }
    const api = new OpenApiFile(stringify({ openapi: version, components: { schemas: { T: schema, ...schemas } } }, { aliasDuplicateObjects: false }), false);
    const file = path.join(root, 'T.ts');
    const reader = new TypeReader(ts, root, [file], new Map());
    const result = compare(api, api.getSchema('T'), reader, reader.findType(file, 'T').type);
    const toText = (finding: IFinding): string => `T${finding.path}: ${finding.text}`;
    const outcome = {
      errors: result.errors.map(toText),
      warnings: result.warnings.map(toText),
      notes: result.notes.map(({ note, path: where }) => `${note} T${where}`)
    };
    return { outcome, whole: result.warnings.some(({ whole }) => whole) };
  } finally {
    rmSync(root, { recursive: true });
  }
}

function run(...args: Parameters<typeof runAll>): IOutcome {
  return runAll(...args).outcome;
}

/** Whether the finding is about everything that the contract compares. */
function wholeOf(schema: unknown, type: string): boolean {
  return runAll(schema, `export type T = ${type}`).whole;
}

const CLEAN: IOutcome = { errors: [], warnings: [], notes: [] };
function expectClean(...args: Parameters<typeof run>): void {
  expect(run(...args)).toEqual(CLEAN);
}

describe('fields', () => {
  it('reports the same problem once for a type that is used twice', () => {
    const schemas = { Address: object({ zip: STRING, city: STRING }) };
    const source = 'interface IAddress { zip: number } export interface T { home: IAddress; work: IAddress }';
    expect(run(object({ home: ref('Address'), work: ref('Address') }), source, { schemas }).errors).toEqual([
      'T.home.city: the API has this field in Address (string, required), and the type does not. Add it to the type',
      'T.home.zip: the API says string, and the type says number'
    ]);
  });

  it('accepts a type with the same fields', () => {
    expectClean(
      object({ id: { type: 'integer' }, name: STRING, done: { type: 'boolean' }, lines: { type: 'array', items: object({ price: NUMBER }) } }),
      'export interface T { id: number; name: string; done: boolean; lines: { price: number }[] }'
    );
  });

  it('reports a field that the type does not have, required or optional', () => {
    expect(run(object({ id: STRING, name: STRING }, ['id']), 'export interface T {}').errors).toEqual([
      'T.id: the API has this field (string, required), and the type does not. Add it to the type',
      'T.name: the API has this field (string, optional), and the type does not. Add it to the type'
    ]);
  });

  it('reports a field that has another type, with its path', () => {
    const schema = object({ lines: { type: 'array', items: object({ price: NUMBER, 'tax-rate': NUMBER }) } });
    expect(run(schema, `export interface T { lines: { price: string; 'tax-rate': string }[] }`).errors).toEqual([
      'T.lines[].price: the API says number, and the type says string',
      'T.lines[]["tax-rate"]: the API says number, and the type says string'
    ]);
  });

  it('reports a field that only the type has when it is required, and notes it when it is optional', () => {
    const { errors, notes } = run(object({ id: STRING }), 'export interface T { id: string; total: number; selected?: boolean; more: unknown }');
    expect(errors).toEqual([
      'T.total: the type requires this field (number), and the API does not have it. Remove it from the type, or make it optional'
    ]);
    expect(notes).toEqual(['onlyInType T.selected', 'onlyInType T.more']);
  });

  it('notes a field that is optional in the API and not in the type, and not the other way around', () => {
    const schema = object({ a: STRING, b: STRING, c: STRING }, ['b']);
    expect(run(schema, 'export interface T { a: string; b?: string; c: string | undefined }')).toEqual({ ...CLEAN, notes: ['optional T.a'] });
  });

  it('accepts unknown for any field, and warns about any', () => {
    expect(run(object({ a: STRING, b: NUMBER }), 'export interface T { a: unknown; b: any }')).toEqual({
      ...CLEAN,
      warnings: ['T.b: the type is any. Give it a type, or make it unknown to leave it unchecked']
    });
  });

  it('does not find fields of Object.prototype', () => {
    expect(run(object({ toString: STRING, constructor: STRING }), 'export interface T {}').errors).toHaveLength(2);
    expect(run({ type: 'object', properties: { a: STRING }, required: ['a'] }, 'export interface T { a: string; valueOf: string }').errors).toHaveLength(1);
  });

  it('notes a readOnly or writeOnly field that is missing, and compares one that is there', () => {
    const schema = object({ id: { type: 'string', readOnly: true }, password: { type: 'string', writeOnly: true } });
    expect(run(schema, 'export interface T {}')).toEqual({ ...CLEAN, notes: ['oneDirection T.id', 'oneDirection T.password'] });
    expect(run(schema, 'export interface T { id: number }').errors).toEqual(['T.id: the API says string, and the type says number']);
  });

  it('lists a readOnly or writeOnly field that the type requires and the API does not always have', () => {
    const fields = { id: { type: 'string', readOnly: true }, pin: { type: 'string', writeOnly: true } };
    const source = 'export interface T { id: string; pin: string }';
    expect(run(object(fields, []), source)).toEqual({ ...CLEAN, notes: ['optional T.id', 'writeOnly T.pin'] });
    expect(run(object(fields), source)).toEqual({ ...CLEAN, notes: ['writeOnly T.pin'] });
    expectClean(object(fields, []), 'export interface T { id?: string; pin?: string }');
  });

  it('finds readOnly through a $ref and allOf', () => {
    const schemas = { Id: { type: 'string', readOnly: true } };
    const schema = object({ a: ref('Id'), b: { allOf: [ref('Id')] } });
    expect(run(schema, 'export interface T {}', { schemas }).notes).toEqual(['oneDirection T.a', 'oneDirection T.b']);
  });

  it('ignores private members, and notes methods and accessors', () => {
    const source = 'export class T { public id = ""; private cache = 1; #x = 1; public get full(): string { return "" } public save(): void {} }';
    expect(run(object({ id: STRING }), source)).toEqual({ ...CLEAN, notes: ['onlyInType T.full', 'onlyInType T.save'] });
  });
});

describe('null', () => {
  it('reports null in OpenAPI 3.0 and 3.1', () => {
    const errors = ['T.a: the API says string | null, and the type says string | undefined, without null'];
    const source = 'export interface T { a?: string }';
    expect(run(object({ a: { type: 'string', nullable: true } }), source).errors).toEqual(errors);
    expect(run(object({ a: { type: ['string', 'null'] } }), source, { version: '3.1.0' }).errors).toEqual(errors);
    expect(run(object({ a: { anyOf: [STRING, { type: 'null' }] } }), source, { version: '3.1.0' }).errors).toEqual(errors);
  });

  it('accepts a type that has null, also when the API does not', () => {
    const source = 'export interface T { a: string | null }';
    expectClean(object({ a: { type: 'string', nullable: true } }), source);
    expectClean(object({ a: STRING }), source);
  });

  it('reads nullable next to allOf with a $ref, as API tools write it', () => {
    const schema = object({ a: { nullable: true, allOf: [ref('A')] } });
    const setup = { schemas: { A: object({ b: STRING }) } };
    expect(run(schema, 'export interface T { a: { b: string } }', setup).errors).toEqual([
      'T.a: the API says A | null, and the type says { b: string; }, without null'
    ]);
    expectClean(schema, 'export interface T { a: { b: string } | null }', setup);
  });

  it('warns about nullable where OpenAPI ignores it', () => {
    const setup = { schemas: { A: STRING } };
    expect(run(object({ a: { ...ref('A'), nullable: true } }), 'export interface T { a: string }', setup).warnings).toEqual([
      'T.a: the plugin cannot compare "nullable" next to a $ref, which OpenAPI 3.0 ignores, in the OpenAPI file'
    ]);
    expect(run(object({ a: { type: 'string', nullable: true } }), 'export interface T { a: string }', { version: '3.1.0' }).warnings).toHaveLength(1);
  });

  it('notes null when strictNullChecks is off', () => {
    const schema = object({ a: { type: 'string', nullable: true }, b: STRING }, []);
    expect(run(schema, 'export interface T { a?: string; b?: string }', { strict: false })).toEqual({ ...CLEAN, notes: ['null T.a'] });
  });
});

describe('values', () => {
  const schema = { type: 'string', enum: ['new', 'sent', 'lost'] };

  it('reports a value that the type does not list', () => {
    expect(run(schema, `export type T = 'new' | 'sent'`).errors).toEqual([
      'T: the API says "new" | "sent" | "lost", and the type says "new" | "sent", without "lost"'
    ]);
  });

  it('accepts all values, more values, string, and a TypeScript enum', () => {
    expectClean(schema, `export type T = 'new' | 'sent' | 'lost' | 'old'`);
    expectClean(schema, 'export type T = string');
    expectClean(schema, `export type T = 'new' | (string & {})`);
    expectClean(schema, `export enum T { New = 'new', Sent = 'sent', Lost = 'lost' }`);
    expectClean({ type: 'integer', enum: [0, 1] }, 'export enum T { A, B }');
  });

  it('reports a numeric enum for text, and a missing number', () => {
    expect(run(schema, 'export enum T { New, Sent, Lost }').errors).toHaveLength(1);
    expect(run({ type: 'integer', enum: [0, 1, 2] }, 'export enum T { A, B }').errors).toEqual(['T: the API says 0 | 1 | 2, and the type says T, without 2']);
  });

  it('notes a list in the type that the API does not have', () => {
    expect(run(object({ a: STRING, b: NUMBER, c: STRING }), 'export interface T { a: "x" | "y"; b: 1; c: `order-${string}` }')).toEqual({
      ...CLEAN,
      notes: ['narrower T.a', 'narrower T.b', 'narrower T.c']
    });
  });

  it('reads null in an enum, and const', () => {
    expect(run({ type: ['string', 'null'], enum: ['a', null] }, `export type T = 'a'`, { version: '3.1.0' }).errors).toHaveLength(1);
    expect(run(object({ kind: { const: 'cat' } }), `export interface T { kind: 'dog' }`, { version: '3.1.0' }).errors).toHaveLength(1);
  });

  it('warns about a value of another type, and fails when none fits', () => {
    expect(run({ type: 'string', enum: ['a', 5] }, `export type T = 'a'`).warnings).toHaveLength(1);
    expect(() => run({ type: 'string', enum: [1, 2] }, 'export type T = string')).toThrow('put quotes around text that looks like a number');
  });

  it('compares listed values with a template', () => {
    const values = object({ a: { type: 'string', enum: ['a', 'x-1'] } });
    expectClean(values, 'export interface T { a: "a" | `x-${number}` }');
    expect(run(values, 'export interface T { a: `x-${number}` }').errors).toEqual([expect.stringMatching(/^T\.a: .*, without "a"$/)]);
    expectClean(object({ a: { type: 'string', enum: ['A'] } }), 'export interface T { a: Uppercase<string> }');
  });

  it('accepts a brand', () => {
    expectClean(object({ id: STRING }), `export interface T { id: string & { __brand: 'Id' } }`);
  });

  it('knows that JSON has no dates, maps or bigint', () => {
    const date = { type: 'string', format: 'date-time' };
    expect(run(object({ at: date }), 'export interface T { at: Date }').errors).toEqual([
      'T.at: the API says string (date-time), and the type says Date. JSON has no such type'
    ]);
    expectClean(object({ at: date }), 'export interface T { at: string }');
    expectClean(object({ at: date }), 'export interface T { at: string | Date }');
    expect(run({ type: 'integer', format: 'int64' }, 'export type T = bigint').errors).toHaveLength(1);
    expect(run({ type: 'object', additionalProperties: NUMBER }, 'export type T = Map<string, number>').errors).toHaveLength(1);
    expect(run(object({ a: STRING }), 'export interface T { a: () => string }').errors).toEqual(['T.a: the API says string, and the type says () => string']);
  });

  it('accepts a Blob for binary text only', () => {
    expectClean(object({ file: { type: 'string', format: 'binary' } }), 'export interface T { file: Blob }');
    expect(run(object({ file: STRING }), 'export interface T { file: Blob }').errors).toHaveLength(1);
    const raw = { type: 'string', contentMediaType: 'application/octet-stream' };
    expectClean(object({ file: raw }), 'export interface T { file: Blob }', { version: '3.1.0' });
    expect(run(object({ file: { ...raw, contentEncoding: 'base64' } }), 'export interface T { file: Blob }', { version: '3.1.0' }).errors).toHaveLength(1);
  });

  it('accepts a wider type, and reports one that has only some of the types', () => {
    expectClean(object({ a: STRING }), 'export interface T { a: string | number }');
    expect(run(object({ a: { oneOf: [STRING, NUMBER] } }), 'export interface T { a: string }').errors).toEqual([
      'T.a: the API says string | number, and the type says string, without number'
    ]);
  });
});

describe('arrays and maps', () => {
  it('compares arrays, readonly arrays and tuples', () => {
    const schema = { type: 'array', items: NUMBER };
    expectClean(schema, 'export type T = number[]');
    expectClean(schema, 'export type T = ReadonlyArray<number>');
    expect(run(schema, 'export type T = [number, number]')).toEqual({ ...CLEAN, notes: ['length T'] });
    expect(run(schema, 'export type T = [number, string]').errors).toEqual(['T[]: the API says number, and the type says string']);
    expect(run(schema, 'export type T = number').errors).toEqual(['T: the API says number[], and the type says number']);
    expect(run(STRING, 'export type T = string[]').errors).toEqual(['T: the API says string, and the type says string[]']);
  });

  it('compares a tuple with a list of a fixed length', () => {
    const list = (items: object, length: number): object => ({ type: 'array', items, minItems: length, maxItems: length });
    const either = { anyOf: [STRING, NUMBER] };
    expect(run(list(either, 2), 'export type T = [string, number]')).toEqual({ ...CLEAN, notes: ['order T'] });
    expectClean(list(NUMBER, 2), 'export type T = [number, number]');
    expect(run(list(NUMBER, 2), 'export type T = [number, string]').errors).toHaveLength(1);
    expect(run(list(either, 2), 'export type T = [string, boolean]').errors.length).toBeGreaterThan(0);
    expect(run(list(either, 3), 'export type T = [string, number, boolean]').errors.length).toBeGreaterThan(0);
    expect(run(list(NUMBER, 3), 'export type T = [number, number]').errors).toEqual([
      'T: the API says number[] with 3 items, and the type says [number, number]'
    ]);
  });

  it('compares a map with an index signature', () => {
    const schema = { type: 'object', additionalProperties: object({ n: NUMBER }) };
    expectClean(schema, 'export type T = Record<string, { n: number }>');
    expectClean(schema, 'export interface T { [id: number]: { n: number } }');
    expect(run(schema, 'export type T = Record<string, { n: string }>').errors).toEqual(['T.*.n: the API says number, and the type says string']);
    expect(run(schema, 'export interface T {}').errors[0]).toMatch('the API says map of object, and the type has no index signature');
  });

  it('compares a map with fields, and notes it', () => {
    const schema = { type: 'object', additionalProperties: NUMBER };
    expect(run(schema, `export type T = Record<'a', number> & { b?: string }`)).toEqual({
      errors: ['T.b: the API says number, and the type says string | undefined'],
      warnings: [],
      notes: ['moreFields T.a', 'moreFields T.b', 'moreFields T']
    });
  });

  it('compares fields with an index signature, and notes it', () => {
    expect(run(object({ a: NUMBER, b: STRING }), 'export type T = Record<string, number>')).toEqual({
      errors: ['T.b: the API says string, and the type says number'],
      warnings: [],
      notes: ['index T.a', 'index T.b']
    });
  });

  it('warns when the API does not say what something is', () => {
    const schema = object({ a: { type: 'object' }, b: {}, c: { type: 'array', items: {} } });
    const { errors, warnings } = run(schema, 'export interface T { a: { x: string }; b: string; c: string[] }');
    expect(errors).toEqual([]);
    expect(warnings).toEqual([
      'T.b: the OpenAPI file does not say what this is, and the type says string. Describe it there, or make the type unknown',
      'T.a: the OpenAPI file does not say which fields this object has, and the type does. Describe them there',
      'T.c[]: the OpenAPI file does not say what this is, and the type says string. Describe it there, or make the type unknown'
    ]);
    expectClean(schema, 'export interface T { a: Record<string, unknown>; b: unknown; c: any[] }');
    expectClean(object({ a: { type: 'object', additionalProperties: true } }), 'export interface T { a: object }');
    expectClean(object({ a: { type: 'object' } }), 'export interface T { a: Record<string, never> }');
    expect(run(object({ a: STRING }), 'export type T = Record<string, never>').errors).toHaveLength(1);
  });
});

describe('$ref, allOf, oneOf and anyOf', () => {
  it('joins allOf, with required in another part', () => {
    const schema = { allOf: [ref('Base'), { type: 'object', properties: { b: NUMBER } }, { required: ['b'] }] };
    const setup = { schemas: { Base: object({ a: STRING }, []) } };
    expect(run(schema, 'export interface T { a: string; b: string }', setup)).toEqual({
      errors: ['T.b: the API says number, and the type says string'],
      warnings: [],
      notes: ['optional T.a']
    });
    expect(run(schema, 'export interface T { b: number }', setup).errors).toEqual([
      'T.a: the API has this field in Base (string, optional), and the type does not. Add it to the type'
    ]);
  });

  it('uses keywords next to a $ref in OpenAPI 3.1', () => {
    const schema = { ...ref('Base'), properties: { b: NUMBER }, required: ['b'] };
    const setup = { version: '3.1.0', schemas: { Base: object({ a: STRING }) } };
    expectClean(schema, 'export interface T { a: string; b: number }', setup);
    expect(run(schema, 'export interface T { a: string }', setup).errors).toHaveLength(1);
  });

  const animals = {
    schemas: {
      Cat: object({ kind: { type: 'string', enum: ['cat'] }, lives: NUMBER }),
      Dog: object({ kind: { type: 'string', enum: ['dog'] }, tricks: { type: 'array', items: STRING } })
    }
  };
  const pet = { oneOf: [ref('Cat'), ref('Dog')] };

  it('needs a fitting part for each choice of oneOf', () => {
    const cat = `{ kind: 'cat'; lives: number }`;
    expectClean(pet, `export type T = ${cat} | { kind: 'dog'; tricks: string[] }`, animals);
    expect(run(pet, `export type T = ${cat} | { kind: 'dog'; tricks: number[] }`, animals).errors).toEqual([
      'T.tricks[]: the API says string, and the type says number'
    ]);
    // lives is in the wrong part, and must not count for Cat
    expect(run(pet, `export type T = { kind: 'cat' } | { kind: 'dog'; tricks: string[]; lives: number }`, animals).errors.join()).toContain(
      'T.lives: the API has this field in Cat (number, required), and the type does not'
    );
    expect(run({ anyOf: pet.oneOf }, `export type T = ${cat}`, animals).errors.length).toBeGreaterThan(0);
  });

  it('accepts one type with the fields of every choice, when they are optional', () => {
    expectClean(pet, `export interface T { kind: 'cat' | 'dog'; lives?: number; tricks?: string[] }`, animals);
    expect(run(pet, `export interface T { kind: string; lives: number; tricks?: string[] }`, animals).errors).toEqual([
      'T.lives: the type requires this field (number), and the API does not have it in Dog. Remove it from the type, or make it optional'
    ]);
  });

  it('compares one object with all parts of a union, and notes it', () => {
    const schema = object({ kind: { type: 'string', enum: ['cat', 'dog'] }, lives: NUMBER, tricks: NUMBER }, ['kind']);
    const source = (lives: string): string => `export type T = { kind: 'cat'; lives?: ${lives} } | { kind: 'dog'; tricks?: number }`;
    expect(run(schema, source('number'))).toEqual({ ...CLEAN, notes: ['union T'] });
    expect(run(schema, source('string')).errors).toEqual(['T.lives: the API says number, and the type says string | undefined']);
  });

  it('reads a base whose choices include the base', () => {
    const schemas = {
      Pet: { ...object({ name: STRING }), oneOf: [ref('Cat')], discriminator: { propertyName: 'name' } },
      Cat: { allOf: [ref('Pet'), object({ lives: NUMBER })] }
    };
    expectClean(ref('Pet'), 'export interface T { name: string; lives: number }', { schemas });
    expect(run(ref('Pet'), 'export interface T { name: string }', { schemas }).errors).toHaveLength(1);
  });

  it('follows types that contain themselves', () => {
    const schema = object({ name: STRING, children: { type: 'array', items: ref('T') }, parent: ref('T') }, ['name', 'children']);
    expectClean(schema, 'export interface T { name: string; children: T[]; parent?: T }');
    expect(run(schema, 'export interface T { name: string; children: U[]; parent?: T } interface U { name: number; children: T[]; parent?: U }').errors).toEqual([
      'T.children[].name: the API says string, and the type says number'
    ]);
  });

  it('does not trust a part that only fits while another is assumed to fit', () => {
    // Node fits neither A nor B: `v` is wrong in A, and B leads to A
    const schema = object({ v: NUMBER, next: ref('T') }, ['v']);
    const source = 'export type T = A | B; interface A { v: string; next?: B } interface B { v: number; next?: A }';
    expect(run(schema, source).errors).toEqual([expect.stringContaining('v: the API says number, and the type says string')]);
  });

  it('compares each pair once when everything refers to everything', () => {
    const names = Array.from({ length: 30 }, (_, index) => `S${index}`);
    const schemas = Object.fromEntries(
      names.map((name) => [name, object({ ...Object.fromEntries(names.map((other) => [other, { anyOf: [STRING, ref(other)] }])), v: NUMBER }, ['v'])])
    );
    const source = names.map((name) => `interface ${name} { ${names.map((other) => `${other}?: string | ${other}`).join('; ')}; v: number }`);
    expectClean(ref('S0'), `${source.join('\n')}\nexport type T = S0`, { schemas });
  });

  it('refuses a generic type that grows forever', () => {
    const schema = object({ v: {}, next: ref('T') }, []);
    const source = 'interface N<V> { v?: unknown; next?: N<V[]> } export type T = N<string>';
    expect(() => run(schema, source)).toThrow('more than 100 levels deep');
  });

  it('warns about a schema that is made of itself', () => {
    expect(run({ allOf: [ref('T')] }, 'export type T = string').warnings[0]).toMatch('a schema that is made of itself');
    expect(run(ref('T'), 'export type T = string').warnings[0]).toMatch('a schema that is made of itself');
  });

  it.each(['common.yaml#/Order', 'https://example.com/a.json', './a.json'])('refuses a $ref to %s', (target) => {
    expect(() => run(object({ a: { $ref: target } }), 'export interface T { a: string }')).toThrow(
      `"$ref": "${target}" points outside the file, and this plugin reads only the OpenAPI file itself. Bundle`
    );
  });

  it('refuses a $ref to nothing, and an anchor', () => {
    expect(() => run(ref('Nope'), 'export type T = string')).toThrow('points to something that is not in the file');
    expect(() => run({ $ref: '#order' }, 'export type T = string')).toThrow('is an anchor');
  });

  it('follows a $ref with escaped characters', () => {
    const schemas = { 'a/b~c d': NUMBER };
    expectClean({ $ref: '#/components/schemas/a~1b~0c%20d' }, 'export type T = number', { schemas });
  });
});

describe('a schema that contradicts itself', () => {
  const conflict = (nodes: object[]): object => ({ allOf: nodes.map((id) => object({ id })) });
  const text = 'the plugin cannot compare a schema that no value fits in the OpenAPI file';

  it('warns about a field that allOf describes twice without a common value', () => {
    expect(run(conflict([{ type: 'integer' }, STRING]), 'export interface T { id: boolean }')).toEqual({ ...CLEAN, warnings: [`T.id: ${text}`] });
    const kinds = conflict([{ type: 'string', enum: ['base'] }, { type: 'string', enum: ['cat'] }]);
    expect(run(kinds, 'export interface T { id: number }').warnings).toEqual([`T.id: ${text}`]);
  });

  it('still reports that the type does not have the field', () => {
    expect(run(conflict([NUMBER, STRING]), 'export interface T {}').errors).toEqual([expect.stringMatching(/^T\.id: the API has this field/)]);
  });

  it('warns about the items of an array', () => {
    const schema = { allOf: [{ type: 'array', items: STRING }, { type: 'array', items: NUMBER }] };
    expect(run(object({ a: schema }), 'export interface T { a: boolean[] }').warnings).toEqual([`T.a[]: ${text}`]);
  });

  it('skips a field only for the schema false', () => {
    const schema = { allOf: [object({ a: STRING, b: STRING }), { properties: { b: false } }] };
    expectClean(schema, 'export interface T { a: string }', { version: '3.1.0' });
  });
});

describe('a discriminator', () => {
  const schemas = { Cat: object({ kind: STRING, meow: STRING }), Dog: object({ kind: STRING, bark: STRING }) };
  const pet = (mapping?: object): object => ({ oneOf: [ref('Cat'), ref('Dog')], discriminator: { propertyName: 'kind', ...(mapping ? { mapping } : {}) } });
  const source = (cat: string, dog: string): string => `export type T = { kind: ${cat}; meow: string } | { kind: ${dog}; bark: string }`;

  it.each([
    ['paths', { c: '#/components/schemas/Cat', d: '#/components/schemas/Dog' }],
    ['names', { c: 'Cat', d: 'Dog' }]
  ])('uses a mapping with %s as the values of the field', (_name, mapping) => {
    expectClean(pet(mapping), source("'c'", "'d'"), { schemas });
    expectClean(pet(mapping), source('string', 'string'), { schemas });
    expect(run(pet(mapping), source("'d'", "'c'"), { schemas }).errors.length).toBeGreaterThan(0);
  });

  it('accepts only a type with every key of a schema', () => {
    const mapping = { c: 'Cat', lion: 'Cat', d: 'Dog' };
    expect(run(pet(mapping), source("'c'", "'d'"), { schemas }).errors).toEqual(['T.kind: the API says "lion", and the type says "c"']);
    expectClean(pet(mapping), source("'c' | 'lion'", "'d'"), { schemas });
  });

  it('uses the names of the schemas without a mapping', () => {
    expectClean(pet(), source("'Cat'", "'Dog'"), { schemas });
    expect(run(pet(), source("'Dog'", "'Cat'"), { schemas }).errors.length).toBeGreaterThan(0);
  });

  it('expects the field that only the discriminator names', () => {
    const own = { Cat: object({ meow: STRING }), Dog: object({ bark: STRING }) };
    expectClean(pet(), source("'Cat'", "'Dog'"), { schemas: own });
    expect(run(pet(), 'export type T = { meow: string } | { bark: string }', { schemas: own }).errors.length).toBeGreaterThan(0);
  });

  it('says when two discriminators of one field have no common value', () => {
    const one = { oneOf: [ref('Cat')], discriminator: { propertyName: 'kind', mapping: { a: 'Cat' } } };
    const two = { oneOf: [ref('Cat')], discriminator: { propertyName: 'kind', mapping: { b: 'Cat' } } };
    const outcome = run({ allOf: [one, two] }, "export interface T { kind: 'a'; meow: string }", { schemas });
    expect(outcome.warnings).toEqual(['T.kind: the plugin cannot compare a schema that no value fits in the OpenAPI file']);
  });

  it('prefers the values that the field has in the schema', () => {
    const own = {
      Cat: object({ kind: { type: 'string', enum: ['cat'] }, meow: STRING }),
      Dog: object({ kind: { type: 'string', enum: ['dog'] }, bark: STRING })
    };
    expectClean(pet(), source("'cat'", "'dog'"), { schemas: own });
  });

  const mapping = { cat: 'Cat', dog: 'Dog' };
  const both = { type: 'string', enum: ['cat', 'dog'] };
  const base = { Kind: both, Base: object({ kind: ref('Kind') }) };
  const shared: [string, Record<string, object>][] = [
    ['inline', { Cat: object({ kind: both, meow: STRING }), Dog: object({ kind: both, bark: STRING }) }],
    ['behind a $ref', { ...base, Cat: object({ kind: ref('Kind'), meow: STRING }), Dog: object({ kind: ref('Kind'), bark: STRING }) }],
    ['in a base', { ...base, Cat: { allOf: [ref('Base'), object({ meow: STRING })] }, Dog: { allOf: [ref('Base'), object({ bark: STRING })] } }]
  ];

  it.each(shared)('divides an enum that the choices share, %s', (_name, own) => {
    expectClean(pet(mapping), source("'cat'", "'dog'"), { schemas: own });
    expectClean(pet(mapping), `enum Kind { Cat = 'cat', Dog = 'dog' } ${source('Kind.Cat', 'Kind.Dog')}`, { schemas: own });
    expectClean(pet(mapping), source("'cat' | 'dog'", "'cat' | 'dog'"), { schemas: own });
    expect(run(pet(mapping), source("'dog'", "'cat'"), { schemas: own }).errors.length).toBeGreaterThan(0);
    expect(run(pet(mapping), `export interface T { kind: 'cat'; meow: string }`, { schemas: own }).errors.length).toBeGreaterThan(0);
    expect(run(pet(mapping), source("'cat'", "'wolf'"), { schemas: own }).errors).toEqual(['T.kind: the API says "dog", and the type says "wolf"']);
  });

  it('divides an enum of numbers', () => {
    const kind = { type: 'integer', enum: [1, 2] };
    const own = { Cat: object({ kind, meow: STRING }), Dog: object({ kind, bark: STRING }) };
    expectClean(pet({ 1: 'Cat', 2: 'Dog' }), source('1', '2'), { schemas: own });
    expect(run(pet({ 1: 'Cat', 2: 'Dog' }), source('2', '1'), { schemas: own }).errors.length).toBeGreaterThan(0);
  });

  it('keeps the values of the field when none of them is a key', () => {
    const own = { Cat: object({ kind: { type: 'string', enum: ['cat'] }, meow: STRING }), Dog: object({ kind: STRING, bark: STRING }) };
    expectClean(pet({ c: 'Cat', d: 'Dog' }), source("'cat'", "'d'"), { schemas: own });
    expect(run(pet({ c: 'Cat', d: 'Dog' }), source("'c'", "'d'"), { schemas: own }).errors.length).toBeGreaterThan(0);
  });

  it.each([
    ['a plain field', STRING],
    ['a shared enum', { type: 'string', enum: ['cat', 'lion', 'dog'] }]
  ])('accepts one part of the type for each key of a schema, with %s', (_name, kind) => {
    const own = { Cat: object({ kind, meow: STRING }), Dog: object({ kind, bark: STRING }) };
    const keys = pet({ cat: 'Cat', lion: 'Cat', dog: 'Dog' });
    const parts = (...names: string[]): string => names.map((name) => `{ kind: '${name}'; meow: string } | `).join('');
    const type = (cats: string, dog: string = 'dog'): string => `export type T = ${cats}{ kind: '${dog}'; bark: string }`;
    expectClean(keys, type(parts('cat', 'lion')), { schemas: own });
    expectClean(keys, source("'cat' | 'lion'", "'dog'"), { schemas: own });
    expect(run(keys, type(parts('cat')), { schemas: own }).errors).toEqual(['T.kind: the API says "lion", and the type says "cat"']);
    expect(run(keys, type(parts('cat', 'tiger')), { schemas: own }).errors.length).toBeGreaterThan(0);
    expect(run(keys, type(parts('cat', 'dog'), 'lion'), { schemas: own }).errors.length).toBeGreaterThan(0);
  });

  it.each([
    ['a $ref', ref('A'), {}],
    ['an inline union', { oneOf: [ref('A1'), ref('A2')] }, {}],
    ['a union with a field of its own', ref('A'), { properties: { kind: STRING }, required: ['kind'] }],
    ['a union with names as values', ref('A'), { discriminator: { propertyName: 'kind' } }]
  ])('finds the keys of the choices of a choice, for %s', (_name, choice, extra) => {
    const own = {
      A: { oneOf: [ref('A1'), ref('A2')], ...extra },
      A1: object({ kind: STRING, x: STRING }),
      A2: object({ kind: STRING, y: STRING }),
      D: object({ kind: STRING, bark: STRING })
    };
    const schema = { oneOf: [choice, ref('D')], discriminator: { propertyName: 'kind', mapping: { a1: 'A1', a2: 'A2', d: 'D' } } };
    const type = (first: string, second: string, third: string): string =>
      `export type T = { kind: '${first}'; x: string } | { kind: '${second}'; y: string } | { kind: '${third}'; bark: string }`;
    expectClean(schema, type('a1', 'a2', 'd'), { schemas: own });
    expect(run(schema, type('a2', 'a1', 'd'), { schemas: own }).errors.length).toBeGreaterThan(0);
    expect(run(schema, type('a1', 'a3', 'd'), { schemas: own }).errors).toEqual(['T.kind: the API says "a2", and the type says "a3"']);
    expect(run(schema, `export type T = { kind: 'a1'; x: string } | { kind: 'd'; bark: string }`, { schemas: own }).errors.length).toBeGreaterThan(0);
  });

  it('does not use the name of a union as a value', () => {
    const own = { ...schemas, Felines: { oneOf: [ref('Cat')] } };
    const schema = { oneOf: [ref('Felines'), ref('Dog')], discriminator: { propertyName: 'kind' } };
    expect(run(schema, source("'cat'", "'Dog'"), { schemas: own })).toEqual({ ...CLEAN, notes: ['narrower T.kind'] });
  });

  it('does not use the key of a base for an inline choice', () => {
    const own = { Cat: object({ kind: STRING, meow: STRING }) };
    const kitten = { allOf: [ref('Cat'), object({ age: NUMBER })] };
    const schema = { oneOf: [ref('Cat'), kitten], discriminator: { propertyName: 'kind', mapping: { cat: 'Cat' } } };
    const type = "export type T = { kind: 'cat'; meow: string } | { kind: string; meow: string; age: number }";
    expectClean(schema, type, { schemas: own });
    expect(run(schema, type.replace('kind: string', "kind: 'kitten'"), { schemas: own })).toEqual({ ...CLEAN, notes: ['narrower T.kind'] });
  });

  it('uses the key of a union for each of its choices', () => {
    const own = { ...schemas, Lion: object({ kind: STRING, roar: STRING }), Felines: { oneOf: [ref('Cat'), ref('Lion')] } };
    const schema = { oneOf: [ref('Felines'), ref('Dog')], discriminator: { propertyName: 'kind', mapping: { feline: 'Felines', dog: 'Dog' } } };
    const type = (kind: string): string => `${source(kind, "'dog'")} | { kind: ${kind}; roar: string }`;
    expectClean(schema, type("'feline'"), { schemas: own });
    expect(run(schema, type("'Felines'"), { schemas: own }).errors.length).toBeGreaterThan(0);
  });

  it('says where the values come from when they are the names of schemas', () => {
    const hint = '. Without a "mapping", the value is the name of the schema. Add a "mapping" to the discriminator in the OpenAPI file if the API sends another';
    expect(run(pet(), source("'cat'", "'Dog'"), { schemas }).errors).toEqual([`T.kind: the API says "Cat", and the type says "cat"${hint}`]);
    expect(run(pet({ c: 'Cat', d: 'Dog' }), source("'x'", "'d'"), { schemas }).errors).toEqual(['T.kind: the API says "c", and the type says "x"']);
  });

  it('ends when the field of the discriminator is the union itself', () => {
    const own = { Pet: pet(mapping), Cat: object({ kind: ref('Pet'), meow: STRING }), Dog: object({ kind: STRING, bark: STRING }) };
    expect(run(ref('Pet'), source('string', "'dog'"), { schemas: own }).errors.length).toBeGreaterThan(0);
  });

  it('refuses too many keys for the fields of one schema', () => {
    const keys = (name: string): object => Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`${name}${index}`, 'Cat']));
    const choice = (name: string): object => ({ oneOf: [ref('Cat')], discriminator: { propertyName: name, mapping: keys(name) } });
    expect(() => run({ allOf: [choice('kind'), choice('meow')] }, source('string', 'string'), { schemas })).toThrow('too many combinations');
  });

  it('follows a field that leads back to the union', () => {
    const own = { ...schemas, Pet: pet(), Cat: object({ kind: STRING, friend: ref('Pet') }) };
    const types = `export type T = { kind: 'Cat'; friend: T } | { kind: 'Dog'; bark: string }`;
    expectClean(ref('Pet'), types, { schemas: own });
  });
});

describe('limits', () => {
  it.each([
    [45, '[]'],
    [95, '']
  ])('compares %s objects inside each other, with %s', (count, list) => {
    const inner = (index: number): object => (list ? { type: 'array', items: ref(`S${index}`) } : ref(`S${index}`));
    const schemas = Object.fromEntries(Array.from({ length: count }, (_, index) => [`S${index}`, object({ n: inner(index + 1) })]));
    const source = Array.from({ length: count }, (_, index) => `interface S${index} { n: S${index + 1}${list} }`).join('\n');
    const type = (last: string): string => `${source}\ninterface S${count} { v: ${last} }\nexport type T = S0;`;
    const setup = { schemas: { ...schemas, [`S${count}`]: object({ v: STRING }) } };
    expectClean(ref('S0'), type('string'), setup);
    expect(run(ref('S0'), type('number'), setup).errors).toHaveLength(1);
  });

  it('compares tuples and arrays that contain themselves', () => {
    const list = (items: object): object => ({ type: 'array', items });
    expect(run({ oneOf: [NUMBER, STRING, list(ref('T'))] }, 'export type T = number | string | [T, T]')).toEqual({ ...CLEAN, notes: ['length T', 'length T[]'] });
    expectClean({ oneOf: [STRING, list(ref('T')), list(list(ref('T')))] }, 'export type T = string | T[] | T[][]');
    expect(run({ oneOf: [NUMBER, STRING, list(ref('T'))] }, 'export type T = number | [T, T]').errors).toEqual([
      expect.stringMatching(/^T: .*, without string$/),
      expect.stringMatching(/^T\[\]: .*, without string$/)
    ]);
  });

  it('compares a schema once when many choices use it', () => {
    const count = 400;
    const targets = (index: number): number[] => Array.from({ length: 20 }, (_, item) => (index * 7 + item * 13) % count);
    const choice = (index: number): object => ({ anyOf: [ref(`E${index}`), { type: 'object', nullable: true }] });
    const names = Array.from({ length: count }, (_, index) => index);
    const schemas = Object.fromEntries(
      names.map((index) => [`E${index}`, object(Object.fromEntries(targets(index).map((target, item) => [`p${item}`, choice(target)])))])
    );
    const fields = (index: number): string => targets(index).map((target, item) => `p${item}: E${target} | null | Record<string, unknown>`).join('; ');
    const source = names.map((index) => `interface E${index} { ${fields(index)} }`).join('\n');
    expectClean(ref('E0'), `${source}\nexport type T = E0;`, { schemas });
  });

  it.each([
    ['flat, with a value for each choice', false],
    ['recursive, with an enum that all share', true]
  ])('compares a union of 250 choices, %s', (_name, recursive) => {
    const names = Array.from({ length: 250 }, (_, index) => `C${index}`);
    const kind = (name: string): object => ({ type: 'string', enum: recursive ? names : [name] });
    const rest = recursive ? { child: ref('T') } : { a: NUMBER, b: NUMBER, c: NUMBER, d: NUMBER, e: NUMBER };
    const schemas = Object.fromEntries(names.map((name) => [name, object({ kind: kind(name), [`p${name}`]: STRING, ...rest })]));
    const fields = recursive ? 'child: T' : 'a: number; b: number; c: number; d: number; e: number';
    const parts = names.map((name) => `interface ${name} { kind: '${name}'; p${name}: string; ${fields} }`).join('\n');
    const schema = { oneOf: names.map(ref), discriminator: { propertyName: 'kind', mapping: Object.fromEntries(names.map((name) => [name, name])) } };
    const source = `${parts}\nexport type T = ${names.join(' | ')};`;
    expectClean(schema, source, { schemas });
    expect(run(schema, source.replace('pC7: string', 'pC7: number'), { schemas }).errors).toEqual(['T.pC7: the API says string, and the type says number']);
  });

  it('refuses a schema with too many combinations', () => {
    const choice = (index: number): object => ({ oneOf: ['a', 'b', 'c'].map((name) => object({ [`${name}${index}`]: STRING })) });
    const many = Array.from({ length: 9 }, (_, index) => choice(index));
    expect(() => run({ allOf: many }, 'export interface T { a: string }')).toThrow('too many combinations');

    const names = Array.from({ length: 12 }, (_, index) => `S${index}`);
    const schemas = Object.fromEntries(
      names.map((name) => [name, { oneOf: [object({ [name]: STRING }), ...names.filter((other) => other !== name).map(ref)] }])
    );
    expect(() => run(ref('S0'), 'export interface T { a: string }', { schemas })).toThrow('too many combinations');
  });
});

describe('what it cannot compare', () => {
  it.each([
    ['unknown', object({ a: STRING })],
    ['any', {}],
    ['unknown', {}],
    ['unknown[]', { type: 'array', items: STRING }],
    ['any[]', { type: 'array', items: {} }],
    ['any[][]', { type: 'array', items: { type: 'array', items: STRING } }],
    ['Record<string, unknown>', object({ a: STRING })],
    ['Record<string, unknown>', { type: 'object', additionalProperties: STRING }]
  ])('says that nothing is compared when the whole type is %s', (type, schema) => {
    const { errors, warnings } = run(schema, `export type T = ${type}`);
    expect([...errors, ...warnings].length).toBeGreaterThan(0);
    expect(wholeOf(schema, type)).toBe(true);
  });

  it('names the schema when only a part of the type accepts any field', () => {
    const schemas = { Cat: object({ kind: STRING, meow: STRING }), Dog: object({ kind: STRING, bark: STRING }) };
    const type = '{ kind: string; meow: string } | Record<string, unknown>';
    expect(run({ oneOf: [ref('Cat'), ref('Dog')] }, `export type T = ${type}`, { schemas }).warnings).toEqual([
      'T: the type accepts any field, so the fields of Dog are not checked. Name a type that has them'
    ]);
    expectClean(ref('Cat'), `export type T = ${type}`, { schemas });
  });

  it('compares an object without fields, because it is not a string', () => {
    expectClean({ type: 'object' }, 'export type T = object');
    expect(run({ type: 'string' }, 'export type T = object').errors).toHaveLength(1);
  });

  it('warns about unevaluatedProperties with a schema', () => {
    const schema = { ...object({ a: STRING }), unevaluatedProperties: NUMBER };
    expect(run(schema, 'export interface T { a: string }', { version: '3.1.0' }).warnings).toHaveLength(1);
    expectClean({ ...schema, unevaluatedProperties: false }, 'export interface T { a: string }', { version: '3.1.0' });
  });

  it.each(['patternProperties', 'if', 'not', 'dependentSchemas', 'prefixItems'])('warns about %s', (keyword) => {
    const schema = object({ a: { ...object({ b: STRING }), [keyword]: {} } });
    expect(run(schema, 'export interface T { a: { b: string } }', { version: '3.1.0' })).toEqual({
      ...CLEAN,
      warnings: [`T.a: the plugin cannot compare "${keyword}" in the OpenAPI file`]
    });
  });

  it('refuses a type that is not in JSON schema', () => {
    expect(() => run({ type: 'int' }, 'export type T = number')).toThrow('"type": "int" is not one of');
  });

  it('warns about a boolean schema that the type knows more about, and skips false', () => {
    const schema = object({ a: true, b: false });
    const { errors, warnings } = run(schema, 'export interface T { a: string; b?: string }', { version: '3.1.0' });
    expect(errors).toEqual([]);
    expect(warnings).toHaveLength(1);
  });
});

describe('types', () => {
  it('reads extends, Partial, Pick, Omit, mapped and imported types', () => {
    const files = {
      'models/base.ts': 'export interface IBase { id: string; secret: string } export default interface ILine { price: number }',
      'models/index.ts': `export * from './base'; export type { default as Line } from './base';`
    };
    const source = `import { IBase, type Line } from './models';
      interface IFull extends Omit<IBase, 'secret'> { lines: Line[]; extra: Partial<Line>; keys: { readonly [K in 'a' | 'b']: number } }
      export type T = Pick<IFull, 'id' | 'lines' | 'extra' | 'keys'>;`;
    const schema = object({
      id: STRING,
      lines: { type: 'array', items: object({ price: NUMBER }) },
      extra: object({ price: NUMBER }, []),
      keys: object({ a: NUMBER, b: NUMBER })
    });
    expectClean(schema, source, { files });
  });

  it('reads a generic type with its parameters filled in', () => {
    const schema = object({ items: { type: 'array', items: STRING }, next: STRING }, ['items']);
    const page = 'export interface Page<V> { items: V[]; next?: string }';
    expectClean(schema, `${page} export type T = Page<string>`);
    expect(run(schema, `${page} export type T = Page<number>`).errors).toEqual(['T.items[]: the API says string, and the type says number']);
    expect(() => run(schema, 'export interface T<V> { items: V[] }')).toThrow('it is generic. Name a type without parameters, such as "type Example = T<Something>"');
  });

  it('fails for a type that TypeScript cannot find', () => {
    expect(run(object({ a: STRING }), `import { A } from './nope'; export interface T { a?: A }`).errors).toEqual([
      'T.a: TypeScript cannot find this type. Check its name and its import'
    ]);
  });

  it('finds a type that is not exported, and refuses a value', () => {
    expectClean(STRING, 'type T = string; export const a = 1;');
    expect(() => run(STRING, 'export const T = 1')).toThrow('it is not a type');
    expect(() => run(STRING, 'export type U = string')).toThrow('the file does not have it. It has U');
  });
});
