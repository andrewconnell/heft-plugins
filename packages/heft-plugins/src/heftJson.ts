import { createScanner, findNodeAtLocation, parse, parseTree, printParseErrorCode, SyntaxKind, type ParseError } from 'jsonc-parser';
import type { CatalogEntry } from './catalog.js';

export const HEFT_JSON = 'config/heft.json';

/** A problem that the person can fix. Its message says how. */
export class SetupError extends Error {}

export interface Plan {
  /** The whole file after the change. */
  text: string;
  /** Whether the file is new. */
  created: boolean;
  /** Whether `text` differs from the file. */
  changed: boolean;
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The package that a task or a lifecycle plugin loads. */
function loaded(plugin: unknown): string | undefined {
  return isObject(plugin) && typeof plugin.pluginPackage === 'string' ? plugin.pluginPackage : undefined;
}

function taskPackage(task: unknown): string | undefined {
  return isObject(task) ? loaded(task.taskPlugin) : undefined;
}

function phases(config: Json): [string, Json][] {
  if (!isObject(config.phasesByName)) return [];
  return Object.entries(config.phasesByName).filter((entry): entry is [string, Json] => isObject(entry[1]));
}

function tasks(phase: Json): [string, unknown][] {
  return isObject(phase.tasksByName) ? Object.entries(phase.tasksByName) : [];
}

/** Every package that the config loads, in any task or for the whole build. */
function loadedPackages(config: Json): Set<string> {
  const inTasks = phases(config).flatMap(([, phase]) => tasks(phase).map(([, task]) => taskPackage(task)));
  const forBuild = Array.isArray(config.heftPlugins) ? config.heftPlugins.map(loaded) : [];
  return new Set([...inTasks, ...forBuild].filter((name) => name !== undefined));
}

function position(text: string, offset: number): string {
  const before = text.slice(0, offset).split('\n');
  return `line ${before.length}, column ${before.at(-1)!.length + 1}`;
}

/** Reads JSON with comments, as Heft does. */
function parseHeftJson(text: string): Json {
  const errors: ParseError[] = [];
  const config: unknown = parse(text, errors, { allowTrailingComma: true });
  const [first] = errors;
  if (first) {
    throw new SetupError(
      `${HEFT_JSON} cannot be read: ${printParseErrorCode(first.error)} at ${position(text, first.offset)}. ` +
        'Fix the JSON there, or delete the file so that the command creates it. Then run the command again.'
    );
  }
  if (!isObject(config)) {
    throw new SetupError(
      `${HEFT_JSON} cannot be read: it must hold a JSON object. ` +
        'Fix the file, or delete it so that the command creates it. Then run the command again.'
    );
  }
  return config;
}

interface Layout {
  /** One level of indent: a tab, or some spaces. */
  indent: string;
  eol: string;
}

/** The indent and line ends that the file already has. */
function layoutOf(text: string): Layout {
  return { indent: /^([ \t]+)\S/m.exec(text)?.[1] ?? '  ', eol: text.includes('\r\n') ? '\r\n' : '\n' };
}

/** The spaces and tabs that the line of `offset` starts with, and whether nothing else is before `offset`. */
function lineStart(text: string, offset: number): { indent: string; first: boolean } {
  const line = text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset);
  const indent = /^[ \t]*/.exec(line)![0];
  return { indent, first: indent.length === line.length };
}

/**
 * The part of a plugin's config that a file still needs. A task whose
 * package the file already loads under another name is left out, so that
 * the plugin does not run twice.
 */
function missingParts(wanted: Json, config: Json): Json {
  const inUse = loadedPackages(config);
  // A file that exists keeps its own "$schema" and "extends".
  const { $schema, extends: rig, phasesByName, ...rest } = wanted;
  void $schema, rig;
  if (!isObject(phasesByName)) return rest;
  const needed = Object.entries(phasesByName).flatMap(([phaseName, phase]): [string, unknown][] => {
    if (!isObject(phase) || !isObject(phase.tasksByName)) return [[phaseName, phase]];
    const existing = isObject(config.phasesByName) ? config.phasesByName[phaseName] : undefined;
    const here = isObject(existing) && isObject(existing.tasksByName) ? existing.tasksByName : {};
    const { tasksByName, ...others } = phase;
    const kept = Object.entries(tasksByName).filter(([taskName, task]) => {
      const name = taskPackage(task);
      return Object.hasOwn(here, taskName) || name === undefined || !inUse.has(name);
    });
    const result = kept.length > 0 ? { ...others, tasksByName: Object.fromEntries(kept) } : others;
    return Object.keys(result).length > 0 ? [[phaseName, result]] : [];
  });
  return needed.length > 0 ? { ...rest, phasesByName: Object.fromEntries(needed) } : rest;
}

class Editor {
  public text: string;
  private readonly _layout: Layout;
  private readonly _homepage: string;

  public constructor(text: string, homepage: string) {
    this.text = text;
    this._layout = layoutOf(text);
    this._homepage = homepage;
  }

