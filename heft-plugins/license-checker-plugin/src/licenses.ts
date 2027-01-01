/** What a license text means: one license, or a choice or sum of several. */
export type License = { id: string } | { any: License[] } | { all: License[] };

export interface IPackageLicense {
  /** As the package has it. An old list becomes an SPDX expression. */
  text: string;
  license: License;
}

// Upper or lower case, and not mixed, as SPDX 3 says.
const isOperator = (token: string | undefined, operator: 'AND' | 'OR' | 'WITH'): boolean =>
  token === operator || token === operator.toLowerCase();

const ID: RegExp = /^[A-Za-z0-9.:+-]+$/;
const isId = (token: string | undefined): token is string =>
  token !== undefined && ID.test(token) && !/^(?:and|or|with)$/i.test(token);

/** Reads an SPDX expression. WITH binds first, then AND, then OR. */
function parseExpression(text: string): License | undefined {
  const tokens = text.match(/[()]|[^\s()]+/g) ?? [];
  let at = 0;

  const one = (): License | undefined => {
    const token = tokens[at++];
    if (token === '(') {
      const inner = any();
      return tokens[at++] === ')' ? inner : undefined;
    }
    if (!isId(token)) return undefined;
    if (!isOperator(tokens[at], 'WITH')) return { id: token };
    const exception = tokens[at + 1];
    at += 2;
    return isId(exception) ? { id: `${token} WITH ${exception}` } : undefined;
  };
  const several = (operator: 'AND' | 'OR', next: () => License | undefined): License[] | undefined => {
    const parts: License[] = [];
    do {
      const part = next();
      if (!part) return undefined;
      parts.push(part);
    } while (isOperator(tokens[at], operator) && ++at);
    return parts;
  };
  const all = (): License | undefined => {
    const parts = several('AND', one);
    return parts && (parts.length === 1 ? parts[0] : { all: parts });
  };
  const any = (): License | undefined => {
    const parts = several('OR', all);
    return parts && (parts.length === 1 ? parts[0] : { any: parts });
  };

  const license = any();
  return at === tokens.length ? license : undefined;
}

/**
 * A text that is not an SPDX expression, such as an address or `MIT/X11`,
 * is one license with that text as its name. Nothing is guessed from it.
 */
export function parseLicense(text: string): License {
  return parseExpression(text) ?? { id: text.trim() };
}

function toText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value !== 'object' || value === null) return undefined;
  const { type, name, url } = value as Record<string, unknown>;
  // the old form: { "type": "MIT", "url": "…" }
  return [type, name, url].map((item) => (typeof item === 'string' ? item.trim() : '')).find((item) => item !== '');
}

/** The license in a package.json, or undefined when it names none. */
export function readLicense(json: Record<string, unknown>): IPackageLicense | undefined {
  for (const field of [json.license, json.licenses]) {
    const items: unknown[] = [field].flat();
    if (items.every((item) => toText(item) === undefined)) continue;
    // An entry without a name stays visible, as the JSON that it is.
    const texts = items.map((item) => toText(item) ?? JSON.stringify(item));
    if (texts.length === 1) return { text: texts[0]!, license: parseLicense(texts[0]!) };
    // npm documents such a list as a choice: https://docs.npmjs.com/cli/configuring-npm/package-json#license
    return { text: `(${texts.join(' OR ')})`, license: { any: texts.map(parseLicense) } };
  }
  return undefined;
}

const toKey = (id: string): string => id.toLowerCase();

/** Checks the "allowed" option, and returns it in the form to compare with. */
export function parseAllowed(allowed: string[]): Set<string> {
  if (allowed.length === 0) {
    throw new Error(
      'The "allowed" option is an empty list, which allows no license at all. Add the licenses that you allow, or remove the option to only write the report.'
    );
  }
  return new Set(
    allowed.map((text) => {
      const license = parseLicense(text);
      if (!('id' in license)) {
        throw new Error(`The "allowed" option has "${text}". List each license on its own: packages with AND or OR are then checked against the list.`);
      }
      if (license.id === '') throw new Error('The "allowed" option has an empty text. Remove it.');
      // The same words name another license in every package.
      if (/^see licen[sc]e in\b/i.test(license.id)) {
        throw new Error(
          `The "allowed" option has "${text}", which can be a different license in each package. Put the packages in "exceptions" instead.`
        );
      }
      return toKey(license.id);
    })
  );
}

export function isAllowed(license: License, allowed: Set<string>): boolean {
  if ('any' in license) return license.any.some((part) => isAllowed(part, allowed));
  if ('all' in license) return license.all.every((part) => isAllowed(part, allowed));
  return allowed.has(toKey(license.id));
}
