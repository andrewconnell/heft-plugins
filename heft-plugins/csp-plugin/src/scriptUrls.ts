import {
  parse,
  type AnonymousFunctionDeclaration,
  type AnyNode,
  type ArrowFunctionExpression,
  type AssignmentExpression,
  type CallExpression,
  type FunctionDeclaration,
  type FunctionExpression,
  type NewExpression,
  type ObjectExpression,
  type Options,
  type Program
} from 'acorn';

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
  /** It comes from a call of a function that uses it for more than scripts. */
  isMixed?: boolean;
}

/** Code that a name can stand for, and where that code is. */
interface IValue {
  node: AnyNode;
  scope: Scope;
}

interface IBinding {
  values: IValue[];
  /** What calls give to a parameter. One function can get very different things, so only addresses use this. */
  passed: IValue[];
  /** Whether the code uses this for a link, an image or a style sheet too. */
  isMixed: boolean;
}

/** The properties in the code of an object, each with its place, and the places of `...other`. */
interface IProperties {
  last: Map<string, number>;
  spreads: number[];
}

type Members = Map<string, IValue[]>;
type FunctionNode = FunctionDeclaration | AnonymousFunctionDeclaration | FunctionExpression | ArrowFunctionExpression;

const UNKNOWN: string = '\0';
const MOST_VALUES: number = 100;
// For one address, so that names with many values cannot take forever.
const MOST_STEPS: number = 2000;

