// SPFx's packages import packages that Microsoft does not publish. These
// stand in for them. Proxies answer for every name, because the names
// differ between SPFx versions.

const README = 'https://heftplugins.andrewconnell.com/plugins/jest-config-spfx/';

type Named = Record<string, unknown>;

/**
 * Builds a function that answers every property with `child`. Symbols and
 * what every function has stay real, so that `extends`, `bind` and
 * `await import()` work.
 */
function proxy(own: Named, child: (key: string) => unknown, call: () => unknown): Named {
  const known = new Map<string, unknown>(Object.entries(own));
  // a plain function, because an arrow function has no prototype
  const target = function (): void {};
  return new Proxy(target, {
    get(_, key): unknown {
      if (typeof key === 'symbol' || ['prototype', 'call', 'apply', 'bind'].includes(key)) return Reflect.get(target, key);
      if (key === '__esModule') return true;
      // a promise would wait for it
      if (key === 'then') return undefined;
      if (!known.has(key)) known.set(key, child(key));
      return known.get(key);
    },
    apply: call,
    construct: () => (call() as object | undefined) ?? inert(),
  }) as unknown as Named;
}

/** Does nothing: every function returns `undefined`, and every class makes an object like this one. */
export function inert(own: Named = {}): Named {
  return proxy({ toString: () => '', ...own }, () => inert(), () => undefined);
}

/**
 * Can be imported and passed around. It throws when SPFx calls it, because
 * a test must not continue with a made-up result.
 */
export function unpublished(path = ''): Named {
  return proxy(
    {},
    (key) => unpublished(path ? `${path}.${key}` : key),
    () => {
      throw new Error(
        `"${path}" is in a Microsoft package that is not on npm, so it cannot run in Jest. ` +
          `Mock the SPFx module that calls it, which is in the stack trace. See "What is mocked" in ${README}`
      );
    }
  );
}
