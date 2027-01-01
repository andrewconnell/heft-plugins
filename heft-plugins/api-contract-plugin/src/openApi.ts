import { parse } from 'yaml';

// Reads the schemas of an OpenAPI file, and turns each one into the list of
// values that the API can send. Never opens another file or an address.

type JsonObject = Record<string, unknown>;
/** A schema as it is in the file. OpenAPI 3.1 also allows true and false. */
export type SchemaNode = JsonObject | boolean;

export interface IApiField {
  /** All of these apply, because allOf can describe a field twice. */
  nodes: SchemaNode[];
  required: boolean;
}

export interface IApiObject {
  kind: 'object';
  /** The name in components.schemas, when it has one. */
  name?: string;
  fields: Map<string, IApiField>;
  /** The schema of fields that are not listed, when the file gives one. */
  additional?: SchemaNode[];
  /** The $refs that a mapping can use for this object, such as a choice and the union it is in. */
  choices?: string[];
}

/** What a discriminator says about its field. Stands in for a schema. */
interface ITag {
  values: Set<string>;
  /** The values are keys of a mapping, and not the name of the schema. */
  mapped: boolean;
}

export type ApiVariant =
  | { kind: 'null' }
  | { kind: 'unknown' }
  | { kind: 'boolean'; values?: Set<boolean> }
  | { kind: 'number'; values?: Set<number>; integer: boolean }
  | { kind: 'string'; values?: Set<string>; format?: string }
  /** `length` when minItems and maxItems are the same. */
  | { kind: 'array'; items: SchemaNode[]; length?: number }
  | IApiObject;

/** A value of the API is one of `variants`. None means that it is never there. */
export interface IApiValue {
  variants: ApiVariant[];
  /** What the plugin cannot compare, as text for a message. */
  skipped: string[];
  /** The value is the name of a schema, because there is no mapping. */
  isSchemaName?: boolean;
}

const TYPES: string[] = ['null', 'boolean', 'number', 'integer', 'string', 'array', 'object'];

// These can add fields or change types, and have no form in TypeScript that
// the plugin can compare. Limits such as maxLength are not in the list: they
// never make a value fit another type.
const NOT_COMPARED: string[] = [
  'not',
  'if',
  'then',
  'else',
  'dependentSchemas',
  'patternProperties',
  'prefixItems',
  '$dynamicRef',
  '$recursiveRef',
  '$id'
];

// Keywords that matter to the comparison, and that OpenAPI 3.0 ignores next
// to a $ref.
const IGNORED_NEXT_TO_REF: string[] = [
  'nullable',
  'readOnly',
  'writeOnly',
  'type',
  'enum',
  'properties',
  'required',
  'items',
  'additionalProperties',
  'allOf',
  'oneOf',
  'anyOf'
];

const NO_VALUE: string = 'a schema that no value fits';

// Choices inside choices multiply. The largest public APIs stay far below.
// A flat union of 250 choices with 30 fields each takes 4 million steps.
const MAX_VARIANTS: number = 1_000;
const MAX_STEPS: number = 10_000_000;

