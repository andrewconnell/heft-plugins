import { parse, type AnyNode, type AssignmentExpression, type CallExpression, type Options, type Program } from 'acorn';

/** An address that some code loads a script from. */
export interface IScriptUrl {
  origin: string;
  /** The host as the code has it, or its start. A bundle without this text does not have the address. */
  probe?: string;
}

/** What a text can be. `\0` stands for each part that only the browser knows. */
interface IText {
  text: string;
  probe?: string;
}

interface IBinding {
  values: AnyNode[];
  scope: Scope;
}

const UNKNOWN: string = '\0';
const MOST_VALUES: number = 10;
// For one address, so that names with many values cannot take forever.
const MOST_STEPS: number = 2000;

// loadScript of SPComponentLoader, getScript of jQuery, importScripts of
// workers, and helpers with such a name.
const LOADER: RegExp = /^(?:load|get|import|inject|add|append|insert|require)(?:[A-Z]\w*?)?Scripts?(?:Async)?$/;
const SCRIPT_TAG: RegExp = /<script\b[^>]*?\ssrc\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/gi;
// Every pattern below needs one of these, so other files are not parsed.
const WORTH_READING: RegExp = /script|\.m?js|\bimport\s*\(/i;

/** The names in one function or block, and those around it. */
class Scope {
  private readonly _names: Map<string, IBinding> = new Map();
  public readonly parent: Scope | undefined;
  public readonly isFunction: boolean;

  public constructor(parent: Scope | undefined, isFunction: boolean) {
    this.parent = parent;
    this.isFunction = isFunction;
  }

  public declare(name: string, value: AnyNode | null | undefined, isVar: boolean = false): void {
    if (isVar && !this.isFunction && this.parent) return this.parent.declare(name, value, true);
    let binding = this._names.get(name);
    if (!binding) this._names.set(name, (binding = { values: [], scope: this }));
    if (value) binding.values.push(value);
  }

  public find(name: string): IBinding | undefined {
    return this._names.get(name) ?? this.parent?.find(name);
  }
}

/** The origin of an absolute address, or undefined for any other text. */
export function originOf(text: string): string | undefined {
  // The host must be complete: a \0 in it, or right after it, is a part
  // that only the browser knows.
  const match = /^(https?:)?\/\/([^\0/?#\\\s]+)(?=[/?#]|$)/i.exec(text.trim());
  if (!match) return undefined;
  const [, scheme, host = ''] = match;
  // "//path/file.js" can be a path. With a dot it is a host.
  if (!scheme && !host.includes('.')) return undefined;
  try {
    // SharePoint Online is always on https
    const { hostname, origin } = new URL(`${scheme ?? 'https:'}//${host}`);
    // Such as https://{host}, which a library fills in
    return /^[\w.-]+$|^\[/.test(hostname) ? origin : undefined;
  } catch {
    return undefined;
  }
}

/** Whether a text is the address of a script file, whatever it is used for. */
function isScriptFile(text: string): boolean {
  // Pages of GitHub show files, and do not serve them.
  return /^(?:https?:)?\/\/[^/?#\s]+\/[^?#\s]*\.m?js(?:[?#]\S*)?$/i.test(text) && !/^(?:https?:)?\/\/github\.com\//i.test(text);
}

/** The name of `a.name`, `a['name']`, or of `name` itself. */
function nameOf(node: AnyNode): string | undefined {
  if (node.type === 'Identifier' || node.type === 'PrivateIdentifier') return node.name;
  if (node.type === 'ChainExpression' || node.type === 'ParenthesizedExpression') return nameOf(node.expression);
  // (0, module.loadScript)(…), which is how TypeScript writes a call
  if (node.type === 'SequenceExpression') return nameOf(node.expressions.at(-1)!);
  if (node.type !== 'MemberExpression') return undefined;
  if (!node.computed) return nameOf(node.property);
  return node.property.type === 'Literal' ? String(node.property.value) : undefined;
}

/** `this.name` as a text, which is the same thing in every method of a class. */
function fieldOf(node: AnyNode): string | undefined {
  return node.type === 'MemberExpression' && node.object.type === 'ThisExpression' ? nameOf(node) : undefined;
}

function childrenOf(node: AnyNode): AnyNode[] {
  return Object.values(node)
    .flat()
    .filter((value): value is AnyNode => typeof (value as { type?: unknown } | null)?.type === 'string');
}

/** The names that a parameter or the left side of a declaration creates. */
function namesIn(pattern: AnyNode): string[] {
  switch (pattern.type) {
    case 'Identifier':
      return [pattern.name];
    case 'ObjectPattern':
      return pattern.properties.flatMap((item) => namesIn(item.type === 'Property' ? item.value : item));
    case 'ArrayPattern':
      return pattern.elements.flatMap((item) => (item ? namesIn(item) : []));
    case 'RestElement':
      return namesIn(pattern.argument);
    case 'AssignmentPattern':
      return namesIn(pattern.left);
    default:
      return [];
  }
}

function parseCode(code: string): Program {
  const options: Options = { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, allowReturnOutsideFunction: true };
  try {
    return parse(code, options);
  } catch {
    // Older libraries use what a module cannot, such as `with`.
    return parse(code, { ...options, sourceType: 'script' });
  }
}

/** Finds the script addresses in the code of one module. */
class Reader {
  private readonly _found: Map<string, IScriptUrl> = new Map();
  private readonly _fields: Map<string, IBinding> = new Map();
  /** Work that needs every name to be known. */
  private readonly _later: (() => void)[] = [];
  private _steps: number = 0;
  /** The names that are being followed. */
  private readonly _open: Set<IBinding> = new Set();

  public read(program: Program): IScriptUrl[] {
    this._visit(program, new Scope(undefined, true));
    for (const work of this._later) {
      this._steps = 0;
      work();
    }
    return [...this._found.values()];
  }

  private _add({ text, probe }: IText): void {
    const origin = originOf(text);
    if (origin) this._found.set(`${origin} ${probe}`, { origin, probe });
  }

  /** `node` is what a script is loaded from. */
  private _addLoaded(node: AnyNode | undefined, scope: Scope): void {
    if (node) this._later.push(() => this._texts(node, scope).forEach((text) => this._add(text)));
  }

  private _visit(node: AnyNode, outer: Scope): void {
    let scope = outer;
    switch (node.type) {
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        if (node.type === 'FunctionDeclaration' && node.id) outer.declare(node.id.name, undefined);
        scope = new Scope(outer, true);
        for (const param of node.params) {
          for (const name of namesIn(param)) scope.declare(name, param.type === 'AssignmentPattern' ? param.right : undefined);
        }
        break;
      case 'BlockStatement':
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
      case 'SwitchStatement':
        scope = new Scope(outer, false);
        break;
      case 'CatchClause':
        scope = new Scope(outer, false);
        for (const name of node.param ? namesIn(node.param) : []) scope.declare(name, undefined);
        break;
      case 'ImportDeclaration':
        for (const { local } of node.specifiers) scope.declare(local.name, undefined);
        break;
      case 'VariableDeclaration':
        for (const { id, init } of node.declarations) {
          for (const name of namesIn(id)) scope.declare(name, id.type === 'Identifier' ? init : undefined, node.kind === 'var');
        }
        break;
      case 'PropertyDefinition':
        this._setField(nameOf(node.key), node.value, scope);
        break;
      case 'AssignmentExpression':
        this._visitAssignment(node, scope);
        // A link is not a script, also when it is a link to one.
        if (nameOf(node.left) === 'href') return;
        break;
      case 'Property':
        if (nameOf(node.key) === 'href' || (node.key.type === 'Literal' && node.key.value === 'href')) return;
        break;
      case 'CallExpression':
        // window.open(page)
        if (node.callee.type === 'MemberExpression' && nameOf(node.callee) === 'open') {
          for (const child of [node.callee, ...node.arguments.slice(1)]) this._visit(child, scope);
          return;
        }
        this._visitCall(node, scope);
        break;
      case 'ImportExpression':
        this._addLoaded(node.source, scope);
        break;
      case 'Literal':
      case 'TemplateLiteral':
      case 'BinaryExpression':
        this._visitText(node, scope);
        return;
    }
    for (const child of childrenOf(node)) this._visit(child, scope);
  }

  /** Looks at a text as a whole, and not at the parts it is made of. */
  private _visitText(node: AnyNode, scope: Scope): void {
    this._later.push(() => {
      for (const { text, probe } of this._texts(node, scope)) {
        if (isScriptFile(text)) this._add({ text, probe });
        for (const [, address = ''] of text.matchAll(SCRIPT_TAG)) this._add({ text: address, probe: probeOf(address) });
      }
    });
    const visitParts = (part: AnyNode): void => {
      const isJoined = part.type === 'BinaryExpression' && part.operator === '+';
      if (isJoined || part.type === 'TemplateLiteral') childrenOf(part).forEach(visitParts);
      else if (part.type === 'BinaryExpression') childrenOf(part).forEach((child) => this._visit(child, scope));
      else if (part.type !== 'Literal') this._visit(part, scope);
    };
    visitParts(node);
  }

  private _visitAssignment({ left, right, operator }: AssignmentExpression, scope: Scope): void {
    if (operator === '=' && left.type === 'Identifier') {
      const binding = scope.find(left.name);
      if (binding) binding.values.push(right);
      else scope.declare(left.name, right, true);
    }
    if (left.type !== 'MemberExpression') return;
    this._setField(fieldOf(left), right, scope);
    if (nameOf(left) === 'src') {
      this._later.push(() => {
        if (this._isScript(left.object, scope)) this._texts(right, scope).forEach((text) => this._add(text));
      });
    }
  }

  private _visitCall({ callee, arguments: args }: CallExpression, scope: Scope): void {
    const name = nameOf(callee);
    const [first, second] = args;
    if (!name || !first) return;
    if (LOADER.test(name)) this._addLoaded(first, scope);
    // createElement('script', { src }) and jsx('script', { src }) of React
    if (/^(?:createElement|_?jsxs?|_?jsxDEV)$/.test(name) && isScriptName(first)) this._addSource(second, scope);
    this._later.push(() => {
      if (name === 'setAttribute' && callee.type === 'MemberExpression' && this._isScript(callee.object, scope)) {
        if (first.type === 'Literal' && first.value === 'src' && second) this._texts(second, scope).forEach((text) => this._add(text));
      }
    });
    if (name === 'assign') {
      this._later.push(() => {
        // _addSource adds to this list while it is read, which is fine
        if (this._isScript(first, scope)) args.slice(1).forEach((item) => this._addSource(item, scope));
      });
    }
  }

  /** The `src` of an object with settings. */
  private _addSource(node: AnyNode | undefined, scope: Scope): void {
    if (node?.type !== 'ObjectExpression') return;
    for (const item of node.properties) {
      if (item.type === 'Property' && !item.computed && nameOf(item.key) === 'src') this._addLoaded(item.value, scope);
    }
  }

  private _setField(name: string | undefined, value: AnyNode | null | undefined, scope: Scope): void {
    if (!name || !value) return;
    const field = this._fields.get(name);
    if (field) field.values.push(value);
    else this._fields.set(name, { values: [value], scope });
  }

  /** What a name can stand for in this module. */
  private _lookUp(node: AnyNode, scope: Scope): IBinding | undefined {
    if (node.type === 'Identifier') return scope.find(node.name);
    const field = fieldOf(node);
    return field === undefined ? undefined : this._fields.get(field);
  }

  /** Does `work` on what a name stands for. Names can stand for each other in a circle. */
  private _follow<T>(binding: IBinding, work: () => T): T {
    this._open.add(binding);
    try {
      return work();
    } finally {
      this._open.delete(binding);
    }
  }

  /** Whether this is the element that `createElement('script')` returns. */
  private _isScript(node: AnyNode, scope: Scope): boolean {
    if (++this._steps > MOST_STEPS) return false;
    if (node.type === 'AssignmentExpression') return this._isScript(node.right, scope);
    if (node.type === 'CallExpression') {
      const name = nameOf(node.callee);
      const tag = node.arguments[name === 'createElementNS' ? 1 : 0];
      return (name === 'createElement' || name === 'createElementNS') && tag !== undefined && isScriptName(tag);
    }
    const binding = this._lookUp(node, scope);
    if (!binding || this._open.has(binding)) return false;
    return this._follow(binding, () => binding.values.some((value) => this._isScript(value, binding.scope)));
  }

  /** Every text that a value can be, as far as this module shows. */
  private _texts(node: AnyNode, scope: Scope): IText[] {
    const next = (value: AnyNode, from: Scope = scope): IText[] => this._texts(value, from);
    if (++this._steps > MOST_STEPS) return [{ text: UNKNOWN }];
    switch (node.type) {
      case 'Literal':
        return [typeof node.value === 'string' ? { text: node.value, probe: probeOf(node.value) } : { text: UNKNOWN }];
      case 'TemplateLiteral': {
        const parts = node.quasis.flatMap(({ value }, index) => {
          const text = value.cooked ?? UNKNOWN;
          const expression = node.expressions[index];
          return [[{ text, probe: probeOf(text) }], ...(expression ? [next(expression)] : [])];
        });
        return parts.reduce(join);
      }
      case 'BinaryExpression': {
        // a + b + c is (a + b) + c, and some files join hundreds of texts
        if (node.operator !== '+') return [{ text: UNKNOWN }];
        const parts: AnyNode[] = [];
        let first: AnyNode = node;
        while (first.type === 'BinaryExpression' && first.operator === '+') {
          parts.push(first.right);
          first = first.left;
        }
        return [first, ...parts.reverse()].map((part) => next(part)).reduce(join);
      }
      case 'ConditionalExpression':
        return [...next(node.consequent), ...next(node.alternate)].slice(0, MOST_VALUES);
      case 'LogicalExpression':
        return [...next(node.left), ...next(node.right)].slice(0, MOST_VALUES);
      case 'ParenthesizedExpression':
        return next(node.expression);
      case 'AssignmentExpression':
        return next(node.right);
      default: {
        const binding = this._lookUp(node, scope);
        if (!binding?.values.length || this._open.has(binding)) return [{ text: UNKNOWN }];
        return this._follow(binding, () => binding.values.slice(0, MOST_VALUES).flatMap((value) => next(value, binding.scope))).slice(0, MOST_VALUES);
      }
    }
  }
}

function isScriptName(node: AnyNode): boolean {
  return node.type === 'Literal' && typeof node.value === 'string' && node.value.toLowerCase() === 'script';
}

/** The host in a piece of text, or as much of it as the piece has. */
function probeOf(text: string): string | undefined {
  const host = /\/\/([^\0/?#\s"'<>]+)/.exec(text)?.[1];
  // Others can be written with escapes in the bundle.
  return host && /^[\w.:-]+$/.test(host) ? host : undefined;
}

function join(left: IText[], right: IText[]): IText[] {
  return left
    .flatMap((a) => right.map((b) => ({ text: a.text + b.text, probe: a.probe ?? b.probe })))
    .slice(0, MOST_VALUES);
}

/** The addresses that the code of one module loads scripts from. Throws when the code cannot be read. */
export function findScriptUrls(code: string): IScriptUrl[] {
  if (!/\/\\?\//.test(code) || !WORTH_READING.test(code)) return [];
  return new Reader().read(parseCode(code));
}
