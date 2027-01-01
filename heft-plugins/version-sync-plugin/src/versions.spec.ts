import { compareVersions, isLower, parseVersion, solutionCore, toSolutionVersion } from './versions.js';

describe('parseVersion', () => {
  it('reads semantic versions', () => {
    expect(parseVersion('1.2.3')).toEqual({ text: '1.2.3', core: '1.2.3', prerelease: [] });
    expect(parseVersion('1.2.3-beta.1+build.5')).toEqual({ text: '1.2.3-beta.1', core: '1.2.3', prerelease: ['beta', '1'] });
    expect(parseVersion('1.2.3+5-x')).toEqual({ text: '1.2.3', core: '1.2.3', prerelease: [] });
  });

  it.each(['', '1', '1.2', '1.2.3.4', 'v1.2.3', '01.2.3', '1.2.3-', '1.2.3-a..b', '1.2.3 ', 'latest'])('refuses "%s"', (text) => {
    expect(parseVersion(text)).toBeUndefined();
  });
});

describe('solutionCore', () => {
  it('leaves out the fourth number', () => {
    expect(solutionCore('1.2.3.4')).toBe('1.2.3');
    expect(solutionCore('0.0.0.0')).toBe('0.0.0');
    expect(solutionCore('01.002.10.0')).toBe('1.2.10');
  });

  it.each(['1.2.3', '1.2.3.4.5', '1.2.3.4-beta.1', '1.2.3-beta.1', '1x2x3x4', ''])('refuses "%s"', (text) => {
    expect(solutionCore(text)).toBeUndefined();
  });
});

it('makes a solution version without the suffixes', () => {
  expect(toSolutionVersion(parseVersion('1.2.3-beta.1+5')!)).toBe('1.2.3.0');
});

describe('isLower', () => {
  const lower = (version: string, than: string): boolean => isLower(parseVersion(version)!, than);

  it.each(['2.0.0', '2.0.0.0', '2.0', '2', '2.0.0.0.0', '2.0.0-beta.1', 'v2.0.0', 'V2.0', '02.0.0', '1.0.1.0', '1.1'])('1.0.0 is lower than %s', (than) => {
    expect(lower('1.0.0', than)).toBe(true);
  });

  it.each(['1.0.0', '1.0.0.9', '1', '1.0.0.0.5', 'v1.0.0', '0.9', '1.0.0-beta.1', 'x', '', 'x9', '-9.0.0'])('1.0.0 is not lower than "%s"', (than) => {
    expect(lower('1.0.0', than)).toBe(false);
  });

  it('counts a prerelease when both sides can have one', () => {
    expect(lower('1.0.0-beta.1', '1.0.0')).toBe(true);
    expect(lower('1.0.0-beta.1', 'v1.0.0-beta.2')).toBe(true);
  });
});

it('orders versions as the semantic versioning specification does', () => {
  const ordered = [
    '0.9.10', '1.0.0-1', '1.0.0-2', '1.0.0-10', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta.2', '1.0.0-beta.11',
    '1.0.0', '1.0.9', '1.0.10', '1.9.0', '2.0.0', '10.0.0'
  ];
  for (const [low, a] of ordered.entries()) {
    for (const [high, b] of ordered.entries()) {
      expect([a, b, Math.sign(compareVersions(parseVersion(a)!, parseVersion(b)!))]).toEqual([a, b, Math.sign(low - high)]);
    }
  }
  expect(compareVersions(parseVersion('1.0.0+1')!, parseVersion('1.0.0+2')!)).toBe(0);
});
