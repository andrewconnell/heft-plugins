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

  it('takes values as text, not as a pattern', () => {
    expect(hideValues('a.*b and axxb $& (x', ['a.*b', '$& (x'])).toBe('[hidden] and axxb [hidden]');
  });

  it('changes nothing without values', () => {
    expect(hideValues('a message', undefined)).toBe('a message');
    expect(hideValues('true and null', { a: true, b: null, c: '' })).toBe('true and null');
  });
});
