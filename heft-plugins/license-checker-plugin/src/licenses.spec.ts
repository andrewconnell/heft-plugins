import { isAllowed, parseAllowed, parseLicense, readLicense } from './licenses.js';

const fits = (text: string, ...allowed: string[]): boolean => isAllowed(parseLicense(text), parseAllowed(allowed));

describe('isAllowed', () => {
  it.each([
    ['MIT', ['MIT']],
    ['mit', ['MIT']],
    ['(MIT)', ['MIT']],
    ['MIT OR GPL-3.0-only', ['MIT']],
    ['(GPL-3.0-only or MIT)', ['MIT']],
    ['MIT AND Zlib', ['MIT', 'Zlib']],
    // AND binds before OR
    ['MIT OR Apache-2.0 AND GPL-3.0-only', ['MIT']],
    ['(MIT OR GPL-3.0-only) AND (Zlib OR ISC)', ['MIT', 'ISC']],
    ['Apache-2.0 WITH LLVM-exception', ['Apache-2.0 WITH LLVM-exception']],
    ['Apache-2.0 WITH LLVM-exception OR MIT', ['MIT']],
    ['LicenseRef-Mine', ['LicenseRef-Mine']],
    ['https://aka.ms/spfx/license', ['https://aka.ms/spfx/license']],
    ['MIT/X11', ['MIT/X11']],
    ['UNLICENSED', ['UNLICENSED']]
  ])('accepts %s with %j', (text, allowed) => expect(fits(text, ...allowed)).toBe(true));

  it.each([
    ['ISC', ['MIT']],
    ['MIT AND Zlib', ['MIT']],
    ['(MIT OR Apache-2.0) AND GPL-3.0-only', ['MIT', 'Apache-2.0']],
    ['MIT OR Apache-2.0 AND GPL-3.0-only', ['Apache-2.0']],
    // compared as text, so these are other licenses
    ['Apache-2.0 WITH LLVM-exception', ['Apache-2.0']],
    ['GPL-2.0-only', ['GPL-2.0']],
    ['Apache-2.0+', ['Apache-2.0']],
    ['UNLICENSED', ['Unlicense']],
    // not an expression, so nothing in it counts
    ['MIT/X11', ['MIT']],
    ['MIT OR', ['MIT']],
    ['(MIT', ['MIT']],
    ['MIT)', ['MIT']],
    ['MIT, see the website', ['MIT']],
    ['MIT Or ISC', ['MIT']],
    ['SEE LICENSE IN LICENSE.txt', ['MIT']]
  ])('refuses %s with %j', (text, allowed) => expect(fits(text, ...allowed)).toBe(false));
});

describe('parseAllowed', () => {
  it.each([
    [[], /"allowed" option is an empty list/],
    [['MIT', ' '], /"allowed" option has an empty text/],
    [['MIT OR ISC'], /"allowed" option has "MIT OR ISC"\. List each license on its own/],
    [['SEE LICENSE IN LICENSE.txt'], /"allowed" option has "SEE LICENSE IN LICENSE\.txt".*"exceptions"/]
  ])('refuses %j', (allowed, message) => expect(() => parseAllowed(allowed)).toThrow(message));
});

describe('readLicense', () => {
  it.each([
    [{ license: 'MIT' }, 'MIT'],
    [{ license: { type: 'MIT', url: 'https://example.com' } }, 'MIT'],
    [{ license: { url: 'https://example.com' } }, 'https://example.com'],
    [{ licenses: [{ type: 'MIT' }] }, 'MIT'],
    [{ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] }, '(MIT OR Apache-2.0)'],
    [{ license: ['MIT', 'BSD'] }, '(MIT OR BSD)'],
    [{ licenses: 'ISC' }, 'ISC'],
    [{ license: 'MIT', licenses: [{ type: 'ISC' }] }, 'MIT'],
    [{ licenses: [{ type: 'MIT' }, { other: 1 }, null] }, '(MIT OR {"other":1} OR null)'],
    [{ licenses: [{ other: 1 }, {}] }, undefined],
    [{ license: '', licenses: [{ type: 'ISC' }] }, 'ISC'],
    [{}, undefined],
    [{ license: '' }, undefined],
    [{ license: null }, undefined],
    [{ license: 5 }, undefined],
    [{ licenses: [] }, undefined],
    [{ license: {} }, undefined]
  ])('reads %j as %s', (json, text) => expect(readLicense(json)?.text).toBe(text));

  it('reads an old list as a choice, also when an entry is not an SPDX license', () => {
    const { license } = readLicense({ licenses: ['MIT/X11', 'GPL-2.0'] })!;
    expect(isAllowed(license, parseAllowed(['MIT/X11']))).toBe(true);
    expect(isAllowed(license, parseAllowed(['ISC']))).toBe(false);
  });
});
