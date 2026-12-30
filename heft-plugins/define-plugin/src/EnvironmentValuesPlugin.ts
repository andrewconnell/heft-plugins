import type { Compiler, Configuration, WebpackPluginInstance } from 'webpack';

/** A webpack plugin that gives values to the code, as strings. */
export default class EnvironmentValuesPlugin implements WebpackPluginInstance {
  /** For people who look at the config. */
  public readonly names: string[];
  // Private, so that a tool that prints the config does not print values.
  readonly #definitions: Record<string, string>;

  public constructor(values: Map<string, string | undefined>) {
    this.names = [...values.keys()];
    // DefinePlugin puts its text in the bundle as code. JSON.stringify makes
    // that code a string, whatever the value has in it.
    this.#definitions = Object.fromEntries([...values].map(([name, value]) => [name, JSON.stringify(value) ?? 'undefined']));
  }

  public apply(compiler: Compiler): void {
    // The webpack that runs, so this package needs none of its own.
    new compiler.webpack.DefinePlugin(this.#definitions).apply(compiler);
  }
}

function namesIn(definitions: object, parent: string = ''): string[] {
  return Object.entries(definitions).flatMap(([key, value]: [string, unknown]) => [
    parent + key,
    ...(typeof value === 'object' && value !== null && !(value instanceof RegExp) ? namesIn(value, `${parent}${key}.`) : [])
  ]);
}

/** The names that a DefinePlugin or an EnvironmentPlugin gives to the code. */
function namesOf(plugin: unknown): string[] {
  const { constructor, definitions, keys } = (plugin || {}) as { constructor?: Function; definitions?: unknown; keys?: unknown };
  if (constructor?.name === 'DefinePlugin' && typeof definitions === 'object' && definitions) return namesIn(definitions);
  if (constructor?.name === 'EnvironmentPlugin' && Array.isArray(keys)) return keys.map((key) => `process.env.${key}`);
  if (plugin instanceof EnvironmentValuesPlugin) return plugin.names;
  return [];
}

/**
 * The names of `mine` that another plugin sets too. Webpack uses the first
 * one and only warns. A name also conflicts with the ones below it:
 * replacing `process.env` would break `process.env.NODE_ENV`.
 */
export function findConflicts({ plugins = [] }: Configuration, mine: EnvironmentValuesPlugin): string[] {
  if (!plugins.includes(mine)) return [];
  const others = plugins.filter((plugin) => plugin !== mine).flatMap(namesOf);
  return mine.names.filter((name) => others.some((other) => other === name || other.startsWith(`${name}.`)));
}