// loadScript of SPComponentLoader, getScript of jQuery, importScripts of
// workers, and helpers with such a name.
const LOADER: RegExp = /^(?:load|get|import|inject|add|append|insert|require)(?:[A-Z]\w*?)?Scripts?(?:Async)?$/;
// Functions that get an address for something else.
const OTHER_LOADER: RegExp = /^(?:fetch|open)$|css|style|image|json/i;
// HTML and CSS that load something else.
const OTHER_TAG: RegExp = /<(?:link|img|a|iframe)\b|\burl\(/i;
const CREATE_ELEMENT: RegExp = /^(?:createElement|_?jsxs?|_?jsxDEV)$/;
// These find an element that is there, which says nothing about its tag.
const FIND_ELEMENT: RegExp = /^(?:getElementById|querySelector)$/;
const SET_ATTRIBUTE: RegExp = /^(?:setAttribute|attr|prop)$/;
// A helper that loads scripts can load these too.
const NOT_SCRIPT: RegExp = /^[^?#]*\.(?:css|json|html?|map|png|jpe?g|gif|svg|webp|ico|woff2?|ttf)(?:[?#]|$)/i;
const SCRIPT_TAG: RegExp = /<script\b[^>]*?\ssrc\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/gi;
// Every pattern below needs one of these, so other files are not parsed.
const WORTH_READING: RegExp = /script|\.m?js|\bimport\s*\(/i;

/** The names in one function or block, and those around it. */
class Scope {
  private readonly _names: Map<string, IBinding> = new Map();
  public readonly parent: Scope | undefined;
  public readonly isFunction: boolean;
  /** What `this` has, when this is the scope of a class or of the file. */
  public readonly fields: Members | undefined;

  public constructor(parent: Scope | undefined, isFunction: boolean, fields?: Members) {
    this.parent = parent;
    this.isFunction = isFunction;
    this.fields = fields;
  }

  public declare(name: string, value: AnyNode | null | undefined, isVar: boolean = false, from: Scope = this): void {
    if (isVar && !this.isFunction && this.parent) return this.parent.declare(name, value, true, from);
    let binding = this._names.get(name);
    if (!binding) this._names.set(name, (binding = { values: [], passed: [], isMixed: false }));
    if (value) binding.values.push({ node: value, scope: from });
  }

  public find(name: string): IBinding | undefined {
    return this._names.get(name) ?? this.parent?.find(name);
  }

  public findFields(): Members {
    return this.fields ?? this.parent?.findFields() ?? new Map();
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

/** The name of a property or method in an object or a class. */
function keyOf({ key, computed }: { key: AnyNode; computed: boolean }): string | undefined {
  if (key.type === 'Literal') return String(key.value);
  return computed ? undefined : nameOf(key);
}

function isFunction(node: AnyNode): node is FunctionNode {
  return node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression';
}

/** The function in `(function () { … })()`. */
function calledFunction({ callee }: CallExpression): FunctionNode | undefined {
  const inner = callee.type === 'ParenthesizedExpression' ? callee.expression : callee;
  return isFunction(inner) ? inner : undefined;
}

/** What a function returns in its last line. Minified code has `return a.b = c, a`. */
function resultOf({ body }: FunctionNode): AnyNode | undefined {
  if (body.type !== 'BlockStatement') return body;
  const last = body.body.at(-1);
  const result = last?.type === 'ReturnStatement' ? last.argument : undefined;
  return (result?.type === 'SequenceExpression' ? result.expressions.at(-1) : result) ?? undefined;
}

/**
 * The parts of `a + b + c`, and of `a.concat(b, c)`, which is how TypeScript
 * writes a template string for ES5. Undefined for anything else. Some files
 * join hundreds of texts, so this does not call itself.
 */
function partsOf(node: AnyNode): AnyNode[] | undefined {
  const parts: AnyNode[] = [];
  let first = node;
  for (;;) {
    if (first.type === 'BinaryExpression' && first.operator === '+') {
      parts.push(first.right);
      first = first.left;
    } else if (first.type === 'CallExpression' && first.callee.type === 'MemberExpression' && nameOf(first.callee) === 'concat') {
      parts.push(...first.arguments.toReversed());
      first = first.callee.object;
    } else {
      return first === node ? undefined : [first, ...parts.reverse()];
    }
  }
}

/** Whether this is a text for sure, and not a list, which has a `concat` too. */
function isJoinedText(node: AnyNode): boolean {
  if (node.type === 'BinaryExpression') return node.operator === '+';
  const first = partsOf(node)?.[0];
  return first?.type === 'TemplateLiteral' || (first?.type === 'Literal' && typeof first.value === 'string');
}

/** Whether a text is joined from parts, and one of them is HTML or CSS that loads something else. */
function hasOtherTag(node: AnyNode): boolean {
  return (partsOf(node) ?? [node]).some((part) => {
    if (part.type === 'TemplateLiteral') return part.expressions.length > 0 && part.quasis.some(({ value }) => OTHER_TAG.test(value.raw));
    return part !== node && part.type === 'Literal' && typeof part.value === 'string' && OTHER_TAG.test(part.value);
  });
}

function isNode(value: unknown): value is AnyNode {
  return typeof (value as { type?: unknown } | null | undefined)?.type === 'string';
}

function childrenOf(node: AnyNode): AnyNode[] {
  // This runs for each piece of code in the solution, so it makes one list only.
  const children: AnyNode[] = [];
  for (const value of Object.values(node) as unknown[]) {
    if (Array.isArray(value)) children.push(...value.filter(isNode));
    else if (isNode(value)) children.push(value);
  }
  return children;
}

/** The scope for a function: a function expression knows its own name, and nothing around it does. */
function scopeAround(node: FunctionNode, outer: Scope): Scope {
  if (node.type !== 'FunctionExpression' || !node.id) return outer;
  const scope = new Scope(outer, false);
  scope.declare(node.id.name, node);
  return scope;
}

function propertiesOf(node: ObjectExpression): IProperties {
  const last: Map<string, number> = new Map();
  const spreads: number[] = [];
  for (const [index, item] of node.properties.entries()) {
    if (item.type === 'SpreadElement') {
      spreads.unshift(index);
    } else if (item.kind === 'init') {
      const key = keyOf(item);
      if (key !== undefined) last.set(key, index);
    }
  }
  return { last, spreads };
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
  private readonly _scopes: Map<FunctionNode, Scope> = new Map();
  /** The fields of each class, and of `this` elsewhere. */
  private readonly _classes: Members[] = [];
  /** What the code adds to an object, function or class after it made it. */
  private readonly _members: Map<AnyNode, Members> = new Map();
  private readonly _properties: Map<AnyNode, IProperties> = new Map();
  /** The code whose value goes to something other than a script. */
  private readonly _mixed: Set<AnyNode> = new Set();

  // Each step needs what the one before it finds in the whole file.
  private readonly _assignments: (() => void)[] = [];
  private readonly _memberAssignments: (() => void)[] = [];
  private readonly _calls: (() => void)[] = [];
  private readonly _otherUses: (() => void)[] = [];
  private readonly _uses: (() => void)[] = [];

  private _steps: number = 0;
  /** The values that are being followed. */
  private readonly _open: Set<AnyNode> = new Set();

  public read(program: Program): IScriptUrl[] {
    this._visit(program, new Scope(undefined, true, this._newClass()));
    for (const work of [this._assignments, this._memberAssignments, this._calls, this._otherUses, this._uses].flat()) {
      this._steps = 0;
      work();
    }
    return [...this._found.values()];
  }

  private _newClass(): Members {
    const fields: Members = new Map();
    this._classes.push(fields);
    return fields;
  }

  private _add({ text, probe }: IText): void {
    const origin = originOf(text);
    if (origin) this._found.set(`${origin} ${probe}`, { origin, probe });
  }

  /** `node` is what a script is loaded from. */
  private _addLoaded(node: AnyNode, scope: Scope): void {
    for (const text of this._texts(node, scope)) {
      if (!NOT_SCRIPT.test(text.text) && (!text.isMixed || isScriptFile(text.text))) this._add(text);
    }
  }

  private _visit(node: AnyNode, outer: Scope): void {
    let scope = outer;
    switch (node.type) {
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        if (node.type === 'FunctionDeclaration' && node.id) outer.declare(node.id.name, node);
        // Already there for a function that is called where it is written.
        scope = this._scopes.get(node) ?? new Scope(scopeAround(node, outer), true);
        this._scopes.set(node, scope);
        for (const param of node.params) {
          if (param.type === 'AssignmentPattern') this._declare(param.left, param.right, scope);
          else this._declare(param, undefined, scope);
          this._visit(param, scope);
        }
        // The body has the same names as the function, and is not a block of its own.
        for (const child of node.body.type === 'BlockStatement' ? node.body.body : [node.body]) this._visit(child, scope);
        return;
      case 'ClassDeclaration':
      case 'ClassExpression':
        if (node.type === 'ClassDeclaration' && node.id) outer.declare(node.id.name, node);
        scope = new Scope(outer, false, this._newClass());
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
        if (node.param) this._declare(node.param, undefined, scope);
        break;
      case 'ImportDeclaration':
        for (const { local } of node.specifiers) scope.declare(local.name, undefined);
        break;
      case 'VariableDeclaration':
        for (const { id, init } of node.declarations) this._declare(id, init, scope, node.kind === 'var');
        break;
      case 'PropertyDefinition':
      case 'MethodDefinition':
        if (node.value) addMember(scope.findFields(), keyOf(node), { node: node.value, scope });
        break;
      case 'AssignmentExpression':
        this._visitAssignment(node, scope);
        // A link is not a script, also when it is a link to one.
        if (nameOf(node.left) === 'href') {
          this._otherUses.push(() => this._markMixed(node.right, scope));
          return;
        }
        break;
      case 'Property':
        if (keyOf(node) === 'href') {
          this._otherUses.push(() => this._markMixed(node.value, scope));
          return;
        }
        break;
      case 'NewExpression':
        this._calls.push(() => this._pass(node, node.callee, node.arguments, scope));
        break;
      case 'CallExpression': {
        if (isJoinedText(node)) return this._visitText(node, scope);
        const name = node.callee.type === 'MemberExpression' ? nameOf(node.callee) : undefined;
        const [first] = node.arguments;
        const isLink = SET_ATTRIBUTE.test(name ?? '') && first?.type === 'Literal' && first.value === 'href';
        this._visitCall(node, scope);
        // Not the address in window.open(page) and setAttribute('href', page)
        if (name === 'open' || isLink) {
          for (const child of [node.callee, ...node.arguments.slice(isLink ? 2 : 1)]) this._visit(child, scope);
          return;
        }
        break;
      }
      case 'ImportExpression':
        this._uses.push(() => this._addLoaded(node.source, scope));
        break;
      case 'Literal':
      case 'TemplateLiteral':
      case 'BinaryExpression':
        return this._visitText(node, scope);
    }
    for (const child of childrenOf(node)) this._visit(child, scope);
  }

  /** Adds the names of a parameter, or of the left side of a declaration. */
  private _declare(pattern: AnyNode, value: AnyNode | null | undefined, scope: Scope, isVar: boolean = false): void {
    for (const name of namesIn(pattern)) scope.declare(name, pattern.type === 'Identifier' ? value : undefined, isVar);
    if (pattern.type !== 'ObjectPattern' || !value) return;
    for (const item of pattern.properties) {
      if (item.type !== 'Property' || item.computed) continue;
      // const { url } = settings is const url = settings.url
      const member = { type: 'MemberExpression', object: value, property: item.key, computed: item.key.type === 'Literal' } as AnyNode;
      const target = item.value;
      this._declare(target.type === 'AssignmentPattern' ? target.left : target, member, scope, isVar);
      if (target.type === 'AssignmentPattern') this._declare(target.left, target.right, scope, isVar);
    }
  }

  /** Looks at a text as a whole, and not at the parts it is made of. */
  private _visitText(node: AnyNode, scope: Scope): void {
    if (hasOtherTag(node)) this._otherUses.push(() => this._markMixed(node, scope));
    this._uses.push(() => {
      for (const { text, probe, isMixed } of this._texts(node, scope)) {
        if (isScriptFile(text)) this._add({ text, probe });
        for (const [, address = ''] of text.matchAll(SCRIPT_TAG)) {
          if (!isMixed || isScriptFile(address)) this._add({ text: address, probe: probeOf(address) });
        }
      }
    });
    const visitParts = (part: AnyNode): void => {
      const parts = isJoinedText(part) ? partsOf(part) : undefined;
      if (parts) parts.forEach(visitParts);
      else if (part.type === 'TemplateLiteral') part.expressions.forEach(visitParts);
      else if (part.type === 'BinaryExpression') childrenOf(part).forEach((child) => this._visit(child, scope));
      else if (part.type !== 'Literal') this._visit(part, scope);
    };
    visitParts(node);
  }

  private _visitAssignment({ left, right, operator }: AssignmentExpression, scope: Scope): void {
    if (left.type === 'Identifier' && operator === '=') {
      this._assignments.push(() => {
        const binding = scope.find(left.name);
        if (binding) binding.values.push({ node: right, scope });
        else scope.declare(left.name, right, true);
      });
    }
    if (left.type !== 'MemberExpression') return;
    const name = nameOf(left);
    const value: IValue = { node: right, scope };
    this._memberAssignments.push(() => {
      if (isPrototype(left.object)) return addMember(scope.findFields(), name, value);
      for (const object of this._values(left.object, scope)) {
        if (object.node.type === 'ThisExpression') {
          addMember(object.scope.findFields(), name, value);
        } else {
          let members = this._members.get(object.node);
          if (!members) this._members.set(object.node, (members = new Map()));
          addMember(members, name, value);
        }
      }
    });
    if (name === 'src') {
      this._otherUses.push(() => {
        if (!this._isOnlyScript(left.object, scope)) this._markMixed(right, scope);
      });
      this._uses.push(() => {
        if (this._isScript(left.object, scope)) this._addLoaded(right, scope);
      });
    }
  }

  private _visitCall(node: CallExpression, scope: Scope): void {
    const called = calledFunction(node);
    if (called) {
      // This function runs once, so its parameters are what it gets here.
      // TypeScript writes classes and enums for ES5 in this way.
      const isClass = resultOf(called)?.type === 'Identifier';
      const inner = new Scope(scopeAround(called, scope), true, isClass ? this._newClass() : undefined);
      this._scopes.set(called, inner);
      called.params.forEach((param, index) => {
        const value = node.arguments[index];
        if (param.type === 'Identifier' && value && value.type !== 'SpreadElement') inner.declare(param.name, value, false, scope);
      });
      return;
    }

    let callee: AnyNode = node.callee;
    let args: AnyNode[] = node.arguments;
    // load.call(this, a) and load.apply(this, [a])
    if (callee.type === 'MemberExpression' && args.length > 1) {
      const list = args[1];
      if (nameOf(callee) === 'call') {
        args = args.slice(1);
        callee = callee.object;
      } else if (nameOf(callee) === 'apply' && list?.type === 'ArrayExpression') {
        args = list.elements.filter((item) => item !== null);
        callee = callee.object;
      }
    }
    const target = callee;
    const name = nameOf(target);
    const [first, second] = args;
    if (!first) return;
    this._calls.push(() => this._pass(node, target, args, scope));
    if (!name) return;
    this._otherUses.push(() => this._visitOtherUse(target, name, args, scope));
    this._uses.push(() => {
      if (LOADER.test(name)) this._addLoaded(first, scope);
      // createElement('script', { src }) and jsx('script', { src }) of React
      if (second && CREATE_ELEMENT.test(name) && this._isScriptName(first, scope)) this._addSource(second, scope);
      if (second && name === 'setAttribute' && first.type === 'Literal' && first.value === 'src') {
        if (target.type === 'MemberExpression' && this._isScript(target.object, scope)) this._addLoaded(second, scope);
      }
      if (name === 'assign' && this._isScript(first, scope)) args.slice(1).forEach((item) => this._addSource(item, scope));
    });
  }

  /** Marks what a call uses for something other than a script. */
  private _visitOtherUse(callee: AnyNode, name: string, args: AnyNode[], scope: Scope): void {
    const [first, second] = args;
    if (!first) return;
    if (OTHER_LOADER.test(name) && !LOADER.test(name)) args.forEach((item) => this._markMixed(item, scope));
    if (!second) return;
    if (SET_ATTRIBUTE.test(name) && first.type === 'Literal' && callee.type === 'MemberExpression') {
      if (first.value === 'href' || (first.value === 'src' && !this._isOnlyScript(callee.object, scope))) this._markMixed(second, scope);
    }
    const isOther =
      (CREATE_ELEMENT.test(name) && !this._isScriptName(first, scope)) || (name === 'assign' && first.type !== 'ObjectExpression' && !this._isOnlyScript(first, scope));
    if (!isOther) return;
    for (const item of args.slice(1)) {
      for (const { node, scope: from } of this._property(item.type === 'SpreadElement' ? item.argument : item, scope, 'src')) this._markMixed(node, from);
    }
  }

  /** Marks each name that a value comes from, also through the calls of a function. */
  private _markMixed(node: AnyNode, scope: Scope): void {
    if (this._mixed.has(node)) return;
    this._mixed.add(node);
    const next = (value: AnyNode): void => this._markMixed(value, scope);
    const parts = partsOf(node);
    if (parts) return parts.forEach(next);
    switch (node.type) {
      case 'Identifier': {
        const binding = scope.find(node.name);
        if (!binding) return;
        binding.isMixed = true;
        for (const value of [...binding.values, ...binding.passed]) this._markMixed(value.node, value.scope);
        return;
      }
      case 'MemberExpression':
        for (const value of this._property(node.object, scope, nameOf(node))) this._markMixed(value.node, value.scope);
        return;
      case 'CallExpression':
      case 'NewExpression':
        // url.trim(), encodeURI(url) and new URL(url)
        if (node.callee.type === 'MemberExpression') next(node.callee.object);
        return node.arguments.forEach(next);
      case 'TemplateLiteral':
      case 'ConditionalExpression':
      case 'LogicalExpression':
      case 'ChainExpression':
      case 'ParenthesizedExpression':
      case 'SpreadElement':
        return childrenOf(node).forEach(next);
      case 'SequenceExpression':
        return next(node.expressions.at(-1)!);
      case 'AssignmentExpression':
        return next(node.right);
    }
  }

  /** Gives the arguments of a call to the parameters of a function in this file. */
  private _pass(node: CallExpression | NewExpression, callee: AnyNode, args: AnyNode[], scope: Scope): void {
    if (args.length === 0) return;
    for (const { node: target } of this._values(callee, scope)) {
      let called: AnyNode | undefined = target;
      if (target.type === 'ClassDeclaration' || target.type === 'ClassExpression') {
        if (node.type !== 'NewExpression') continue;
        const method = target.body.body.find((item) => item.type === 'MethodDefinition' && item.kind === 'constructor');
        called = method?.type === 'MethodDefinition' ? method.value : undefined;
      }
      if (!called || !isFunction(called)) continue;
      const inner = this._scopes.get(called);
      for (const [index, arg] of args.entries()) {
        // What comes after a list of unknown length has no certain place.
        if (arg.type === 'SpreadElement') break;
        const param = called.params[index];
        const pattern = param?.type === 'AssignmentPattern' ? param.left : param;
        if (pattern?.type === 'Identifier') inner?.find(pattern.name)?.passed.push({ node: arg, scope });
      }
    }
  }

  /** The `src` of an object with settings. */
  private _addSource(node: AnyNode, scope: Scope): void {
    const settings = node.type === 'SpreadElement' ? node.argument : node;
    for (const value of this._property(settings, scope, 'src')) this._addLoaded(value.node, value.scope);
  }

  /** Does `work` on each value. Names can stand for each other in a circle, so it skips a value that it is in already. */
  private _follow<T>(values: IValue[], work: (value: IValue) => T[]): T[] {
    const results: T[] = [];
    for (const value of values) {
      if (results.length >= MOST_VALUES || this._steps > MOST_STEPS) break;
      if (this._open.has(value.node)) continue;
      this._open.add(value.node);
      try {
        results.push(...work(value));
      } finally {
        this._open.delete(value.node);
      }
    }
    return results.slice(0, MOST_VALUES);
  }

  /** The objects, functions and other code that an expression can stand for. */
  private _values(node: AnyNode, scope: Scope): IValue[] {
    if (++this._steps > MOST_STEPS) return [];
    const next = (value: AnyNode): IValue[] => this._values(value, scope);
    const follow = (values: IValue[]): IValue[] => this._follow(values, (value) => this._values(value.node, value.scope));
    switch (node.type) {
      case 'Identifier':
        return follow(scope.find(node.name)?.values ?? []);
      case 'MemberExpression':
        return follow(this._property(node.object, scope, nameOf(node)));
      case 'AssignmentExpression':
        return next(node.right);
      case 'ChainExpression':
      case 'ParenthesizedExpression':
        return next(node.expression);
      case 'SequenceExpression':
        return next(node.expressions.at(-1)!);
      case 'LogicalExpression':
        return [...next(node.left), ...next(node.right)];
      case 'ConditionalExpression':
        return [...next(node.consequent), ...next(node.alternate)];
      case 'CallExpression': {
        const called = calledFunction(node);
        const result = called && resultOf(called);
        if (result) return follow([{ node: result, scope: this._scopes.get(called) ?? scope }]);
        const [first] = node.arguments;
        return first && nameOf(node.callee) === 'freeze' ? next(first) : [{ node, scope }];
      }
      default:
        return [{ node, scope }];
    }
  }

  /** What `node.name` can be. */
  private _property(node: AnyNode, scope: Scope, name: string | undefined): IValue[] {
    if (name === undefined) return [];
    if (node.type === 'Super' || isPrototype(node)) return this._field(scope, name);
    // Each part of a namespace is an object with the same members, so this
    // adds a value once. Big files ask this a hundred thousand times.
    const results: Set<IValue> = new Set();
    for (const object of this._values(node, scope)) {
      const isThis = object.node.type === 'ThisExpression';
      const added = isThis ? this._field(object.scope, name) : this._members.get(object.node)?.get(name);
      if (added) for (const value of added) results.add(value);
      if (!isThis) for (const value of this._ownProperty(object, name)) results.add(value);
      if (results.size >= MOST_VALUES) break;
    }
    return [...results];
  }

  /** What `this.name` can be: from the same class, or from the only other class in the file that has it. */
  private _field(scope: Scope, name: string): IValue[] {
    const own = scope.findFields().get(name);
    if (own) return own;
    const others = this._classes.filter((fields) => fields.has(name));
    return others.length === 1 ? others[0]!.get(name)! : [];
  }

  /** A property that is in the code of an object or a class. */
  private _ownProperty({ node, scope }: IValue, name: string): IValue[] {
    if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
      return node.body.body.flatMap((item) => {
        const isValue = item.type === 'PropertyDefinition' || (item.type === 'MethodDefinition' && item.kind === 'method');
        return isValue && item.static && item.value && keyOf(item) === name ? [{ node: item.value, scope }] : [];
      });
    }
    if (node.type === 'ObjectExpression' && node.properties.length === 0) return [];
    // The last one wins: { ...a, url }, and __assign(__assign({}, a), { url })
    let sources: AnyNode[] = [];
    let own: AnyNode | undefined;
    if (node.type === 'ObjectExpression') {
      let properties = this._properties.get(node);
      if (!properties) this._properties.set(node, (properties = propertiesOf(node)));
      const place = properties.last.get(name) ?? -1;
      own = node.properties[place];
      sources = properties.spreads.filter((index) => index > place).map((index) => node.properties[index]!);
    } else if (node.type === 'CallExpression' && /^(?:__)?assign$/.test(nameOf(node.callee) ?? '')) {
      sources = node.arguments.toReversed();
    }
    for (const source of sources) {
      const values = this._property(source.type === 'SpreadElement' ? source.argument : source, scope, name);
      if (values.length > 0) return values;
    }
    return own?.type === 'Property' ? [{ node: own.value, scope }] : [];
  }

  /** Whether this is the element that `createElement('script')` returns. */
  private _isScript(node: AnyNode, scope: Scope): boolean {
    return this._values(node, scope).some((value) => this._isNewScript(value));
  }

  /** Whether this is always such an element, and never an image, for example. */
  private _isOnlyScript(node: AnyNode, scope: Scope): boolean {
    const elements = this._values(node, scope).filter(({ node: value }) => {
      const isEmpty = (value.type === 'Literal' && value.value === null) || value.type === 'UnaryExpression';
      return !isEmpty && !(value.type === 'CallExpression' && FIND_ELEMENT.test(nameOf(value.callee) ?? ''));
    });
    return elements.length > 0 && elements.every((value) => this._isNewScript(value));
  }

  private _isNewScript({ node, scope }: IValue): boolean {
    if (node.type !== 'CallExpression') return false;
    const name = nameOf(node.callee);
    const tag = node.arguments[name === 'createElementNS' ? 1 : 0];
    return (name === 'createElement' || name === 'createElementNS') && tag !== undefined && this._isScriptName(tag, scope);
  }

  /** Whether this is the text "script", and never something else. */
  private _isScriptName(node: AnyNode, scope: Scope): boolean {
    return this._texts(node, scope).every(({ text }) => text.toLowerCase() === 'script');
  }

  /** Every text that a value can be, as far as this module shows. */
  private _texts(node: AnyNode, scope: Scope): IText[] {
    const next = (value: AnyNode): IText[] => this._texts(value, scope);
    const textsOf = (value: IValue): IText[] => this._texts(value.node, value.scope);
    const follow = (values: IValue[]): IText[] => {
      const texts = this._follow(values, textsOf);
      return texts.length > 0 ? texts : [{ text: UNKNOWN }];
    };
    if (++this._steps > MOST_STEPS) return [{ text: UNKNOWN }];
    const parts = partsOf(node);
    if (parts) return parts.map(next).reduce(join);
    switch (node.type) {
      case 'Literal':
        return [typeof node.value === 'string' ? { text: node.value, probe: probeOf(node.value) } : { text: UNKNOWN }];
      case 'TemplateLiteral':
        return node.quasis
          .flatMap(({ value }, index) => {
            const text = value.cooked ?? UNKNOWN;
            const expression = node.expressions[index];
            return [[{ text, probe: probeOf(text) }], ...(expression ? [next(expression)] : [])];
          })
          .reduce(join);
      case 'ConditionalExpression':
        return [...next(node.consequent), ...next(node.alternate)].slice(0, MOST_VALUES);
      case 'LogicalExpression':
        return [...next(node.left), ...next(node.right)].slice(0, MOST_VALUES);
      case 'ChainExpression':
      case 'ParenthesizedExpression':
        return next(node.expression);
      case 'SequenceExpression':
        return next(node.expressions.at(-1)!);
      case 'AssignmentExpression':
        return next(node.right);
      case 'Identifier': {
        const binding = scope.find(node.name);
        if (!binding) return [{ text: UNKNOWN }];
        const passed = this._follow(binding.passed, textsOf).map((text) => ({ ...text, isMixed: binding.isMixed || text.isMixed }));
        const texts = [...this._follow(binding.values, textsOf), ...passed];
        return texts.length > 0 ? texts.slice(0, MOST_VALUES) : [{ text: UNKNOWN }];
      }
      case 'MemberExpression':
        return follow(this._property(node.object, scope, nameOf(node)));
      default:
        return [{ text: UNKNOWN }];
    }
  }
}

/** Whether this is `Name.prototype`, whose members are those of `this`. */
function isPrototype(node: AnyNode): boolean {
  return node.type === 'MemberExpression' && nameOf(node) === 'prototype';
}

function addMember(members: Members, name: string | undefined, value: IValue): void {
  if (name === undefined) return;
  const values = members.get(name);
  if (values) values.push(value);
  else members.set(name, [value]);
}

/** The host in a piece of text, or as much of it as the piece has. */
function probeOf(text: string): string | undefined {
  const host = /\/\/([^\0/?#\s"'<>]+)/.exec(text)?.[1];
  // Others can be written with escapes in the bundle.
  return host && /^[\w.:-]+$/.test(host) ? host : undefined;
}

function join(left: IText[], right: IText[]): IText[] {
  return left
    .flatMap((a) => right.map((b) => ({ text: a.text + b.text, probe: a.probe ?? b.probe, isMixed: a.isMixed || b.isMixed })))
    .slice(0, MOST_VALUES);
}

/** The addresses that the code of one module loads scripts from. Throws when the code cannot be read. */
export function findScriptUrls(code: string): IScriptUrl[] {
  if (!/\/\\?\//.test(code) || !WORTH_READING.test(code)) return [];
  return new Reader().read(parseCode(code));
}
