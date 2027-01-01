import type { Compiler, Resolver } from 'webpack';
import { findTargets, isInstalled, type IAliases } from './aliases.js';

const NAME: string = 'heft-path-aliases-plugin';

// Webpack has a resolver for imports, and one for the folder of an import
// like `require('@Images/' + name)`. Loaders have another one, without aliases.
const TYPES: ('normal' | 'context')[] = ['normal', 'context'];

/**
 * A webpack plugin that teaches webpack's resolvers the aliases.
 *
 * `resolve.alias` is not enough: it has other rules than TypeScript, applies
 * to installed packages too, and does not go on to node_modules when no
 * target exists, as in an alias for the types of a package.
 */
export default class AliasResolverPlugin {
  readonly #root: string;
  readonly #aliases: IAliases;

  public constructor(root: string, aliases: IAliases) {
    this.#root = root;
    this.#aliases = aliases;
  }

  public apply(compiler: Compiler): void {
    // Newer versions of webpack can read tsconfig.json too, and turn that on
    // by default. They look for the TypeScript files in src, which SPFx does
    // not bundle. Webpack adds its defaults after this, so a value that is
    // here now comes from the project, and stays.
    const isSet = compiler.options.resolve?.tsconfig !== undefined;
    for (const type of TYPES) {
      // after webpack added the options of the config
      const tap = { name: NAME, stage: Number.MAX_SAFE_INTEGER };
      compiler.resolverFactory.hooks.resolveOptions.for(type).tap(tap, (options) => ({
        ...options,
        ...(isSet ? {} : { tsconfig: false }),
        plugins: [...(options.plugins ?? []), { apply: (resolver: Resolver) => this.#addTo(resolver, type === 'context') }]
      }));
    }
  }

  #addTo(resolver: Resolver, folders: boolean): void {
    const { aliases, outDir } = this.#aliases;
    // From here on webpack looks for a file or folder by its path, with the
    // extensions of the config. No alias applies any more.
    const relative = resolver.ensureHook('relative');

    // After resolve.alias of the project, which therefore wins, and before
    // node_modules.
    resolver.getHook('normal-resolve').tapAsync(NAME, (request, context, callback) => {
      const { request: name, path: issuer } = request;
      if (!name || (issuer && isInstalled(this.#root, issuer, outDir))) return callback();

      let targets = findTargets(aliases, name, outDir);
      // webpack asks for the folder @Images, and the alias is @Images/*
      if (targets.length === 0 && folders) targets = findTargets(aliases, `${name}/`, outDir);

      const next = (index: number): void => {
        const target = targets[index];
        // without a result, webpack goes on as if there were no alias
        if (target === undefined) return callback();
        resolver.doResolve(
          relative,
          { ...request, path: target, request: undefined, relativePath: undefined, fullySpecified: false },
          `path alias ${name} to ${target}`,
          context,
          (error, result) => {
            if (error) return callback(error);
            if (result) return callback(null, result);
            next(index + 1);
          }
        );
      };
      next(0);
    });
  }
}
