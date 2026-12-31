import { hideValues } from './hideValues.js';

describe('hideValues', () => {
  it('hides texts and numbers, at any depth, and keeps the names of settings', () => {
    const options = { token: 'abc-123', nested: [{ port: 8443 }, 'inner value'] };
    expect(hideValues('token abc-123 on 8443 has "inner value" for nested', options)).toBe(
      'token [hidden] on [hidden] has "[hidden]" for nested'
    );
  });

  it('hides a value inside a longer word, and a short one only as a word', () => {
    expect(hideValues('Bearerabc-123 a cat 3 1.33', ['abc-123', 'a', 3])).toBe('Bearer[hidden] [hidden] cat [hidden] 1.33');
  });

  it('leaves no rest of a value that contains another one', () => {
    expect(hideValues('got secret-long', ['secret', 'secret-long'])).toBe('got [hidden]');
  });

  it('hides a value as JSON and as a part of an address', () => {
    const options = 'pa"ss wörd';
    expect(hideValues(`${JSON.stringify({ options })} ?p=${encodeURIComponent(options)}`, options)).toBe('{"options":"[hidden]"} ?p=[hidden]');
  });

  it('hides a long value of digits inside a word', () => {
    expect(hideValues('https://x/tok48151623?u=key_48151623', { pin: '48151623' })).toBe('https://x/tok[hidden]?u=key_[hidden]');
    expect(hideValues('id84431', { port: 8443 })).toBe('id[hidden]1');
  });

  it('hides every way to write a value in an address', () => {
    const value = 'pa ss+x';
    const text = [new URLSearchParams({ value }), encodeURI(value), encodeURIComponent(value)].join(' ');
    expect(hideValues(text, { value })).toBe('value=[hidden] [hidden] [hidden]');
  });

  it('leaves no rest when a short value starts a long one, or two overlap', () => {
    expect(hideValues('got abc-defgh', ['abc', 'abc-defgh'])).toBe('got [hidden]');
    expect(hideValues('got one-two-three', ['one-two', 'two-three'])).toBe('got [hidden]');
  });

  it('accepts half of a surrogate pair', () => {
    expect(hideValues('got \ud800abc', '\ud800abc')).toBe('got [hidden]');
  });

  it('hides the part of a value that Node.js shows in its own messages', () => {
    const value = 'supersecrettokenvalue-0123456789';
    const messageOf = (work: () => unknown): string => {
      try {
        work();
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error('It did not fail');
    };
    const list = '[123456789012345,x23456789012345678]';
    const cases: [value: string, text: string, shown: RegExp][] = [
      [value, messageOf(() => Buffer.alloc(value as unknown as number)), /supe|secr/],
      [value, messageOf(() => JSON.parse(value)), /supe|secr/],
      [value, messageOf(() => JSON.parse(`[1, 2, 3, 4, 5, 6, ${value}]`)), /supe|secr/],
      // shows a part from the middle
      [list, messageOf(() => JSON.parse(list)), /345,|x234/]
    ];
    for (const [option, text, shown] of cases) {
      expect(text).toMatch(shown);
      expect(text).not.toContain(option);
      expect(hideValues(text, { option })).not.toMatch(shown);
      expect(hideValues(text, { option })).toContain('[hidden]');
    }
  });

  it('hides a short start of a value before "...", and keeps other words there', () => {
    expect(hideValues("got 'abc...' and abc", 'abcdef')).toBe("got '[hidden]...' and abc");
    expect(hideValues('got abcd… after loading...', 'abcdef')).toBe('got [hidden]… after loading...');
  });

  it('takes values as text, not as a pattern', () => {
    expect(hideValues('a.*b and axxb $& (x', ['a.*b', '$& (x'])).toBe('[hidden] and axxb [hidden]');
  });

  it('changes nothing without values', () => {
    expect(hideValues('a message', undefined)).toBe('a message');
    expect(hideValues('true and null', { a: true, b: null, c: '' })).toBe('true and null');
  });
});
