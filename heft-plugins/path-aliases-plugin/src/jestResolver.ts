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

const JEST_CONFIG: string = '@andrewconnell/jest-config-spfx';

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
  let folder: string;
  try {
    folder = path.dirname(load.resolve(`${JEST_CONFIG}/package.json`));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw error;
    return heftResolver;
  }
  const file = path.join(folder, 'lib/resolver.js');
  // Without this error, localized strings would stop working for no visible reason.
  if (!existsSync(file)) {
    throw new Error(
      `@andrewconnell/heft-path-aliases-plugin needs lib/resolver.js of ${JEST_CONFIG}, and the installed version does not have it. Update both packages.`
    );
  }
  return (load(file) as { sync: Resolve }).sync;
}

const reported = new Set<string>();

/**
 * Jest drops an error that a resolver throws, and says only that it cannot
 * find a module, often one that has nothing to do with the cause. So write
 * the message too, once for each project, because Jest asks for many modules.
 */
function report(root: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  const key = `${root}\n${message}`;
  if (reported.has(key)) return;
  reported.add(key);
  process.stderr.write(`${message}\n`);
}

function findProject(root: string): IProject {
  let project = projects.get(root);
  if (!project) {
    try {
      project = { aliases: readAliasesFile(root), next: findNext(root) };
    } catch (error) {
      report(root, error);
      throw error;
    }
    projects.set(root, project);
  }
  return project;
}

/** Jest calls a resolver by this name. */
export function sync(request: string, options: IResolverOptions): string {
  const { rootDir, basedir } = options;
  if (!rootDir) return heftResolver(request, options);
  const { aliases, next } = findProject(rootDir);
  const output = path.join(rootDir, JEST_FOLDER);
  if (!isInstalled(rootDir, basedir, output)) {
    for (const target of findTargets(aliases, request, output)) {
      try {
        return options.defaultResolver(target.replace(/([\\/])__mocks__[\\/]([^\\/]+)$/, '$1$2'), options);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw error;
      }
    }
  }
  return next(request, options);
}
