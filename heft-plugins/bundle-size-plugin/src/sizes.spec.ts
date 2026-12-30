import { bundleName, readSizes, type IAsset } from './sizes.js';

const asset = (name: string, size = 1, info: Record<string, unknown> = {}): IAsset => ({ name, info, source: { size: () => size } });

describe('bundleName', () => {
  // The names and hashes are from real builds of SPFx 1.22 and 1.24.
  it.each([
    ['hello-world-web-part_63926ca97d1ec2acd009.js', { contenthash: '63926ca97d1ec2acd009' }, 'hello-world-web-part'],
    ['chunk.named-lazy_50f38fbfed741e6a86fa.js', { contenthash: '50f38fbfed741e6a86fa' }, 'chunk.named-lazy'],
    ['chunk.393_0fe466b97a93d5a30513.js', { contenthash: '0fe466b97a93d5a30513' }, 'chunk.393'],
    ['HelloWorldWebPartStrings_en-us_3bd812ceda191f7235a1db0c41d7c3a7.js', {}, 'HelloWorldWebPartStrings_en-us'],
    ['HelloWorldWebPartStrings_en-us.js', {}, 'HelloWorldWebPartStrings_en-us'],
    ['hello-world-web-part.js', {}, 'hello-world-web-part']
  ])('names %s', (name, info, expected) => {
    expect(bundleName({ name, info })).toBe(expected);
  });

  it('uses the hashes that webpack reports, whatever their length', () => {
    expect(bundleName({ name: 'main.3f2a.js', info: { chunkhash: '3f2a' } })).toBe('main');
    expect(bundleName({ name: 'main-3f2a.b1c2.js', info: { fullhash: '3f2a', contenthash: ['b1c2'] } })).toBe('main');
    expect(bundleName({ name: '3f2a/main.js', info: { fullhash: '3f2a' } })).toBe('/main');
  });

  it('keeps short text that only looks like a hash', () => {
    expect(bundleName({ name: 'feature_deadbeef.js', info: {} })).toBe('feature_deadbeef');
  });

  it('keeps the extension of a style sheet, so that it differs from its script', () => {
    expect(bundleName({ name: 'main_63926ca97d1ec2acd009.css', info: { contenthash: '63926ca97d1ec2acd009' } })).toBe('main.css');
  });
});

describe('readSizes', () => {
  it('counts scripts and style sheets in the output folder, and nothing else', () => {
    const sizes = readSizes([
      asset('main.js', 10),
      asset('main.css', 5),
      asset('main.js.map', 100),
      asset('main.js.LICENSE.txt', 100),
      asset('logo.png', 100),
      asset('e11795be-deb9-43ff-870f-f07a5014c620.manifest.json', 100),
      asset('../release/assets/main.js', 10),
      asset('..\\release\\assets\\main.js', 10)
    ]);
    expect([...sizes]).toEqual([['main', 10], ['main.css', 5]]);
  });

  it('adds up files that have the same name without a hash', () => {
    const sizes = readSizes([asset('main_aaaaaaaaaaaaaaaaaaaa.js', 10), asset('main_bbbbbbbbbbbbbbbbbbbb.js', 7)]);
    expect([...sizes]).toEqual([['main', 17]]);
  });
});
