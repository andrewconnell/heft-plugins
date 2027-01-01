import { statSync } from 'node:fs';
import * as path from 'node:path';
import type ts from 'typescript';

// Reads types with the project's own TypeScript, and turns each one into
// the values that it accepts.

export type TypeScript = typeof ts;

/** The values of one primitive type, such as "a" | "b". */
export interface ILiterals<T> {
  /** Every value, such as `string`. */
  all: boolean;
  values: Set<T>;
  /** Tests for the values of a type such as `order-${number}`. */
  tests: ((value: T) => boolean)[];
}

export interface IFieldType {
  types: ts.Type[];
  optional: boolean;
  /** A method or an accessor, which is code and not data. */
  isCode: boolean;
  declaration?: ts.Node;
}

export interface IObjectType {
  fields: Map<string, IFieldType>;
  /** The types of fields that are not listed: { [key: string]: … } */
  index: ts.Type[];
  declaration?: ts.Node;
}

export interface IArrayType {
  elements: ts.Type[];
  tuple: boolean;
  /** The number of items, for a tuple such as [string, number]. */
  length?: number;
}

/** What a type accepts. A union has more than one part. */
export interface ITypeParts {
  /** `any`, or a type that TypeScript could not find. */
  any?: 'any' | 'unresolved';
  unknown: boolean;
  null: boolean;
  undefined: boolean;
  strings?: ILiterals<string>;
  numbers?: ILiterals<number>;
  booleans?: ILiterals<boolean>;
  arrays: IArrayType[];
  objects: IObjectType[];
  /** Types that JSON does not have, such as Date. */
  other: string[];
  /** Types that the plugin cannot read, such as an open type parameter. */
  unreadable: string[];
}

/** Every file that the types depend on, and its state before it was read. */
export type Inputs = Map<string, string>;

/** A text that changes when a file does. */
export function toState(stats: { mtimeMs: number; size: number; isFile(): boolean } | undefined): string {
  if (!stats) return 'missing';
  return stats.isFile() ? `${stats.mtimeMs}:${stats.size}` : 'folder';
}

export function addInput(inputs: Inputs, file: string): void {
  const full = path.resolve(file);
  // Packages do not change while a build watches, and there are many files.
  if (inputs.has(full) || /[\\/]node_modules([\\/]|$)/.test(full) || path.basename(full) === 'package.json') return;
  inputs.set(full, toState(statSync(full, { throwIfNoEntry: false })));
}

function add<T>(literals: ILiterals<T> | undefined, value: T | undefined): ILiterals<T> {
  const { all, values, tests } = literals ?? { all: false, values: new Set<T>(), tests: [] };
  return value === undefined ? { all: true, values, tests } : { all, values: new Set([...values, value]), tests };
}

export function accepts<T>(literals: ILiterals<T> | undefined, value: T): boolean {
  return literals !== undefined && (literals.all || literals.values.has(value) || literals.tests.some((test) => test(value)));
}

export class TypeReader {
  /** Whether null and undefined are types of their own in the project. */
  public readonly strictNullChecks: boolean;
  private readonly _ts: TypeScript;
  private readonly _program: ts.Program;
  private readonly _checker: ts.TypeChecker;
  private readonly _root: string;
  private readonly _objects: Map<ts.Type, IObjectType> = new Map();

