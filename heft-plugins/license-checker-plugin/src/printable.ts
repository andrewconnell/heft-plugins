/** As long as npm lets a name be. */
const MOST: number = 214;

/**
 * A text from a package, for the output: on one line, without characters
 * that control a terminal or change the direction of text, and not longer
 * than `most`. The report and the comparison use the text as it is.
 */
export function printable(text: string, most: number = MOST): string {
  const clean = text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  // A cut can leave half a character.
  return (clean.length > most ? `${clean.slice(0, most)}…` : clean).replace(/\p{Cs}/gu, '');
}
