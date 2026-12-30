import { existsSync, realpathSync } from 'node:fs';
import * as path from 'node:path';
import type { Compilation, Compiler, Module, NormalModule, WebpackError } from 'webpack';
import { findScriptUrls, originOf, type IScriptUrl } from './scriptUrls.js';

const TAP_NAME: string = 'heft-csp-plugin';

/** Why the solution needs an origin. */
export interface INeeds {
  /** Settings whose address SharePoint adds to its list by itself. */
  settings: Set<string>;
  /** Files with code that loads a script. */
  files: Set<string>;
}

export type Origins = Map<string, INeeds>;

export interface IScriptOriginsPluginOptions {
  /** The project folder. */
  root: string;
  /** Called after each build of the config, with what is in its bundles. Returns the errors. */
  report(found: { origins: Origins; unread: string[] }): string[];
  writeLine(text: string): void;
}

/** What needs `origin`. Adds the origin when it is new. */
export function needsOf(origins: Origins, origin: string): INeeds {
  let needs = origins.get(origin);
  if (!needs) origins.set(origin, (needs = { settings: new Set(), files: new Set() }));
  return needs;
}

/** Every text in a value from JSON. */
function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(textsIn) : [];
}

/** The addresses of a component's externals. A script of SharePoint or of the solution has none. */
function readManifest(text: string, origins: Origins): void {
  let resources: unknown;
  try {
    const manifest = JSON.parse(text) as { loaderConfig?: { scriptResources?: unknown } } | null;
    resources = manifest?.loaderConfig?.scriptResources;
  } catch {
    // another file with this kind of name
    return;
  }
  for (const [name, resource] of Object.entries(resources ?? {})) {
    for (const address of textsIn(resource)) {
      const origin = originOf(address);
      if (origin) needsOf(origins, origin).settings.add(`"${name}" in "externals" in config/config.json`);
    }
  }
}

/** The webpack plugin that looks for script origins in the bundles of one config. */
export class ScriptOriginsPlugin {
  private readonly _options: IScriptOriginsPluginOptions;
  // Webpack makes a new source when a file changed, and keeps the others.
  private readonly _known: WeakMap<object, IScriptUrl[] | undefined> = new WeakMap();

  private readonly _root: string;

  public constructor(options: IScriptOriginsPluginOptions) {
    this._options = options;
    // webpack gives the paths of files without links in them
    this._root = realpathSync(options.root);
  }

  public apply(compiler: Compiler): void {
    // Whether webpack wrote the bundles in this round, and had no errors by
    // then. Without that, they are missing or incomplete. Errors that come
    // later are about something else, such as the size of a bundle, or are
    // from another plugin.
    let isComplete = false;
    let hash: string | undefined;
    let errors: string[] = [];
    let found: { origins: Origins; unread: string[] } | undefined;

    // The bundles are complete here, and webpack still has their text.
    compiler.hooks.emit.tap({ name: TAP_NAME, stage: Number.MAX_SAFE_INTEGER }, (compilation) => {
      // compilation.errors does not have the errors of a child compilation
      isComplete = !compilation.getStats().hasErrors();
      // In watch mode, webpack also runs when a file was saved without a change.
      if (!isComplete || compilation.hash === hash) return;
      found = this._read(compilation);
    });

    compiler.hooks.done.tap(TAP_NAME, (stats) => {
      if (!isComplete) {
        this._options.writeLine('Did not look for script origins: webpack has errors');
        hash = undefined;
        errors = [];
      } else if (found) {
        errors = this._options.report(found);
        hash = stats.hash;
      }
      found = undefined;
      isComplete = false;
      // An error that is thrown here would stop the hook before Heft's own
      // tap, and watch mode would wait forever. Heft reports these.
      stats.compilation.errors.push(...errors.map((text) => new Error(text) as WebpackError));
    });
  }

  private _read(compilation: Compilation): { origins: Origins; unread: string[] } {
    const origins: Origins = new Map();
    const unread: string[] = [];
    const texts = new Map<string, string>();
    const textOf = (file: string): string => {
      let text = texts.get(file);
      if (text === undefined) texts.set(file, (text = String(compilation.assets[file]?.source() ?? '')));
      return text;
    };

    for (const file of Object.keys(compilation.assets)) {
      if (file.endsWith('.manifest.json')) readManifest(textOf(file), origins);
    }
    for (const module of compilation.modules) {
      const files = [...compilation.chunkGraph.getModuleChunksIterable(module)].flatMap((chunk) => [...chunk.files]);
      const bundles = files.filter((file) => /\.[cm]?js$/.test(file));
      if (bundles.length === 0) continue;
      // Webpack can put modules together in one.
      for (const part of 'modules' in module ? (module.modules as Module[]) : [module]) {
        const name = this._nameOf(part);
        const urls = this._findUrls(part);
        if (!urls) unread.push(name);
        for (const { origin, probe } of urls ?? []) {
          // A production build leaves out code that nothing uses.
          if (probe && !bundles.some((file) => textOf(file).includes(probe))) continue;
          needsOf(origins, origin).files.add(name);
        }
      }
    }
    return { origins, unread };
  }

  /** The script addresses in a module, or undefined when its code cannot be read. */
  private _findUrls(module: Module): IScriptUrl[] | undefined {
    const source = module.type.startsWith('javascript/') ? module.originalSource() : null;
    if (!source) return [];
    if (!this._known.has(source)) {
      let urls: IScriptUrl[] | undefined;
      try {
        urls = findScriptUrls(String(source.source()));
      } catch {
        // said in the report
      }
      this._known.set(source, urls);
    }
    return this._known.get(source);
  }

  /** The file as people know it: the source of a compiled file, and the package of a dependency. */
  private _nameOf(module: Module): string {
    const { resource } = module as NormalModule;
    if (!resource) return module.identifier();
    const file = path.relative(this._root, resource.replace(/[?#].*$/, '')).replaceAll('\\', '/');
    const inPackage = /.*(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file)?.[1];
    if (inPackage) return `the package ${inPackage}`;
    const source = file.replace(/^lib(?:-\w+)?\//, 'src/').replace(/\.js$/, '');
    if (source.startsWith('src/')) {
      const extension = ['.ts', '.tsx', '.js', '.jsx'].find((item) => existsSync(path.join(this._root, source + item)));
      if (extension) return source + extension;
    }
    return file;
  }
}
