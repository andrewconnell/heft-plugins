import { Ajv, type AnySchemaObject, type ErrorObject, type Options, type ValidateFunction } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';
import formatsPlugin from 'ajv-formats';

// Values can be secrets. Nothing in this file puts one in a message: the
// texts are made from the schema, and never from the validator's data. A name
// can hold a part of a value too, when a line in .env is broken.

export interface IVariable {
  name: string;
  required: boolean;
  /** The variable's own schema, or an empty one when it is only in `required`. */
  schema: Record<string, unknown>;
}

export interface IEnvSchema {
  variables: IVariable[];
  /**
   * Returns one message for each problem. `inEnvironment` has the names that
   * are set in the real environment. The others come from the env file.
   */
  check(env: Record<string, string | undefined>, inEnvironment: ReadonlySet<string>): string[];
}

// These count or name every variable, and the environment always holds
// others, such as PATH.
const WHOLE_ENVIRONMENT: string[] = ['propertyNames', 'minProperties', 'maxProperties', 'unevaluatedProperties'];

// A chain of definitions that use the next one twice doubles at each step.
const MAX_INLINED: number = 1000;

const TYPES: string[] = ['string', 'number', 'integer', 'boolean'];

// The numbers that JSON knows. Number() also takes "", " 5 " and "0x1F".
const NUMBER: RegExp = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