/** Thrown for a schema or a type that would take all time and memory. */
export function tooLarge(): Error {
  return new Error('the schema and the type have too many combinations to compare. Use fewer choices in oneOf and anyOf, or compare the schema of each choice with its own type');
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads a property of its own, and not one such as `constructor`. */
function get(node: JsonObject, key: string): unknown {
  return Object.hasOwn(node, key) ? node[key] : undefined;
}

function toNode(value: unknown, where: string): SchemaNode {
  if (typeof value === 'boolean' || isObject(value)) return value;
  throw new Error(`${where} must be a schema, and it is ${JSON.stringify(value) ?? 'nothing'}`);
}

function toList(value: unknown, where: string): unknown[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  throw new Error(`${where} must be a list`);
}

/** The name of the schema in "#/components/schemas/Order". */
function toName(ref: string): string {
  return decodeURIComponent(ref.replace(/^#\/components\/schemas\//, '')).replaceAll('~1', '/').replaceAll('~0', '~');
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

function parseText(text: string, json: boolean): unknown {
  const source = text.replace(/^\uFEFF/, '');
  // `merge` reads "<<", which YAML 1.2 no longer has and people still use.
  return json ? (JSON.parse(source) as unknown) : (parse(source, { merge: true, logLevel: 'error' }) as unknown);
}

function intersectValues<T>(a: Set<T> | undefined, b: Set<T> | undefined): Set<T> | undefined {
  if (!a || !b) return a ?? b;
  return new Set([...a].filter((value) => b.has(value)));
}

/** Returns what fits both, or undefined when nothing does. */
function intersect(a: ApiVariant, b: ApiVariant): ApiVariant | undefined {
  if (a.kind === 'unknown') return b;
  if (b.kind === 'unknown') return a;
  let both: ApiVariant;
  if (a.kind === 'object' && b.kind === 'object') {
    const fields = new Map(a.fields);
    for (const [name, field] of b.fields) {
      const other = fields.get(name);
      fields.set(name, {
        nodes: unique([...(other?.nodes ?? []), ...field.nodes]),
        required: field.required || (other?.required ?? false)
      });
    }
    const additional = unique([...(a.additional ?? []), ...(b.additional ?? [])]);
    const choices = unique([...(a.choices ?? []), ...(b.choices ?? [])]);
    both = {
      kind: 'object',
      name: a.name ?? b.name,
      fields,
      ...(additional.length > 0 ? { additional } : {}),
      ...(choices.length > 0 ? { choices } : {})
    };
  } else if (a.kind === 'array' && b.kind === 'array') {
    const length = a.length ?? b.length;
    both = { kind: 'array', items: unique([...a.items, ...b.items]), ...(length === undefined ? {} : { length }) };
  } else if (a.kind === 'string' && b.kind === 'string') {
    both = { kind: 'string', values: intersectValues(a.values, b.values), format: a.format ?? b.format };
  } else if (a.kind === 'number' && b.kind === 'number') {
    both = { kind: 'number', values: intersectValues(a.values, b.values), integer: a.integer || b.integer };
  } else if (a.kind === 'boolean' && b.kind === 'boolean') {
    both = { kind: 'boolean', values: intersectValues(a.values, b.values) };
  } else {
    return a.kind === b.kind ? a : undefined;
  }
  return 'values' in both && both.values?.size === 0 ? undefined : both;
}

/** Joins the variants of the same kind, except arrays and objects. */
function unite(variants: ApiVariant[]): ApiVariant[] {
  if (variants.some(({ kind }) => kind === 'unknown')) return [{ kind: 'unknown' }];
  const joined: ApiVariant[] = [];
  for (const variant of variants) {
    const index = joined.findIndex(({ kind }) => kind === variant.kind);
    const other = joined[index];
    if (!other || variant.kind === 'object' || variant.kind === 'array') {
      if (!joined.includes(variant)) joined.push(variant);
    } else if ('values' in variant || 'values' in other) {
      const values = (one: ApiVariant): Set<unknown> | undefined => ('values' in one ? one.values : undefined);
      const [first, second] = [values(other), values(variant)];
      joined[index] = { ...other, values: first && second ? new Set([...first, ...second]) : undefined } as ApiVariant;
    }
  }
  return joined;
}

export class OpenApiFile {
  private readonly _root: JsonObject;
  /** OpenAPI 3.0 has `nullable`, and ignores everything next to a $ref. */
  private readonly _is30: boolean;
  private readonly _values: Map<SchemaNode, IApiValue> = new Map();
  /** The same for a field, which is compared with each part of a union. */
  private readonly _fieldValues: WeakMap<SchemaNode[], IApiValue> = new WeakMap();
  private readonly _refs: Map<unknown, IApiValue> = new Map();
  private readonly _tags: Map<SchemaNode, ITag> = new Map();
  private readonly _tagNodes: Map<string, SchemaNode> = new Map();
  private readonly _refNodes: Map<unknown, SchemaNode> = new Map();
  private readonly _changed: Map<IApiObject, Map<string, IApiObject>> = new Map();
  private readonly _divided: Map<IApiObject, IApiObject[]> = new Map();
  /** How often a schema was found inside itself. */
  private _cuts: number = 0;
  private _steps: number = 0;

  /** Throws when the text is not an OpenAPI 3 file. */
  public constructor(text: string, json: boolean) {
    const root = parseText(text, json);
    if (!isObject(root)) throw new Error('it is not an OpenAPI file');
    const swagger = get(root, 'swagger');
    if (swagger !== undefined) {
      throw new Error(
        `it is a Swagger ${String(swagger)} file, and this plugin reads OpenAPI 3.0 and 3.1. Convert it to OpenAPI 3 first, or let the API write OpenAPI 3`
      );
    }
    const version = get(root, 'openapi');
    if (version === undefined) throw new Error('it has no "openapi" field, so it is not an OpenAPI file');
    // YAML reads an unquoted 3.0 as the number 3. 3.2 has the schemas of 3.1.
    if (!/^3(\.[0-2](\.|$)|$)/.test(String(version))) {
      throw new Error(`it is OpenAPI ${String(version)}, and this plugin reads OpenAPI 3.0 and 3.1`);
    }
    this._root = root;
    this._is30 = /^3(\.0|$)/.test(String(version));
  }

  /** Finds a schema by its name in components.schemas. */
  public getSchema(name: string): SchemaNode {
    const components = get(this._root, 'components');
    const schemas = isObject(components) ? get(components, 'schemas') : undefined;
    const found = isObject(schemas) ? get(schemas, name) : undefined;
    if (found !== undefined) return toNode(found, `The schema "${name}"`);
    const names = isObject(schemas) ? Object.keys(schemas) : [];
    const similar = names.filter((other) => other.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(other.toLowerCase()));
    const listed = (similar.length > 0 ? similar : names).slice(0, 5).map((other) => `"${other}"`);
    throw new Error(
      listed.length > 0
        ? `components.schemas does not have it. It has ${listed.join(', ')}${names.length > listed.length ? ' and others' : ''}`
        : 'the file has no components.schemas'
    );
  }

  /** Call this before each comparison, which has a limit of its own. */
  public resetLimit(): void {
    this._steps = 0;
  }

  /** What the API can send for a value that all of `nodes` describe. */
  public getValue(nodes: SchemaNode[]): IApiValue {
    const known = this._fieldValues.get(nodes);
    if (known) return known;
    const value = this._combine(nodes);
    this._fieldValues.set(nodes, value);
    return value;
  }

  private _combine(nodes: SchemaNode[]): IApiValue {
    let variants: ApiVariant[] = [{ kind: 'unknown' }];
    const skipped: string[] = [];
    const tags: ITag[] = [];
    let never = false;
    for (const node of nodes) {
      const tag = this._tags.get(node);
      if (tag) {
        tags.push(tag);
        continue;
      }
      let value = this._values.get(node);
      if (!value) {
        value = this._read(node, []);
        this._values.set(node, value);
      }
      // The schema `false`
      if (value.variants.length === 0) never = true;
      variants = this._intersectAll(variants, value.variants);
      skipped.push(...value.skipped);
    }
    if (never) return { variants: [], skipped: unique(skipped) };
    // A mapping of one discriminator is more exact than a name from another.
    const mapped = tags.some((tag) => tag.mapped);
    const keys = tags
      .filter((tag) => tag.mapped === mapped)
      .map((tag) => tag.values)
      .reduce<Set<string> | undefined>(intersectValues, undefined);
    if (variants.length === 0 || keys?.size === 0) return { variants: [{ kind: 'unknown' }], skipped: unique([...skipped, NO_VALUE]) };
    if (!keys) return { variants, skipped: unique(skipped) };
    const isSchemaName = !mapped && !variants.some((variant) => 'values' in variant && variant.values);
    return { variants: this._useKeys(variants, keys), skipped: unique(skipped), isSchemaName };
  }

  /**
   * Makes one object for each value of the field of a discriminator, because
   * a type can have one part for each: { k: 'cat' } | { k: 'lion' }. Returns
   * the same objects for the same one, so that each is compared once.
   */
  public divide(object: IApiObject): IApiObject[] {
    const known = this._divided.get(object);
    if (known) return known;
    let objects = [object];
    for (const [name, field] of object.fields) {
      if (!field.nodes.some((node) => this._tags.has(node))) continue;
      const values = this.getValue(field.nodes).variants.flatMap((variant) =>
        'values' in variant && variant.values ? [...variant.values].map(String) : []
      );
      if (values.length < 2) continue;
      if (objects.length * values.length > MAX_VARIANTS) throw tooLarge();
      const own = field.nodes.filter((node) => !this._tags.has(node));
      objects = objects.flatMap((one) =>
        values.map((value) => {
          this._step();
          const nodes = [...own, this._toTag([value], true)];
          return { ...one, fields: new Map(one.fields).set(name, { ...field, nodes }) };
        })
      );
    }
    this._divided.set(object, objects);
    return objects;
  }

  /** Whether a field has readOnly or writeOnly, also through a $ref or allOf. */
  public hasFlag(nodes: SchemaNode[], flag: 'readOnly' | 'writeOnly', seen: SchemaNode[] = []): boolean {
    return nodes.some((node) => {
      this._step();
      if (typeof node === 'boolean' || seen.includes(node)) return false;
      const next = [...seen, node];
      const ref = get(node, '$ref');
      if (ref !== undefined && this.hasFlag([this._resolve(ref)], flag, next)) return true;
      if (ref !== undefined && this._is30) return false;
      if (get(node, flag) === true) return true;
      return this.hasFlag(toList(get(node, 'allOf'), 'allOf').map((item) => toNode(item, 'allOf')), flag, next);
    });
  }

  /** What a value looks like, in the words of TypeScript. */
  public describe({ variants }: IApiValue, depth: number = 0): string {
    const list = <T>(values: Set<T>): string => [...values].map((value) => JSON.stringify(value)).join(' | ');
    const texts = variants.map((variant) => {
      this._step();
      switch (variant.kind) {
        case 'unknown':
          return 'any value';
        case 'string':
          return variant.values ? list<string>(variant.values) : variant.format ? `string (${variant.format})` : 'string';
        case 'number':
          return variant.values ? list<number>(variant.values) : variant.integer ? 'integer' : 'number';
        case 'boolean':
          return variant.values ? list<boolean>(variant.values) : 'boolean';
        case 'array': {
          const items = depth > 2 ? '…' : this.describe(this.getValue(variant.items), depth + 1);
          const length = variant.length === undefined ? '' : ` with ${variant.length} items`;
          return `${items.includes(' | ') ? `(${items})[]` : `${items}[]`}${length}`;
        }
        case 'object': {
          if (variant.name) return variant.name;
          if (variant.fields.size > 0 || !variant.additional) return 'object';
          return `map of ${depth > 2 ? '…' : this.describe(this.getValue(variant.additional), depth + 1)}`;
        }
        default:
          return variant.kind;
      }
    });
    return unique(texts).join(' | ') || 'nothing';
  }

  private _step(cost: number = 1): void {
    this._steps += cost;
    if (this._steps > MAX_STEPS) throw tooLarge();
  }

  private _intersectAll(a: ApiVariant[], b: ApiVariant[]): ApiVariant[] {
    const both: ApiVariant[] = [];
    for (const one of a) {
      for (const other of b) {
        this._step();
        const fitting = intersect(one, other);
        if (fitting) both.push(fitting);
        if (both.length > MAX_VARIANTS) throw tooLarge();
      }
    }
    return both;
  }

  private _unite(variants: ApiVariant[]): ApiVariant[] {
    const joined = unite(variants);
    if (joined.length > MAX_VARIANTS) throw tooLarge();
    return joined;
  }

  /**
   * Keeps the values that are also keys. When the field lists its values and
   * none of them is a key, the keys are wrong, and the field is right.
   */
  private _useKeys(variants: ApiVariant[], keys: Set<string>): ApiVariant[] {
    let found = false;
    const fitting = variants.flatMap((variant): ApiVariant[] => {
      if (variant.kind === 'unknown') return [{ kind: 'string', values: keys }];
      if (variant.kind !== 'string' && variant.kind !== 'number' && variant.kind !== 'boolean') return [variant];
      if (!variant.values) return [variant.kind === 'string' ? { ...variant, values: keys } : variant];
      // The keys are text, also for a field that is a number.
      const values = new Set([...variant.values].filter((value) => keys.has(String(value))));
      if (values.size === 0) return [];
      found = true;
      return [{ ...variant, values } as ApiVariant];
    });
    return found || fitting.length === variants.length ? fitting : variants;
  }

  /** Returns the same schema for the same $ref, so that it is compared once. */
  private _share(node: SchemaNode): SchemaNode {
    if (typeof node === 'boolean' || get(node, '$ref') === undefined || Object.keys(node).length > 1) return node;
    const shared = this._refNodes.get(node.$ref) ?? node;
    this._refNodes.set(node.$ref, shared);
    return shared;
  }

  /** Returns the same schema for the same values, so that the comparison sees it. */
  private _toTag(values: string[], mapped: boolean): SchemaNode {
    const id = JSON.stringify([mapped, values]);
    const node = this._tagNodes.get(id) ?? {};
    this._tagNodes.set(id, node);
    this._tags.set(node, { values: new Set(values), mapped });
    return node;
  }

  /** Adds what the discriminator of `node` says about one of its choices. */
  private _readChoice(node: JsonObject, choice: SchemaNode, stack: SchemaNode[]): IApiValue {
    const value = this._read(choice, stack);
    const ref = isObject(choice) ? get(choice, '$ref') : undefined;
    const discriminator = get(node, 'discriminator');
    const field = isObject(discriminator) ? get(discriminator, 'propertyName') : undefined;
    const mapping = isObject(discriminator) ? get(discriminator, 'mapping') : undefined;
    const entries = isObject(mapping) ? Object.entries(mapping) : [];
    const isUnion = this._isUnion(choice, value);

    return {
      ...value,
      variants: value.variants.map((variant) => {
        if (variant.kind !== 'object') return variant;
        // An inline schema has no $ref, and what it has is from its allOf.
        const before = typeof ref === 'string' || isUnion ? (variant.choices ?? []) : [];
        const choices = unique([...before, ...(typeof ref === 'string' ? [ref] : [])]);
        const object = choices.length === (variant.choices ?? []).length ? variant : this._change(variant, { choices });
        if (typeof field !== 'string') return object;

        const keys = entries.filter(([, target]) => choices.some((item) => target === item || target === toName(item))).map(([key]) => key);
        const own = object.fields.get(field);
        const known = (own?.nodes ?? []).map((item) => this._tags.get(item)).filter((tag) => tag !== undefined);
        // The discriminator of an inner union is closer, unless only this
        // one has a mapping.
        if (known.some(({ mapped }) => mapped) || (keys.length === 0 && known.length > 0)) return object;
        if (keys.length === 0 && (isUnion || typeof ref !== 'string')) return object;
        return this._change(object, { field, keys: keys.length > 0 ? keys : [toName(ref as string)], mapped: keys.length > 0 });
      })
    };
  }

  /**
   * Returns a copy, and the same copy for the same change. Otherwise each use
   * of a schema is a new object, and is compared again each time.
   */
  private _change(object: IApiObject, change: { choices: string[] } | { field: string; keys: string[]; mapped: boolean }): IApiObject {
    const known = this._changed.get(object) ?? new Map<string, IApiObject>();
    this._changed.set(object, known);
    const id = JSON.stringify(change);
    let copy = known.get(id);
    if (!copy) {
      if ('choices' in change) {
        copy = { ...object, choices: change.choices };
      } else {
        const own = object.fields.get(change.field);
        const nodes = [...(own?.nodes ?? []), this._toTag(change.keys, change.mapped)];
        copy = { ...object, fields: new Map(object.fields).set(change.field, { nodes, required: own?.required ?? true }) };
      }
      known.set(id, copy);
    }
    return copy;
  }

  /** A union is not one schema with one name. */
  private _isUnion(node: SchemaNode, { variants }: IApiValue): boolean {
    return variants.filter(({ kind }) => kind === 'object').length > 1 || this._hasChoices(node);
  }

  /** Whether a schema is a oneOf or anyOf, also behind a $ref. */
  private _hasChoices(node: SchemaNode, seen: SchemaNode[] = []): boolean {
    if (typeof node === 'boolean' || seen.includes(node)) return false;
    if (Object.hasOwn(node, 'oneOf') || Object.hasOwn(node, 'anyOf')) return true;
    const ref = get(node, '$ref');
    return ref !== undefined && this._hasChoices(this._resolve(ref), [...seen, node]);
  }

  private _resolve(ref: unknown): SchemaNode {
    if (typeof ref !== 'string') throw new Error(`"$ref" must be text, and it is ${JSON.stringify(ref)}`);
    if (!ref.startsWith('#')) {
      throw new Error(
        `"$ref": "${ref}" points outside the file, and this plugin reads only the OpenAPI file itself. Bundle everything into one file first, for example with "npx @redocly/cli bundle"`
      );
    }
    if (ref !== '#' && !ref.startsWith('#/')) {
      throw new Error(`"$ref": "${ref}" is an anchor, which this plugin cannot follow. Use a path such as "#/components/schemas/Order"`);
    }
    let found: unknown = this._root;
    for (const part of ref.split('/').slice(1)) {
      let key: string;
      try {
        key = decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~');
      } catch {
        throw new Error(`"$ref": "${ref}" is not a valid path`);
      }
      if (Array.isArray(found)) found = (found as unknown[])[Number(key)];
      else found = isObject(found) ? get(found, key) : undefined;
      if (found === undefined) throw new Error(`"$ref": "${ref}" points to something that is not in the file`);
    }
    return toNode(found, `"$ref": "${ref}"`);
  }

  /** `stack` has the schemas that this one is a part of. */
  private _read(node: SchemaNode, stack: SchemaNode[]): IApiValue {
    // Takes longer than to combine two values, and is done once per schema,
    // except for choices that contain each other.
    this._step(10);
    if (typeof node === 'boolean') return { variants: node ? [{ kind: 'unknown' }] : [], skipped: [] };
    const has = (key: string): boolean => Object.hasOwn(node, key);
    const ref = get(node, '$ref');
    const skipped: string[] = [];

    if (stack.includes(node)) {
      this._cuts += 1;
      // A base with a oneOf of schemas that each include the base. What is
      // meant is the base without its choices.
      if (has('oneOf') || has('anyOf')) return { variants: this._readOwn(node, skipped), skipped };
      return { variants: [{ kind: 'unknown' }], skipped: ['a schema that is made of itself'] };
    }
    const inside = [...stack, node];

    if (ref !== undefined && this._is30) {
      for (const key of IGNORED_NEXT_TO_REF.filter(has)) skipped.push(`"${key}" next to a $ref, which OpenAPI 3.0 ignores,`);
      const value = this._readRef(ref, inside);
      return { variants: value.variants, skipped: [...skipped, ...value.skipped] };
    }

    for (const key of NOT_COMPARED.filter(has)) skipped.push(`"${key}"`);
    if (isObject(get(node, 'unevaluatedProperties'))) skipped.push('"unevaluatedProperties"');
    if (has('nullable') && !this._is30) skipped.push('"nullable", which is not in OpenAPI 3.1,');

    let variants = this._readOwn(node, skipped);
    const narrow = (value: IApiValue): void => {
      variants = this._intersectAll(variants, value.variants);
      skipped.push(...value.skipped);
    };
    if (ref !== undefined) narrow(this._readRef(ref, inside));
    for (const part of toList(get(node, 'allOf'), 'allOf')) narrow(this._read(toNode(part, 'allOf'), inside));
    for (const key of ['oneOf', 'anyOf']) {
      if (!has(key)) continue;
      const choices = toList(get(node, key), key).map((choice) => this._readChoice(node, toNode(choice, key), inside));
      narrow({ variants: this._unite(choices.flatMap((choice) => choice.variants)), skipped: choices.flatMap((choice) => choice.skipped) });
    }
    if (variants.length === 0) {
      variants = [{ kind: 'unknown' }];
      skipped.push(NO_VALUE);
    }
    if (this._is30 && get(node, 'nullable') === true) variants = unite([...variants, { kind: 'null' }]);
    return { variants, skipped: unique(skipped) };
  }

  /**
   * Returns the same object for the same `ref`, so that the comparison sees
   * that it is the same. Not when that depends on what the schema is in.
   */
  private _readRef(ref: unknown, stack: SchemaNode[]): IApiValue {
    const known = this._refs.get(ref);
    if (known) return known;
    const target = this._resolve(ref);
    const cuts = this._cuts;
    let value = this._read(target, stack);
    if (!this._isUnion(target, value)) {
      value = { ...value, variants: value.variants.map((variant) => (variant.kind === 'object' ? { ...variant, choices: [String(ref)] } : variant)) };
    }
    const name = /^#\/components\/schemas\/([^/]+)$/.exec(String(ref))?.[1];
    // A schema with choices keeps the names of the choices.
    if (name && typeof target !== 'boolean' && !Object.hasOwn(target, 'oneOf') && !Object.hasOwn(target, 'anyOf')) {
      value = {
        ...value,
        variants: value.variants.map((variant) => (variant.kind === 'object' ? { ...variant, name: decodeURIComponent(name) } : variant))
      };
    }
    if (this._cuts === cuts) this._refs.set(ref, value);
    return value;
  }

  /** Reads a schema without $ref, allOf, oneOf, anyOf and nullable. */
  private _readOwn(node: JsonObject, skipped: string[]): ApiVariant[] {
    const has = (key: string): boolean => Object.hasOwn(node, key);
    const type = get(node, 'type');
    let types: string[] | undefined;
    if (type !== undefined) {
      types = (Array.isArray(type) ? (type as unknown[]) : [type]).map((item) => {
        if (typeof item !== 'string' || !TYPES.includes(item)) {
          throw new Error(`"type": ${JSON.stringify(item)} is not one of ${TYPES.join(', ')}`);
        }
        return item;
      });
    } else if (['properties', 'required', 'additionalProperties', 'patternProperties'].some(has)) {
      types = ['object'];
    } else if (has('items') || has('prefixItems')) {
      types = ['array'];
    }

    if (has('enum') || has('const')) {
      const values = has('const') ? [get(node, 'const')] : toList(get(node, 'enum'), 'enum');
      return this._readValues(values, types, skipped);
    }
    if (!types) return [{ kind: 'unknown' }];

    return unite(
      types.map((item): ApiVariant => {
        switch (item) {
          case 'string': {
            // How OpenAPI 3.1 writes the format "binary"
            const raw = get(node, 'contentMediaType') === 'application/octet-stream' && !has('contentEncoding');
            const format = raw ? 'binary' : get(node, 'format');
            return { kind: 'string', ...(typeof format === 'string' ? { format } : {}) };
          }
          case 'number':
          case 'integer':
            // ["integer", "number"] is a number
            return { kind: 'number', integer: item === 'integer' && !types.includes('number') };
          case 'array': {
            const length = get(node, 'minItems');
            const fixed = typeof length === 'number' && length === get(node, 'maxItems');
            return { kind: 'array', items: [has('items') ? this._share(toNode(get(node, 'items'), 'items')) : true], ...(fixed ? { length } : {}) };
          }
          case 'object':
            return this._readObject(node);
          default:
            return { kind: item as 'null' | 'boolean' };
        }
      })
    );
  }

  private _readValues(values: unknown[], types: string[] | undefined, skipped: string[]): ApiVariant[] {
    const fitting = values.filter((value) => {
      const kind = value === null ? 'null' : typeof value;
      if (!['null', 'string', 'number', 'boolean'].includes(kind)) {
        skipped.push(`the enum value ${JSON.stringify(value)}`);
        return false;
      }
      if (!types || types.includes(kind) || (types.includes('integer') && Number.isInteger(value))) return true;
      // null is often in an enum and not in its type. It then has no effect.
      if (kind !== 'null') skipped.push(`the enum value ${JSON.stringify(value)}, which is not of type ${types.join(' or ')},`);
      return false;
    });
    if (fitting.length === 0) {
      throw new Error(
        `an enum has no value that fits its type${types ? ` ${types.join(' or ')}` : ''}: ${JSON.stringify(values)}. In YAML, put quotes around text that looks like a number`
      );
    }
    return unite(
      fitting.map((value): ApiVariant => {
        if (typeof value === 'string') return { kind: 'string', values: new Set([value]) };
        if (typeof value === 'number') return { kind: 'number', values: new Set([value]), integer: false };
        if (typeof value === 'boolean') return { kind: 'boolean', values: new Set([value]) };
        return { kind: 'null' };
      })
    );
  }

  private _readObject(node: JsonObject): IApiObject {
    const properties = get(node, 'properties') ?? {};
    if (!isObject(properties)) throw new Error('"properties" must be an object');
    const required = new Set(toList(get(node, 'required'), 'required').map(String));
    const fields = new Map<string, IApiField>();
    for (const [name, value] of Object.entries(properties)) {
      fields.set(name, { nodes: [this._share(toNode(value, `The field "${name}"`))], required: required.has(name) });
    }
    // Often the field itself is in another part of an allOf.
    for (const name of required) if (!fields.has(name)) fields.set(name, { nodes: [], required: true });
    const additional = get(node, 'additionalProperties');
    const typed = isObject(additional) && Object.keys(additional).length > 0;
    return { kind: 'object', fields, ...(typed ? { additional: [additional] } : {}) };
  }
}