  /** Throws when tsconfig.json cannot be read. Adds what it reads to `inputs`. */
  public constructor(typescript: TypeScript, root: string, files: string[], inputs: Inputs) {
    this._ts = typescript;
    this._root = root;

    const { sys } = typescript;
    const configFile = path.join(root, 'tsconfig.json');
    addInput(inputs, configFile);
    const failures: string[] = [];
    const toText = ({ messageText }: ts.Diagnostic): string => typescript.flattenDiagnosticMessageText(messageText, ' ');
    const config = typescript.getParsedCommandLineOfConfigFile(configFile, {}, {
      useCaseSensitiveFileNames: sys.useCaseSensitiveFileNames,
      getCurrentDirectory: () => root,
      readDirectory: (...args) => sys.readDirectory(...args),
      fileExists: (file) => sys.fileExists(file),
      readFile: (file) => {
        addInput(inputs, file);
        return sys.readFile(file);
      },
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => failures.push(toText(diagnostic))
    });
    // 18003: no source files. The type files are enough.
    failures.push(...(config?.errors ?? []).filter(({ code }) => code !== 18003).map(toText));
    if (!config || failures.length > 0) throw new Error(`TypeScript cannot read tsconfig.json: ${failures.join(' ')}`);

    this.strictNullChecks = config.options.strictNullChecks ?? config.options.strict ?? false;
    const options: ts.CompilerOptions = {
      ...config.options,
      noEmit: true,
      // Not for errors, which nobody sees here, but because TypeScript
      // otherwise forgets every null and undefined in a type.
      strictNullChecks: true
    };
    const host = typescript.createCompilerHost(options);
    // Also what is not there yet: an import can be fixed by a new file.
    for (const method of ['fileExists', 'directoryExists', 'readFile'] as const) {
      const original = host[method]?.bind(host) as ((name: string) => never) | undefined;
      if (!original) continue;
      host[method] = (name: string) => {
        const found = original(name);
        if (method === 'fileExists' || !found) addInput(inputs, name);
        return found;
      };
    }
    // Declarations can add global types that the type files use.
    const declarations = config.fileNames.filter((file) => file.endsWith('.d.ts'));
    this._program = typescript.createProgram({ rootNames: [...new Set([...files, ...declarations])], options, host });
    this._checker = this._program.getTypeChecker();
  }