// Ajv's texts for these hold only what the schema says.
const SAFE_MESSAGES: Set<string> = new Set([
  'type', 'pattern', 'format', 'minLength', 'maxLength', 'multipleOf',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The part of a schema that a `$ref` such as `#/definitions/port` names. */
function lookUp(root: AnySchemaObject, $ref: string): unknown {
  return $ref
    .slice(2)
    .split('/')
    .map((part) => decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce<unknown>((parent, part) => (isObject(parent) || Array.isArray(parent) ? (parent as Record<string, unknown>)[part] : undefined), root);
}

/** Follows a `$ref` to another place in the same schema. */
function resolve(root: AnySchemaObject, schema: unknown): Record<string, unknown> {
  let found = schema;
  // A limit, because a $ref can lead back to itself.
  for (let step = 0; step < 10 && isObject(found) && typeof found.$ref === 'string' && found.$ref.startsWith('#/'); step++) {
    const { $ref, ...own } = found;
    const target = lookUp(root, String($ref));
    found = isObject(target) ? { ...target, ...own } : own;
  }
  return isObject(found) ? found : {};
}

/** Every key and text in a schema, which are safe to show. */
function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return [...(Array.isArray(value) ? [] : Object.keys(value)), ...Object.values(value).flatMap(textsIn)];
}

/**
 * Puts the target of each local `$ref` in its place. Ajv's errors then say
 * which part of an `anyOf` they are in, which a `$ref` hides. A `$ref` that
 * leads back to itself stays. Throws when there are too many: `count` has the
 * number so far.
 */
function inline(root: AnySchemaObject, schema: unknown, count: { inlined: number } = { inlined: 0 }, open: string[] = []): unknown {
  if (Array.isArray(schema)) return schema.map((item) => inline(root, item, count, open));
  if (!isObject(schema)) return schema;
  const { $ref, ...own } = schema;
  const local = typeof $ref === 'string' && $ref.startsWith('#/') && !open.includes($ref) ? $ref : undefined;
  const rest = Object.fromEntries(
    Object.entries(local ? own : schema).map(([key, value]) => [
      key,
      // These hold values, or the targets themselves.
      ['const', 'enum', 'default', 'examples', 'definitions', '$defs'].includes(key) ? value : inline(root, value, count, open)
    ])
  );
  if (!local) return rest;
  if (++count.inlined > MAX_INLINED) throw new Error('Too many $refs');
  const target = inline(root, lookUp(root, local), count, [...open, local]);
  if (Object.keys(own).length === 0) return target;
  return { ...rest, allOf: [...(Array.isArray(rest.allOf) ? rest.allOf : []), target] };
}

function typesOf({ type }: Record<string, unknown>): string[] {
  return type === undefined ? [] : ([type].flat() as string[]);
}

/** A variable is always text. Gives it the type that the schema asks for. */
function convert(text: string, types: string[]): string | number | boolean {
  if (types.includes('string')) return text;
  if ((types.includes('number') || types.includes('integer')) && NUMBER.test(text)) return Number(text);
  if (types.includes('boolean') && (text === 'true' || text === 'false')) return text === 'true';
  return text;
}

function parse(text: string): unknown {
  try {
    // Windows editors can start a file with a byte order mark.
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    // The parser's own message can quote the file.
    const place = /line \d+ column \d+/.exec(error instanceof Error ? error.message : '');
    throw new Error(`it is not valid JSON${place ? ` (${place[0]})` : ''}. Comments and trailing commas are not allowed`);
  }
}

function createValidator($schema: unknown): Ajv | Ajv2020 {
  const options: Options = { allErrors: true, strict: true, allowUnionTypes: true, strictRequired: false, allowMatchingProperties: true, logger: false };
  const dialect = String($schema ?? 'http://json-schema.org/draft-07/schema').replace(/#$/, '').replace(/^https?:\/\//, '');
  let ajv: Ajv | Ajv2020;
  if (dialect === 'json-schema.org/draft-07/schema') ajv = new Ajv(options);
  else if (dialect === 'json-schema.org/draft/2020-12/schema') ajv = new Ajv2020(options);
  else {
    throw new Error(
      'its "$schema" is not supported. Use "http://json-schema.org/draft-07/schema#" or "https://json-schema.org/draft/2020-12/schema"'
    );
  }
  formatsPlugin.default(ajv);
  return ajv;
}

/** Reads a schema. Throws an error that says what is wrong with it. */
export function readEnvSchema(text: string, envFile: string): IEnvSchema {
  const parsed = parse(text);
  if (!isObject(parsed)) throw new Error('it must be an object with "properties"');
  if (parsed.type !== undefined && parsed.type !== 'object') throw new Error('its "type" must be "object"');
  // The environment always holds more variables than a schema lists.
  const { $schema, additionalProperties: _ignored, ...rest } = parsed;
  for (const keyword of WHOLE_ENVIRONMENT) {
    if (keyword in rest) {
      throw new Error(`it uses "${keyword}", which cannot work because the environment always holds other variables. Remove it`);
    }
  }
  // $schema only picks the validator, which knows one spelling of its address.
  const root: AnySchemaObject = { ...rest, type: 'object' };
  const compile = (schema: AnySchemaObject): ValidateFunction => createValidator($schema).compile(schema);
  // First as it is, so that an error names the place in the user's file.
  let validate = compile(root);
  const { $id: _id, ...withoutId } = root;
  // An $id or anchor inside the schema changes what a $ref means.
  if (!/"\$(id|anchor|dynamicAnchor)":/.test(JSON.stringify(withoutId))) {
    try {
      validate = compile(inline(root, root) as AnySchemaObject);
    } catch {
      // The copy got too large, or strict mode refuses types side by side
      // that a $ref kept apart.
      // The schema is valid, so use it as it is.
    }
  }

  const properties = (root.properties ?? {}) as Record<string, unknown>;
  const required = new Set((root.required ?? []) as string[]);
  const variables = [...new Set([...Object.keys(properties), ...required])].map((name) => ({
    name,
    required: required.has(name),
    schema: resolve(root, properties[name])
  }));
  for (const { name, schema } of variables) {
    if (!/^[^\s=#'"`]+$/.test(name)) throw new Error(`${JSON.stringify(name)} cannot be the name of a variable`);
    const types = typesOf(schema);
    if (types.length > 0 && !types.some((type) => TYPES.includes(type))) {
      throw new Error(`${name} has the type ${types.join(' or ')}, and a variable can only be a ${TYPES.join(', ')}`);
    }
  }

  const safeNames = new Set(textsIn(root));
  const check: IEnvSchema['check'] = (env, inEnvironment) => {
    // No prototype, or a variable named "constructor" would always be set.
    const data = Object.create(null) as Record<string, string | number | boolean>;
    for (const [name, value] of Object.entries(env)) if (value) data[name] = value;
    for (const { name, schema } of variables) {
      const value = data[name];
      if (typeof value === 'string') data[name] = convert(value, typesOf(schema));
    }

    const where = (name: string): string => ` (set in ${inEnvironment.has(name) ? 'the environment' : envFile})`;
    const missing = (name: string): string => (env[name] === '' ? `${name} is empty${where(name)}` : `${name} is missing`);
    const describe = ({ keyword, instancePath, params, message }: ErrorObject): string => {
      const name = instancePath.slice(1).replaceAll('~1', '/').replaceAll('~0', '~');
      if (keyword === 'required') return missing(params.missingProperty as string);
      if (keyword === 'dependentRequired' || keyword === 'dependencies') {
        return `${missing(params.missingProperty as string)}, and is required because ${params.property as string} is set`;
      }
      if (!name) return `the variables do not meet "${keyword}"`;
      const rule = (): string => {
        if (keyword === 'enum') return `must be one of: ${(params.allowedValues as unknown[]).join(', ')}`;
        if (keyword === 'const') return `must be ${String(params.allowedValue)}`;
        if (keyword === 'false schema') return 'must not be set';
        return SAFE_MESSAGES.has(keyword) ? String(message) : `does not meet "${keyword}"`;
      };
      // Node.js takes all text before a "=" as the name, so in a broken line
      // of the env file that can be a value.
      const shown = safeNames.has(name) || inEnvironment.has(name) ? name : 'A variable whose name is not in the schema';
      return `${shown} ${rule()}${where(name)}`;
    };

    validate(data);
    // "if" adds nothing to the problems that its "then" or "else" found.
    // The same goes for the parts of a nested "propertyNames".
    const found = (validate.errors ?? []).filter(({ keyword, propertyName }) => keyword !== 'if' && propertyName === undefined);
    // A rule that is reached in many ways, through a $ref, fails in each.
    const errors = [
      ...new Map(
        found.map((error) => [
          JSON.stringify([error.instancePath, error.schemaPath, error.params.property, error.params.missingProperty]),
          error
        ])
      ).values()
    ];
    // One problem for a choice, and not one for each way to meet it.
    const choices = errors.filter(({ keyword }) => keyword === 'anyOf' || keyword === 'oneOf');
    const inside = (error: ErrorObject, choice: ErrorObject): boolean =>
      error.schemaPath.startsWith(`${choice.schemaPath}/`) && (!choice.instancePath || error.instancePath === choice.instancePath);
    const partsOf = (choice: ErrorObject): ErrorObject[] => errors.filter((error) => inside(error, choice));
    const problems = errors
      .filter((error) => !choices.some((choice) => inside(error, choice)))
      .map((error) => {
        // A choice inside this one adds only its parts.
        const parts = choices.includes(error) ? partsOf(error) : [];
        const ways = parts.filter((part) => !choices.includes(part) || partsOf(part).length === 0).map(describe);
        return ways.length > 0 ? `One of these must be fixed: ${[...new Set(ways)].join('; ')}` : describe(error);
      });
    return [...new Set(problems)].map((problem) =>
      / is missing\b/.test(problem) ? `${problem}. Set it in the environment or in ${envFile}` : problem
    );
  };
  return { variables, check };
}
