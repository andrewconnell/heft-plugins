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
 * Replaces the values of a plugin's options in the text of an error, because
 * a plugin can repeat them there and they can be private.
 */
export function hideValues(text: string, options: unknown): string {
  // Marks every match before it replaces one, so that values that overlap
  // or contain each other leave no rest.
  const hidden = new Set<number>();
  for (const form of new Set(valuesIn(options).flatMap(formsOf))) {
    for (let at = text.indexOf(form); at >= 0; at = text.indexOf(form, at + 1)) {
      const end = at + form.length;
      // A short value such as "a" or 3 counts only as a word of its own.
      // Otherwise nobody could read what is left.
      if (form.length < 4 && (isWordPart(text[at - 1]) || isWordPart(text[end]))) continue;
      for (let index = at; index < end; index++) hidden.add(index);
    }
  }
  let result = '';
  for (let index = 0; index < text.length; index++) {
    if (!hidden.has(index)) result += text[index];
    else if (!hidden.has(index - 1)) result += HIDDEN;
  }
  return result;
}
