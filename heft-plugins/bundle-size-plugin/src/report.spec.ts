import { report } from './report.js';

describe('report', () => {
  it('lists the largest bundle first', () => {
    expect(report(new Map([['small', 5], ['main', 1234567]]), new Map())).toEqual([
      '  main   1,234,567',
      '  small          5'
    ]);
  });

  it('shows limits without a baseline', () => {
    expect(report(new Map([['main', 20], ['lazy', 5]]), new Map([['lazy', 9]]))).toEqual(['  main  20', '  lazy   5  limit 9']);
  });

  it('shows limits, and the change from the baseline', () => {
    const sizes = new Map([['up', 1100], ['down', 900], ['same', 800], ['added', 700], ['filled', 600]]);
    const before = new Map([['up', 1000], ['down', 1000], ['same', 800], ['filled', 0]]);
    expect(report(sizes, new Map([['up', 2000], ['same', 800]]), before)).toEqual([
      '  up      1,100  +100 (+10.0%)  limit 2,000',
      '  down      900  -100 (-10.0%)',
      '  same      800  no change      limit 800',
      '  added     700  new',
      '  filled    600  +600'
    ]);
  });

  it('is empty for a build without bundles', () => {
    expect(report(new Map(), new Map())).toEqual([]);
  });
});
