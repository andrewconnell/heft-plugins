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

  it('takes values as text, not as a pattern', () => {
    expect(hideValues('a.*b and axxb $& (x', ['a.*b', '$& (x'])).toBe('[hidden] and axxb [hidden]');
  });

  it('changes nothing without values', () => {
    expect(hideValues('a message', undefined)).toBe('a message');
    expect(hideValues('true and null', { a: true, b: null, c: '' })).toBe('true and null');
  });
});
