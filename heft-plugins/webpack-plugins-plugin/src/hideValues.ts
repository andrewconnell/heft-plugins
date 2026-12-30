const HIDDEN: string = '[hidden]';

/** Every text and number in a JSON value. Names of settings are not values. */
function valuesIn(value: unknown): string[] {
  if (typeof value === 'string') return value === '' ? [] : [value];
  if (typeof value === 'number') return [String(value)];
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(valuesIn);
  return [];
}

/**
 * Replaces the values of a plugin's options in the text of an error, because
 * a plugin can repeat them there and they can be private.
 */
export function hideValues(text: string, options: unknown): string {
  const patterns = new Set<string>();
  for (const value of valuesIn(options)) {
    // Through a Buffer, because encodeURIComponent throws on half a pair.
    for (const form of [value, JSON.stringify(value).slice(1, -1), encodeURIComponent(Buffer.from(value).toString())]) {
      const escaped = form.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
      // A short value such as "a" or 3 counts only as a word of its own.
      // Otherwise nobody could read what is left.
      patterns.add(form.length < 4 || /^[\d.-]+$/.test(form) ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped);
    }
  }
  if (patterns.size === 0) return text;
  // The longest first, so that a value inside another one leaves no rest.
  const longest = [...patterns].sort((a, b) => b.length - a.length);
  return text.replace(new RegExp(longest.join('|'), 'gu'), HIDDEN);
}
