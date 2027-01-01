// Which variables a build still needs, and how they are set. Nothing here
// knows where a value comes from, and nothing here prints one.

/** The names in two groups, each in the order that they were given. */
export interface INames {
  toLoad: string[];
  /** Have a value already, which stays. */
  kept: string[];
}

/** An empty variable counts as not set, as in the env-validator plugin. */
export function sortNames(names: string[], overwrite: boolean): INames {
  // Not every name that process.env answers to is a variable: "constructor".
  const isKept = (name: string): boolean => !overwrite && Object.hasOwn(process.env, name) && !!process.env[name];
  return { toLoad: names.filter((name) => !isKept(name)), kept: names.filter(isKept) };
}

/** Returns what is wrong with a value, or nothing. The text never has the value. */
export function findProblem(value: unknown): string | undefined {
  if (typeof value !== 'string') return 'has no value';
  if (value === '') return 'is empty';
  // The system would drop everything after it, without an error.
  if (value.includes('\0')) return 'has a zero character in it, which an environment variable cannot have';
  return undefined;
}

/**
 * Every later task, and every process that one starts, gets these. Heft runs
 * all tasks in this process.
 */
export function setVariables(values: ReadonlyMap<string, string>): void {
  for (const [name, value] of values) process.env[name] = value;
}