  /** Throws when a file of the project that the types use has a syntax error. */
  public checkSyntax(): void {
    for (const file of this._program.getSourceFiles()) {
      if (/\/node_modules\//.test(file.fileName) || this._program.isSourceFileDefaultLibrary(file)) continue;
      const [error] = this._program.getSyntacticDiagnostics(file);
      if (!error) continue;
      const text = this._ts.flattenDiagnosticMessageText(error.messageText, ' ');
      throw new Error(`TypeScript cannot read ${this._toPosition(file, error.start)}: ${text}`);
    }
  }

  /** Finds a type by its name in a file. It does not have to be exported. */
  public findType(file: string, name: string): { type: ts.Type; declaration?: ts.Node } {
    const { SymbolFlags, SyntaxKind } = this._ts;
    const source = this._program.getSourceFile(file);
    if (!source) throw new Error('TypeScript cannot open the file');
    const module = this._checker.getSymbolAtLocation(source);
    const exported = module ? this._checker.getExportsOfModule(module) : [];
    const local = source.statements.flatMap((statement) =>
      (this._ts.isInterfaceDeclaration(statement) ||
        this._ts.isTypeAliasDeclaration(statement) ||
        this._ts.isClassDeclaration(statement) ||
        this._ts.isEnumDeclaration(statement)) &&
      statement.name
        ? [this._checker.getSymbolAtLocation(statement.name)]
        : []
    );
    let symbol = [...exported, ...local].find((candidate) => candidate?.getName() === name);
    if (!symbol) {
      const names = [...new Set([...exported, ...local].map((candidate) => candidate?.getName()))].slice(0, 5);
      throw new Error(`the file does not have it. It has ${names.length > 0 ? names.join(', ') : 'no types'}`);
    }
    if (symbol.flags & SymbolFlags.Alias) symbol = this._checker.getAliasedSymbol(symbol);
    if (!(symbol.flags & SymbolFlags.Type)) {
      throw new Error('it is not a type, or TypeScript cannot find the file that it is imported from');
    }
    const declaration = symbol.getDeclarations()?.find(({ kind }) => kind !== SyntaxKind.VariableDeclaration);
    const parameters = (declaration as { typeParameters?: ts.NodeArray<ts.TypeParameterDeclaration> } | undefined)?.typeParameters;
    if (parameters?.length) {
      const filled = parameters.map(() => 'Something').join(', ');
      throw new Error(`it is generic. Name a type without parameters, such as "type Example = ${name}<${filled}>"`);
    }
    return { type: this._checker.getDeclaredTypeOfSymbol(symbol), declaration };
  }

  /** What a value that fits one of `types` can be. */
  public getParts(types: ts.Type[]): ITypeParts {
    const parts: ITypeParts = { unknown: false, null: false, undefined: false, arrays: [], objects: [], other: [], unreadable: [] };
    for (const type of types) this._addParts(parts, type);
    return parts;
  }

  public describe(types: ts.Type[]): string {
    const { InTypeAlias, UseAliasDefinedOutsideCurrentScope } = this._ts.TypeFormatFlags;
    return types
      .map((type) => {
        // For a list of values, show the values and not the name of the list
        const expand = type.isUnion() || this._checker.isArrayType(type) || this._checker.isTupleType(type) ? InTypeAlias : 0;
        return this._checker.typeToString(type, undefined, UseAliasDefinedOutsideCurrentScope | expand);
      })
      .join(' | ');
  }

  /** The place of a declaration, such as src/IOrder.ts:4:3. */
  public locate(node: ts.Node): string {
    const source = node.getSourceFile();
    return this._toPosition(source, node.getStart(source));
  }

  private _toPosition(source: ts.SourceFile, start: number = 0): string {
    const { line, character } = source.getLineAndCharacterOfPosition(start);
    return `${path.relative(this._root, source.fileName).replaceAll('\\', '/')}:${line + 1}:${character + 1}`;
  }

  private _addParts(parts: ITypeParts, type: ts.Type): void {
    const { TypeFlags } = this._ts;
    const { flags } = type;
    const literal = (type as Partial<ts.LiteralType>).value;
    if (flags & TypeFlags.Any) {
      // TypeScript uses an `any` of its own for a type that it cannot find,
      // and only its internal name tells the two apart.
      const unresolved = (type as { intrinsicName?: string }).intrinsicName === 'error';
      parts.any = unresolved ? 'unresolved' : (parts.any ?? 'any');
    } else if (flags & TypeFlags.Unknown) {
      parts.unknown = true;
    } else if (type.isUnion()) {
      for (const part of type.types) this._addParts(parts, part);
    } else if (flags & TypeFlags.Null) {
      parts.null = true;
    } else if (flags & TypeFlags.VoidLike) {
      parts.undefined = true;
    } else if (flags & TypeFlags.StringLiteral && typeof literal === 'string') {
      parts.strings = add(parts.strings, literal);
    } else if (flags & (TypeFlags.TemplateLiteral | TypeFlags.StringMapping)) {
      // Some texts, and not a list of them
      parts.strings ??= { all: false, values: new Set(), tests: [] };
      parts.strings.tests.push((value) => this._checker.isTypeAssignableTo(this._checker.getStringLiteralType(value), type));
    } else if (flags & TypeFlags.StringLike) {
      parts.strings = add(parts.strings, undefined);
    } else if (flags & TypeFlags.NumberLiteral && typeof literal === 'number') {
      parts.numbers = add(parts.numbers, literal);
    } else if (flags & TypeFlags.NumberLike) {
      parts.numbers = add(parts.numbers, undefined);
    } else if (flags & TypeFlags.BooleanLiteral) {
      parts.booleans = add(parts.booleans, this._checker.typeToString(type) === 'true');
      if (parts.booleans.values.size === 2) parts.booleans.all = true;
    } else if (flags & TypeFlags.Never) {
      // accepts nothing
    } else if (type.isIntersection() && type.types.some((part) => part.flags & (TypeFlags.StringLike | TypeFlags.NumberLike | TypeFlags.BooleanLike))) {
      // A brand, such as string & { __brand: 'OrderId' }
      for (const part of type.types) if (!(part.flags & TypeFlags.Object)) this._addParts(parts, part);
    } else if (flags & TypeFlags.Instantiable) {
      const constraint = this._checker.getBaseConstraintOfType(type);
      if (constraint && constraint !== type) this._addParts(parts, constraint);
      else parts.unreadable.push(this._checker.typeToString(type));
    } else if (flags & TypeFlags.NonPrimitive) {
      parts.objects.push({ fields: new Map(), index: [] });
    } else if (flags & (TypeFlags.Object | TypeFlags.Intersection)) {
      this._addObject(parts, type);
    } else {
      parts.other.push(this._checker.typeToString(type));
    }
  }

  private _addObject(parts: ITypeParts, type: ts.Type): void {
    if (this._checker.isArrayType(type) || this._checker.isTupleType(type)) {
      const elements = this._checker.getTypeArguments(type as ts.TypeReference);
      const tuple = this._checker.isTupleType(type);
      const { minLength, combinedFlags } = (type as ts.TupleTypeReference).target;
      const fixed = tuple && minLength === elements.length && !(combinedFlags & this._ts.ElementFlags.Variable);
      parts.arrays.push({ elements: [...elements], tuple, ...(fixed ? { length: minLength } : {}) });
    } else if (type.isIntersection() && type.types.every((part) => this._checker.isArrayType(part))) {
      // A value must fit all of them.
      const elements = type.types.flatMap((part) => this._checker.getTypeArguments(part as ts.TypeReference));
      parts.arrays.push({ elements, tuple: false });
    } else if (type.getCallSignatures().length > 0 || this._isBuiltIn(type)) {
      parts.other.push(this._checker.typeToString(type));
    } else {
      // The same object for the same type, so that it is compared once
      const object = this._objects.get(type) ?? this._readObject(type);
      this._objects.set(type, object);
      parts.objects.push(object);
    }
  }

  /** Whether JavaScript or the browser brings it, such as Date, Map or Blob. */
  private _isBuiltIn(type: ts.Type): boolean {
    const symbol = type.getSymbol();
    const { SymbolFlags } = this._ts;
    // Partial, Record and the like are type aliases, and not built in here.
    return (
      symbol !== undefined &&
      (symbol.flags & (SymbolFlags.Interface | SymbolFlags.Class)) !== 0 &&
      (symbol.getDeclarations() ?? []).some((declaration) => this._program.isSourceFileDefaultLibrary(declaration.getSourceFile()))
    );
  }

  private _readObject(type: ts.Type): IObjectType {
    const { ModifierFlags, SymbolFlags, TypeFlags } = this._ts;
    const fields = new Map<string, IFieldType>();
    for (const property of this._checker.getPropertiesOfType(type)) {
      const name = property.getName();
      const [declaration] = property.getDeclarations() ?? [];
      // A symbol, such as [Symbol.iterator]
      if (name.startsWith('__@')) continue;
      // #name
      if (declaration && this._ts.isPropertyDeclaration(declaration) && this._ts.isPrivateIdentifier(declaration.name)) continue;
      if (declaration && this._ts.getCombinedModifierFlags(declaration) & (ModifierFlags.Private | ModifierFlags.Protected)) continue;
      const fieldType = this._checker.getTypeOfSymbol(property);
      const accepts = fieldType.isUnion() ? fieldType.types : [fieldType];
      fields.set(name, {
        types: [fieldType],
        optional:
          (property.flags & SymbolFlags.Optional) !== 0 ||
          accepts.some(({ flags }) => flags & (TypeFlags.VoidLike | TypeFlags.Unknown | TypeFlags.Any | TypeFlags.Never)),
        isCode: (property.flags & (SymbolFlags.Method | SymbolFlags.Accessor)) !== 0,
        declaration
      });
    }
    const index = this._checker
      .getIndexInfosOfType(type)
      // Record<string, never> is how people write an object without fields.
      .filter(({ keyType, type: value }) => keyType.flags & (TypeFlags.String | TypeFlags.Number) && !(value.flags & TypeFlags.Never))
      .map((info) => info.type);
    const declaration = type
      .getSymbol()
      ?.getDeclarations()
      // Partial and the like are declared in TypeScript itself
      ?.find((candidate) => !this._program.isSourceFileDefaultLibrary(candidate.getSourceFile()));
    return { fields, index, declaration };
  }
}
