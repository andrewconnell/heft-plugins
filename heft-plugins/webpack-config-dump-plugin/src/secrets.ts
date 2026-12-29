export const HIDDEN: string = '[hidden]';

// A name is a secret's when one of its words ends like this, so that
// "apikey" and "dbPassword" count too, and "tokenizer" does not.
const SECRET_WORD: RegExp =
  /(password|passwd|passphrase|passcode|secret|token|credential|authorization|cookie|certificate|bearer|signature|key)s?$/;
// These are also the end of ordinary words, such as "compass".
const SHORT_SECRET_WORDS: string[] = ['auth', 'cert', 'certs', 'jwt', 'oauth', 'pass', 'pat', 'pfx', 'pw', 'pwd', 'sas', 'sig'];

// Such as `process.env`, and the settings of DefinePlugin and
// EnvironmentPlugin whose values end up in the bundle.
const VALUE_NAMES: string[] = ['definitions', 'defaultValues'];
const VALUE_WORDS: string[] = ['env', 'environment'];

// A shorter value, such as "true", would hide ordinary text.
const SHORTEST_SECRET: number = 6;

/** "x-functions-key", "API_KEY_2" and "apiKey" as lowercase words. */
function toWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/);
}

/** Whether a setting, header or variable with this name holds a secret. */
export function isSecretName(name: string): boolean {
  // a list of names, such as the variables that EnvironmentPlugin reads
  if (name === 'keys') return false;
  const words = toWords(name);
  return (
    words.some((word) => SECRET_WORD.test(word) || SHORT_SECRET_WORDS.includes(word)) ||
    /connection ?string/.test(words.join(' '))
  );
}

/** Whether a setting holds values that people pass to the build. */
export function holdsValues(name: string): boolean {
  return VALUE_NAMES.includes(name) || toWords(name).some((word) => VALUE_WORDS.includes(word));
}

/** Whether a text has a secret in it, going by what is around it. */
function mentionsSecret(text: string): boolean {
  if (/PRIVATE KEY|[?&]code=|\bBearer\s+\S|\bBasic\s+[\w+/=-]{8}/i.test(text)) return true;
  // `Password=…`, `"token": "…"` and `Authorization: …`
  return [...text.matchAll(/(?<![\w-])([\w-]+)\\*["']?\s*[:=]/g)].some(([, name = '']) => isSecretName(name));
}

/**
 * Returns a function that hides the secrets in a text. Where a secret ends
 * is often a guess, so a text that mentions one is hidden as a whole.
 */
export function createCleaner(env: NodeJS.ProcessEnv): (text: string) => string {
  const values = Object.entries(env)
    // the shell's current folder, and not a password
    .filter(([name]) => name !== 'PWD' && name !== 'OLDPWD' && isSecretName(name))
    .flatMap(([, value = '']) => [
      value,
      JSON.stringify(value).slice(1, -1),
      encodeURIComponent(value),
      Buffer.from(value).toString('base64').replace(/=+$/, ''),
      Buffer.from(value).toString('base64url'),
      // without the zeros that a number loses
      value.replace(/^0+(?=\d+$)/, '')
    ])
    .filter((value) => value.length >= SHORTEST_SECRET)
    .sort((a, b) => b.length - a.length);

  return (text) => {
    let result = text;
    for (const value of values) result = result.replaceAll(value, HIDDEN);
    result = result
      // https://user:password@host, up to the last @ before the path
      .replace(/\/\/[^\s/]+@/g, `//${HIDDEN}@`)
      // The part after the ? is optional, so that an address without one
      // is read only once. Many of them in one text are slow otherwise.
      .replace(/(https?:\/\/[^\s?]*)(\?\S+)?/gi, (_, address: string, query?: string) => (query ? `${address}?${HIDDEN}` : address));
    return mentionsSecret(result) ? HIDDEN : result;
  };
}
