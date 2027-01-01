import type ts from 'typescript';
import { tooLarge, type ApiVariant, type IApiObject, type IApiValue, type OpenApiFile, type SchemaNode } from './openApi.js';
import { accepts, type IArrayType, type ILiterals, type IFieldType, type IObjectType, type ITypeParts, type TypeReader } from './typeReader.js';

// Compares a schema with a type. The question is always: does every value
// that the API describes fit the type? A type that accepts more is fine.

/** A difference that does not fail the build. */
export type Note =
  /** The API can leave the field out, and the type says that it is there. */
  | 'optional'
  /** Only requests have the field, and the type says that it is there. */
  | 'writeOnly'
  /** An optional field, or a method, that the API does not have. */
  | 'onlyInType'
  /** The API says string or number, and the type lists values. */
  | 'narrower'
  /** A readOnly or writeOnly field that the type does not have. */
  | 'oneDirection'
  /** The type has no field of this name, and has an index signature. */
  | 'index'
  /** The API can send other fields too, and the type has only some. */
  | 'moreFields'
  /** The API has a list of any length, and the type has a fixed one. */
  | 'length'
  /** The API can send the items in any order, and the type has one order. */
  | 'order'
  /** The API can send null, and the project has strictNullChecks off. */
  | 'null'
  /** The API has one object, and it fits only all parts of a union together. */
  | 'union';

export interface IFinding {
  path: string;
  text: string;
  /** The name of a field that one of the two does not have. */
  field?: string;
  /** Where the type says it. */
  at?: ts.Node;
  /** Nothing below this path was compared. */
  stopped?: boolean;
  /** Nothing in the whole contract was compared. */
  whole?: boolean;
}

export interface INote {
  note: Note;
  path: string;
  /** The field that only the type has. */
  field?: string;
}

export interface IComparison {
  /** Differences that fail the build. */
  errors: IFinding[];
  /** What the plugin could not compare. */
  warnings: IFinding[];
  notes: INote[];
  fieldCount: number;
}

/**
 * The comparison of one schema with one type. Schemas and types can contain
 * themselves, so this is a graph: each pair is compared once, and `fits` is
 * settled when all of them are known.
 */
interface IPart {
  /** What is found in this part. The paths start here. */
  errors: IFinding[];
  warnings: IFinding[];
  notes: INote[];
  /** Left out on purpose, which is a mistake for the whole contract. */
  unchecked?: string;
  /** All of these must fit. */
  children: { segment: string; part: IPart; at?: ts.Node }[];
  /** One option of each choice must fit. */
  choices: IChoice[];
  isObject: boolean;
  fits: boolean;
}

interface IChoice {
  options: IPart[];
  /** Fields of the other objects that the API can send here. */
  others: Set<string>;
}

// Fields and items inside each other. A generic type can grow forever:
// interface Node<T> { next: Node<T[]> }
const MAX_DEPTH: number = 100;
const MAX_PARTS: number = 300_000;
const MAX_STEPS: number = 500_000;
// Each part looks up what it contains, also when that is known.
const MAX_LOOKUPS: number = 5_000_000;

// What fetch gives for a file, which is not JSON.
const FILE_TYPES: RegExp = /^(Blob|File|ArrayBuffer|Uint8Array|ReadableStream)\b/;