  /** Adds what `wanted` has and `existing` lacks. It never changes or removes a value. */
  public merge(path: string[], wanted: unknown, existing: unknown): void {
    if (existing === undefined) {
      this._add(path.slice(0, -1), path.at(-1), wanted);
    } else if (path.length === 4 && path[0] === 'phasesByName' && path[2] === 'tasksByName') {
      this._checkTask(path[1]!, path[3]!, wanted, existing);
    } else if (isObject(wanted)) {
      if (!isObject(existing)) throw this._wrongType(path, 'an object');
      for (const [key, value] of Object.entries(wanted)) this.merge([...path, key], value, existing[key]);
    } else if (Array.isArray(wanted)) {
      if (!Array.isArray(existing)) throw this._wrongType(path, 'a list');
      const has = (item: unknown): boolean =>
        existing.some((other) => (loaded(item) !== undefined ? loaded(other) === loaded(item) : JSON.stringify(other) === JSON.stringify(item)));
      for (const item of wanted.filter((candidate) => !has(candidate))) this._add(path, undefined, item);
    }
    // Any other value that is already there stays as it is.
  }

  /**
   * Writes a new last entry into the object or the list at `path`: after
   * its last entry and the comments that follow it, on a line of its own.
   * Nothing else in the file moves. jsonc-parser's own `modify` would also
   * format the entry before it, and put that entry's comment after the new one.
   */
  private _add(path: string[], key: string | undefined, value: unknown): void {
    const { text } = this;
    const { indent, eol } = this._layout;
    const parent = findNodeAtLocation(parseTree(text, [], { allowTrailingComma: true })!, path)!;
    const close = parent.offset + parent.length - 1;
    const last = parent.children?.at(-1);
    const lastEnd = last ? last.offset + last.length : parent.offset + 1;

    // What follows the last entry: a comma, when the file has one there, and comments.
    const scanner = createScanner(text);
    scanner.setPosition(lastEnd);
    let end = lastEnd;
    let hasComma = false;
    for (let token = scanner.scan(); scanner.getTokenOffset() < close; token = scanner.scan()) {
      if (token === SyntaxKind.CommaToken) hasComma = true;
      const isComment = token === SyntaxKind.LineCommentTrivia || token === SyntaxKind.BlockCommentTrivia;
      if (token === SyntaxKind.CommaToken || isComment) end = scanner.getTokenOffset() + scanner.getTokenLength();
    }

    const parentIndent = lineStart(text, parent.offset).indent;
    const lastLine = last ? lineStart(text, last.offset) : undefined;
    const entryIndent = lastLine?.first ? lastLine.indent : parentIndent + indent;
    const json = JSON.stringify(value, null, indent).split('\n').join(eol + entryIndent);
    const entry = `${eol}${entryIndent}${key === undefined ? '' : `${JSON.stringify(key)}: `}${json}`;
    // The closing bracket goes to a line of its own, if it is not on one.
    const gap = text.slice(end, close);
    const closing = gap.includes('\n') ? gap : eol + parentIndent;
    const comma = last && !hasComma ? ',' : '';
    this.text = text.slice(0, lastEnd) + comma + text.slice(lastEnd, end) + entry + closing + text.slice(close);
  }

  /** A task that is already there is never changed, whatever its options are. */
  private _checkTask(phase: string, task: string, wanted: unknown, existing: unknown): void {
    const name = taskPackage(wanted);
    if (taskPackage(existing) === name) return;
    throw new SetupError(
      `${HEFT_JSON} already has a task "${task}" in the phase "${phase}", and it does not load ${name}. ` +
        `Rename or remove that task and run the command again, or add the plugin by hand: ${this._homepage}`
    );
  }

  private _wrongType(path: string[], kind: string): SetupError {
    return new SetupError(`${HEFT_JSON}: "${path.join('.')}" must be ${kind}. Fix it, then run the command again.`);
  }
}

/**
 * Works out the config/heft.json that loads a plugin. `current` is the text
 * of the file, or `undefined` when there is none. Comments, the order of
 * the entries and every value of the file stay as they are.
 */
export function planHeftJson(current: string | undefined, plugin: CatalogEntry): Plan {
  if (current === undefined) {
    return { text: `${JSON.stringify(plugin.heftJson, null, 2)}\n`, created: true, changed: true };
  }
  const config = parseHeftJson(current);
  // A file that loads the plugin anywhere is complete: the person may have
  // moved it to another task or phase.
  if (loadedPackages(config).has(plugin.package)) return { text: current, created: false, changed: false };
  const editor = new Editor(current, plugin.homepage);
  editor.merge([], missingParts(plugin.heftJson, config), config);
  return { text: editor.text, created: false, changed: editor.text !== current };
}

/** The packages that a plugin's config loads, which is what to install. */
export function packagesOf(plugin: CatalogEntry): string[] {
  const found = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.flatMap(found);
    if (!isObject(value)) return [];
    return Object.entries(value).flatMap(([key, item]) => (key === 'pluginPackage' && typeof item === 'string' ? [item] : found(item)));
  };
  // The plugin itself comes last, as in the README's install command.
  const others = found(plugin.heftJson).filter((name) => name !== plugin.package);
  return [...new Set([...others, plugin.package])];
}
