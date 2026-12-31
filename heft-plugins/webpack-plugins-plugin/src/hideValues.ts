const HIDDEN: string = '[hidden]';

/** Every text and number in a JSON value. Names of settings are not values. */
function valuesIn(value: unknown): string[] {
  if (typeof value === 'string') return value === '' ? [] : [value];
  if (typeof value === 'number') return [String(value)];
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(valuesIn);
  return [];
}

/** The ways in which a message can write a value. */
function formsOf(value: string): string[] {
  // Through a Buffer, because encoding throws on half a surrogate pair.
  const whole = Buffer.from(value).toString();
  const form = new URLSearchParams([['', whole]]).toString().slice(1);
  return [value, JSON.stringify(value).slice(1, -1), encodeURI(whole), encodeURIComponent(whole), form];
}

const isWordPart = (character: string | undefined): boolean => character !== undefined && /[\p{L}\p{N}_]/u.test(character);

/**
 * Where `text` has a part of `form` next to "...", as in the messages of
 * Node.js: `'the start...'`, or `..."from the middle"...`.
 */
function findShortened(text: string, form: string): [start: number, end: number][] {
  const found: [number, number][] = [];
  for (const { 0: dots, index } of text.matchAll(/["'`]?(?:\.{3}|…)["'`]?/g)) {
    let start = index;
    while (start > 0 && form.includes(text.slice(start - 1, index))) start--;
    const part = text.slice(start, index);
    // Fewer than four characters can be a part of any word.
    if (part.length >= 4 || (part !== '' && form.startsWith(part) && !isWordPart(text[start - 1]))) found.push([start, index]);

    const after = index + dots.length;
    let end = after;
    while (end < text.length && form.includes(text.slice(after, end + 1))) end++;
    if (end - after >= 4) found.push([after, end]);
  }
  return found;
}

/**
 * Replaces the values of a plugin's options in the text of an error, because
 * a plugin can repeat them there and they can be private.
 */
export function hideValues(text: string, options: unknown): string {
  // Marks every match before it replaces one, so that values that overlap
  // or contain each other leave no rest.
  const hidden = new Set<number>();
  const hide = (start: number, end: number): void => {
    for (let index = start; index < end; index++) hidden.add(index);
  };
  for (const form of new Set(valuesIn(options).flatMap(formsOf))) {
    for (let at = text.indexOf(form); at >= 0; at = text.indexOf(form, at + 1)) {
      const end = at + form.length;
      // A short value such as "a" or 3 counts only as a word of its own.
      // Otherwise nobody could read what is left.
      if (form.length < 4 && (isWordPart(text[at - 1]) || isWordPart(text[end]))) continue;
      hide(at, end);
    }
    if (form.length >= 4) for (const [start, end] of findShortened(text, form)) hide(start, end);
  }
  let result = '';
  for (let index = 0; index < text.length; index++) {
    if (!hidden.has(index)) result += text[index];
    else if (!hidden.has(index - 1)) result += HIDDEN;
  }
  return result;
}