function toSegment(name: string): string {
  return /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`;
}

function choiceFits({ options }: IChoice): boolean {
  return options.some(({ fits }) => fits);
}

/** The option with the fewest differences. */
function best({ options }: IChoice): IPart {
  const count = (part: IPart): number[] => [
    part.errors.length + part.children.filter((child) => !child.part.fits).length + part.choices.filter((choice) => !choiceFits(choice)).length,
    part.warnings.length,
    part.notes.length
  ];
  const candidates = choiceFits({ options, others: new Set() }) ? options.filter(({ fits }) => fits) : options;
  return candidates.reduce((a, b) => {
    const [first, second] = [count(a), count(b)];
    const difference = first.map((value, index) => value - (second[index] ?? 0)).find((value) => value !== 0) ?? 0;
    return difference <= 0 ? a : b;
  });
}

/** Joins the parts of a union into one type that has every field. */
function joinObjects(objects: IObjectType[]): IObjectType {
  const fields = new Map<string, IFieldType>();
  for (const name of new Set(objects.flatMap((object) => [...object.fields.keys()]))) {
    const found = objects.map((object) => object.fields.get(name)).filter((field) => field !== undefined);
    fields.set(name, {
      types: [...new Set(found.flatMap(({ types }) => types))],
      optional: found.length < objects.length || found.some(({ optional }) => optional),
      isCode: found.every(({ isCode }) => isCode),
      declaration: found[0]?.declaration
    });
  }
  return { fields, index: objects.flatMap(({ index }) => index), declaration: objects[0]?.declaration };
}

class Comparer {
  /** The fields of the API that were compared. */
  private readonly _fields: Set<unknown> = new Set();
  private readonly _api: OpenApiFile;
  private readonly _reader: TypeReader;
  private readonly _ids: Map<unknown, number> = new Map();
  private readonly _parts: Map<string, IPart> = new Map();
  /** The parts that still have to be compared. */
  private readonly _queue: { depth: number; fill: () => void }[] = [];
  private _depth: number = 0;
  private _lookups: number = 0;

  public constructor(api: OpenApiFile, reader: TypeReader) {
    this._api = api;
    this._reader = reader;
  }

  public compare(schema: SchemaNode, type: ts.Type): IComparison {
    const root = this._getValuePart([schema], [type]);
    // The queue grows while this runs.
    for (const { depth, fill } of this._queue) {
      this._depth = depth;
      if (depth > MAX_DEPTH) {
        throw new Error(
          `the schema and the type are more than ${MAX_DEPTH} levels deep. If a part repeats itself, make it unknown. If not, compare an inner schema with its own type`
        );
      }
      if (this._parts.size > MAX_PARTS) throw tooLarge();
      fill();
    }
    this._settle();
    return this._collect(root);
  }

  /** Finds the parts that do not fit, until no other part changes. */
  private _settle(): void {
    // What a part contains comes after it, so go backwards.
    const parts = [...this._parts.values()].reverse();
    let changed = true;
    while (changed) {
      changed = false;
      for (const part of parts) {
        if (!part.fits) continue;
        part.fits = part.errors.length === 0 && part.children.every((child) => child.part.fits) && part.choices.every(choiceFits);
        if (!part.fits) changed = true;
      }
    }
  }

  /** Lists what was found, with the shortest path to each problem. */
  private _collect(root: IPart): IComparison {
    const found: IComparison = { errors: [], warnings: [], notes: [], fieldCount: this._fields.size };
    const seen = new Set<string>();
    const reported = new Set<string>();
    const add = (to: IFinding[], finding: IFinding, path: string, at: ts.Node | undefined): void => {
      const place = finding.at ?? at;
      // The same change fixes both.
      const key = [finding.field, finding.text, place && this._toId(place), place ? '' : path].join('\n');
      if (reported.has(key)) return;
      reported.add(key);
      const full = path + finding.path;
      to.push({ ...finding, path: full, at: place, whole: finding.stopped && /^(\[\])*$/.test(full) });
    };
    // `inside` has the parts that led here, without a field in between. An
    // array can contain itself: type T = string | [T, T]
    const steps: { part: IPart; path: string; inside: IPart[]; at?: ts.Node; others?: Set<string> }[] = [{ part: root, path: '', inside: [] }];
    for (const { part, path, inside, at, others } of steps) {
      if (steps.length > MAX_STEPS) throw tooLarge();
      const key = part.isObject ? `${this._toId(part)}` : `${this._toId(part)} ${at ? this._toId(at) : ''} ${path}`;
      if (seen.has(key) || inside.includes(part)) continue;
      seen.add(key);
      for (const finding of part.errors) add(found.errors, finding, path, at);
      for (const finding of part.warnings) add(found.warnings, finding, path, at);
      if (part.unchecked && /^(\[\])*$/.test(path)) add(found.warnings, { path: '', text: part.unchecked, stopped: true }, path, at);
      for (const note of part.notes) {
        if (note.field === undefined || !others?.has(note.field)) found.notes.push({ note: note.note, path: path + note.path });
      }
      const next = part.isObject ? [] : [...inside, part];
      for (const child of part.children) steps.push({ part: child.part, path: path + child.segment, inside: next, at: child.at ?? at });
      for (const choice of part.choices) steps.push({ part: best(choice), path, inside: next, at, others: choice.others });
    }
    return found;
  }

  private _toId(item: unknown): number {
    const id = this._ids.get(item) ?? this._ids.size;
    this._ids.set(item, id);
    return id;
  }

  /** Returns the part for these, and compares them later if they are new. */
  private _getPart(key: unknown[][], isObject: boolean, fill: (part: IPart) => void, depth: number = this._depth): IPart {
    this._lookups += 1;
    if (this._lookups > MAX_LOOKUPS) throw tooLarge();
    const id = `${isObject}/${key.map((items) => items.map((item) => this._toId(item)).join()).join('/')}`;
    let part = this._parts.get(id);
    if (!part) {
      const created: IPart = { errors: [], warnings: [], notes: [], children: [], choices: [], isObject, fits: true };
      part = created;
      this._parts.set(id, part);
      this._queue.push({ depth, fill: () => fill(created) });
    }
    return part;
  }

  private _getValuePart(nodes: SchemaNode[], types: ts.Type[]): IPart {
    // Only a field or an item is a level. The other parts are at the same one.
    return this._getPart([nodes, types], false, (part) => this._compareValue(nodes, types, part), this._depth + 1);
  }

  private _getObjectPart(api: IApiObject, types: IObjectType[]): IPart {
    return this._getPart([[api], types], true, (part) => {
      const [first] = types;
      if (types.length > 1) part.notes.push({ note: 'union', path: '' });
      if (first) this._compareObject(api, types.length > 1 ? joinObjects(types) : first, part);
    });
  }

  private _compareValue(nodes: SchemaNode[], types: ts.Type[], result: IPart): void {
    const parts = this._reader.getParts(types);
    const value = this._api.getValue(nodes);
    const anything = value.variants.some(({ kind }) => kind === 'unknown');
    const stop = (text: string): void => void result.warnings.push({ path: '', text, stopped: true });

    if (parts.any === 'unresolved') {
      result.errors.push({ path: '', text: 'TypeScript cannot find this type. Check its name and its import' });
      return;
    }
    // `unknown` makes the code look before it uses the value.
    if (parts.unknown || (parts.any && anything && value.skipped.length === 0)) {
      result.unchecked = `the type is ${parts.any ? 'any' : 'unknown'}, so this contract checks nothing. Name a type that has fields or values`;
      return;
    }
    if (parts.any) {
      stop('the type is any. Give it a type, or make it unknown to leave it unchecked');
      return;
    }
    for (const skipped of value.skipped) {
      result.warnings.push({ path: '', text: `the plugin cannot compare ${skipped} in the OpenAPI file`, stopped: anything });
    }
    if (anything) {
      if (value.skipped.length === 0) {
        stop(`the OpenAPI file does not say what this is, and the type says ${this._describeType(types)}. Describe it there, or make the type unknown`);
      }
      return;
    }
    if (parts.unreadable.length > 0) {
      stop(`the plugin cannot read the type ${parts.unreadable.join(' | ')}. Use a type without open parameters`);
      return;
    }

    const wrong: ApiVariant[] = [];
    for (const variant of value.variants) {
      if (variant.kind !== 'object' && !this._fits(variant, parts, result)) wrong.push(variant);
    }
    const apiObjects = value.variants.filter((variant) => variant.kind === 'object');
    if (apiObjects.length > 0 && parts.objects.length === 0) wrong.push(...apiObjects);

    if (wrong.length > 0) this._addMismatch(value, wrong, types, parts, result);
    if (parts.objects.length === 0) return;
    const others = new Set(apiObjects.flatMap(({ fields }) => [...fields.keys()]));
    for (const object of apiObjects.flatMap((item) => this._api.divide(item))) {
      const options = parts.objects.map((type) => this._getObjectPart(object, [type]));
      // One object with a field that says which kind it is, for which the
      // type has a union. With more objects in the API, this could hide that
      // a field is in the wrong one.
      if (apiObjects.length === 1 && this._isDiscriminated(parts.objects)) options.push(this._getObjectPart(object, parts.objects));
      result.choices.push({ options, others });
    }
  }

  /** Whether a field lists its values in each part of a union. */
  private _isDiscriminated(objects: IObjectType[]): boolean {
    const [first, ...others] = objects;
    if (!first || others.length === 0) return false;
    return [...first.fields.keys()].some((name) =>
      objects.every(({ fields }) => {
        const { strings, numbers, booleans } = this._reader.getParts(fields.get(name)?.types ?? []);
        const literals = [strings, numbers, booleans].filter((item) => item !== undefined);
        return literals.length > 0 && literals.every(({ all, values, tests }) => !all && (values.size > 0 || tests.length > 0));
      })
    );
  }

  private _addMismatch(value: IApiValue, wrong: ApiVariant[], types: ts.Type[], parts: ITypeParts, result: IPart): void {
    // Name only the values that are missing from a list
    const missing = wrong.map((variant): ApiVariant => {
      if (variant.kind === 'string' && variant.values && parts.strings) {
        return { ...variant, values: new Set([...variant.values].filter((item) => !accepts(parts.strings, item))) };
      }
      if (variant.kind === 'number' && variant.values && parts.numbers) {
        return { ...variant, values: new Set([...variant.values].filter((item) => !accepts(parts.numbers, item))) };
      }
      return variant;
    });
    const all = this._api.describe(value);
    const some = this._api.describe({ variants: missing, skipped: [] });
    const hint = parts.other.length > 0 && !parts.other.every((name) => name.includes('=>')) ? '. JSON has no such type' : '';
    const source = value.isSchemaName
      ? '. Without a "mapping", the value is the name of the schema. Add a "mapping" to the discriminator in the OpenAPI file if the API sends another'
      : '';
    result.errors.push({
      path: '',
      text: `the API says ${all}, and the type says ${this._describeType(types)}${some === all ? '' : `, without ${some}`}${hint}${source}`
    });
  }

  /** Compares everything except objects. */
  private _fits(variant: ApiVariant, parts: ITypeParts, result: IPart): boolean {
    switch (variant.kind) {
      case 'null':
        if (!parts.null && !this._reader.strictNullChecks) result.notes.push({ note: 'null', path: '' });
        return parts.null || !this._reader.strictNullChecks;
      case 'string':
        if (variant.format === 'binary' && parts.other.some((name) => FILE_TYPES.test(name))) return true;
        return this._fitsValues(variant.values, parts.strings, result);
      case 'number':
        return this._fitsValues(variant.values, parts.numbers, result);
      case 'boolean':
        return this._fitsValues(variant.values, parts.booleans, result);
      case 'array': {
        // A list of three never fits a type for two.
        const arrays = parts.arrays.filter(({ length }) => length === undefined || variant.length === undefined || length === variant.length);
        if (arrays.length === 0) return false;
        const options = arrays.map((array) =>
          // By its own key, because a union can have more than one array.
          this._getPart([[variant], [array.tuple], array.elements], false, (part) => this._compareItems(variant, array, part))
        );
        result.choices.push({ options, others: new Set() });
        return true;
      }
      default:
        return true;
    }
  }

  private _compareItems(api: ApiVariant & { kind: 'array' }, { elements, tuple, length }: IArrayType, result: IPart): void {
    if (length !== undefined && length === api.length) {
      const { variants } = this._api.getValue(api.items);
      const kinds = new Set(variants.map(({ kind }) => kind));
      const overlaps = (type: ts.Type): boolean => this._getKinds(this._reader.getParts([type])).some((kind) => kinds.has(kind));
      // OpenAPI 3.0 cannot say which item is which, only what each can be.
      if (variants.length > 1 && elements.every(overlaps)) {
        result.children.push({ segment: '[]', part: this._getValuePart(api.items, [...new Set(elements)]) });
        if (new Set(elements).size > 1) result.notes.push({ note: 'order', path: '' });
        return;
      }
    } else if (tuple) {
      result.notes.push({ note: 'length', path: '' });
    }
    for (const element of new Set(elements)) result.children.push({ segment: '[]', part: this._getValuePart(api.items, [element]) });
  }

  private _getKinds(parts: ITypeParts): ApiVariant['kind'][] {
    return [
      ...(parts.null ? (['null'] as const) : []),
      ...(parts.strings ? (['string'] as const) : []),
      ...(parts.numbers ? (['number'] as const) : []),
      ...(parts.booleans ? (['boolean'] as const) : []),
      ...(parts.arrays.length > 0 ? (['array'] as const) : []),
      ...(parts.objects.length > 0 ? (['object'] as const) : [])
    ];
  }

  private _fitsValues<T>(values: Set<T> | undefined, literals: ILiterals<T> | undefined, result: IPart): boolean {
    if (!literals) return false;
    if (literals.all) return true;
    if (!values) {
      result.notes.push({ note: 'narrower', path: '' });
      return true;
    }
    return [...values].every((value) => accepts(literals, value));
  }

  private _compareObject(api: IApiObject, type: IObjectType, result: IPart): void {
    const compareField = (segment: string, nodes: SchemaNode[], types: ts.Type[], at?: ts.Node): void => {
      result.children.push({ segment, part: this._getValuePart(nodes, types), at });
    };
    const own = [...type.fields].filter(([, { isCode }]) => !isCode);

    if (api.fields.size === 0 && !api.additional) {
      // { type: object } and no more. Any object fits Record<string, unknown>.
      if (own.length > 0) {
        const name = api.name ? `the fields of ${api.name}` : 'which fields this object has';
        result.warnings.push({ path: '', text: `the OpenAPI file does not say ${name}, and the type does. Describe them there`, stopped: true });
      }
      for (const index of type.index) compareField('.*', [true], [index]);
      return;
    }

    if (own.length === 0 && type.index.length > 0) {
      const { any, unknown } = this._reader.getParts(type.index);
      if (any === 'any' || unknown) {
        result.unchecked = `the type accepts any field, so the fields of ${api.name ?? 'this object'} are not checked. Name a type that has them`;
      }
    }

    for (const [name, field] of api.fields) {
      const segment = toSegment(name);
      const value = this._api.getValue(field.nodes);
      // The schema `false`: the field is never there
      if (value.variants.length === 0) continue;
      this._fields.add(field);
      const writeOnly = this._api.hasFlag(field.nodes, 'writeOnly');
      const oneDirection = writeOnly || this._api.hasFlag(field.nodes, 'readOnly');
      const found = type.fields.get(name);
      if (found) {
        compareField(segment, field.nodes, found.types, found.declaration);
        if (!found.optional && (writeOnly || !field.required)) result.notes.push({ note: writeOnly ? 'writeOnly' : 'optional', path: segment });
      } else if (type.index.length > 0) {
        compareField(segment, field.nodes, type.index);
        result.notes.push({ note: 'index', path: segment });
      } else if (oneDirection) {
        result.notes.push({ note: 'oneDirection', path: segment });
      } else {
        const where = api.name ? ` in ${api.name}` : '';
        result.errors.push({
          path: segment,
          field: name,
          text: `the API has this field${where} (${this._api.describe(value)}, ${field.required ? 'required' : 'optional'}), and the type does not. Add it to the type`,
          at: type.declaration
        });
      }
    }

    for (const [name, field] of type.fields) {
      if (api.fields.has(name)) continue;
      const segment = toSegment(name);
      if (!field.isCode && api.additional) {
        compareField(segment, api.additional, field.types, field.declaration);
        result.notes.push({ note: 'moreFields', path: segment });
      } else if (field.isCode || field.optional) {
        result.notes.push({ note: 'onlyInType', path: segment, field: name });
      } else {
        const where = api.name ? ` in ${api.name}` : '';
        result.errors.push({
          path: segment,
          field: name,
          text: `the type requires this field (${this._describeType(field.types)}), and the API does not have it${where}. Remove it from the type, or make it optional`,
          at: field.declaration
        });
      }
    }

    if (api.additional) {
      if (type.index.length > 0) {
        compareField('.*', api.additional, type.index);
      } else if (own.length === 0 && api.fields.size === 0) {
        const values = this._api.describe(this._api.getValue(api.additional));
        result.errors.push({
          path: '',
          text: `the API says map of ${values}, and the type has no index signature. Use a type such as Record<string, …>`
        });
      } else {
        result.notes.push({ note: 'moreFields', path: '' });
      }
    }
  }

  private _describeType(types: ts.Type[]): string {
    return this._reader.describe(types);
  }
}

/** Compares a schema with a type, and everything that they contain. */
export function compare(api: OpenApiFile, schema: SchemaNode, reader: TypeReader, type: ts.Type): IComparison {
  api.resetLimit();
  return new Comparer(api, reader).compare(schema, type);
}
