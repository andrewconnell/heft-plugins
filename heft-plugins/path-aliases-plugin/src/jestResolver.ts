import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { findTargets, isInstalled, type IAlias } from './aliases.js';
import { readAliasesFile } from './aliasesFile.js';

// Jest's resolver for a project with aliases. Jest loads it with require(),
// which Node.js supports for ES modules without a top-level await.

interface IResolverOptions {
  basedir: string;
  /** Not set while Jest reads its config, when it also resolves the files that the config names. */
  rootDir?: string;
  defaultResolver: Resolve;
}

type Resolve = (request: string, options: IResolverOptions) => string;

interface IProject {
  aliases: IAlias[];
  next: Resolve;
}

/** The folder with the JavaScript that Jest runs, in SPFx's own config. */
const JEST_FOLDER: string = 'lib-commonjs';

const projects = new Map<string, IProject>();

/**
 * The same as the resolver of @rushstack/heft-jest-plugin, which this one
 * replaces: importing ./__mocks__/thing gives the module that Jest uses for
 * ./thing, and not a second copy.
 */
const heftResolver: Resolve = (request, options) => {
  const mock = /^(\..*\/)__mocks__\/([^/]+)$/.exec(request);
  return options.defaultResolver(mock ? `${mock[1]}${mock[2]}` : request, options);
};

/**
 * Jest has room for one resolver. @andrewconnell/jest-config-spfx has one
 * too, for localized strings, so hand over to it when it is installed.
 */
function findNext(root: string): Resolve {
  const load = createRequire(path.join(root, 'package.json'));
  try {
    const file = path.join(path.dirname(load.resolve('@andrewconnell/jest-config-spfx/package.json')), 'lib/resolver.js');
    if (existsSync(file)) return (load(file) as { sync: Resolve }).sync;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw error;
  }
  return heftResolver;
}

function findProject(root: string): IProject {
  let project = projects.get(root);
  if (!project) projects.set(root, (project = { aliases: readAliasesFile(root), next: findNext(root) }));
  return project;
}

/** Jest calls a resolver by this name. */
export function sync(request: string, options: IResolverOptions): string {
  const { rootDir, basedir } = options;
  if (!rootDir) return heftResolver(request, options);
  const { aliases, next } = findProject(rootDir);
  if (!isInstalled(rootDir, basedir)) {
    for (const target of findTargets(aliases, request, path.join(rootDir, JEST_FOLDER))) {
      try {
        return options.defaultResolver(target.replace(/([\\/])__mocks__[\\/]([^\\/]+)$/, '$1$2'), options);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw error;
      }
    }
  }
  return next(request, options);
}
