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
    expect(bundleName({ name, info }, true)).toBe(expected);
  });

  it('uses the hashes that webpack reports, whatever their length', () => {
    expect(bundleName({ name: 'main.3f2a.js', info: { chunkhash: '3f2a' } }, true)).toBe('main');
    expect(bundleName({ name: 'main-3f2a.b1c2.js', info: { fullhash: '3f2a', contenthash: ['b1c2'] } }, true)).toBe('main');
    expect(bundleName({ name: '3f2a/main.js', info: { fullhash: '3f2a' } }, true)).toBe('/main');
  });

  it.each([
    // webpack reported the hash of the file, so the rest is the chunk's own name
    ['chunk.part_0123456789abcdef0123_50f38fbfed741e6a86fa.js', { contenthash: '50f38fbfed741e6a86fa' }, true, 'chunk.part_0123456789abcdef0123'],
    ['part_3bd812ceda191f7235a1db0c41d7c3a7_50f38fbfed741e6a86fa.js', { contenthash: '50f38fbfed741e6a86fa' }, true, 'part_3bd812ceda191f7235a1db0c41d7c3a7'],
    // a development build has no hashes
    ['chunk.part_0123456789abcdef0123.js', {}, false, 'chunk.part_0123456789abcdef0123'],
    ['Strings_3bd812ceda191f7235a1db0c41d7c3a7.js', {}, false, 'Strings_3bd812ceda191f7235a1db0c41d7c3a7'],
    // not what SPFx adds to a localized file
    ['part_0123456789abcdef0123.js', {}, true, 'part_0123456789abcdef0123'],
    [`part_${'a'.repeat(33)}.js`, {}, true, `part_${'a'.repeat(33)}`],
    ['part-3bd812ceda191f7235a1db0c41d7c3a7.js', {}, true, 'part-3bd812ceda191f7235a1db0c41d7c3a7']
  ])('keeps text in %s that only looks like a hash', (name, info, production, expected) => {
    expect(bundleName({ name, info }, production)).toBe(expected);
  });

  it('keeps the extension of a style sheet, so that it differs from its script', () => {
    expect(bundleName({ name: 'main_63926ca97d1ec2acd009.css', info: { contenthash: '63926ca97d1ec2acd009' } }, true)).toBe('main.css');
  });
});

describe('readSizes', () => {
  it('counts scripts and style sheets in the output folder, and nothing else', () => {
    const { sizes, shared } = readSizes([
      asset('main.js', 10),
      asset('main.css', 5),
      asset('main.js.map', 100),
      asset('main.js.LICENSE.txt', 100),
      asset('logo.png', 100),
      asset('e11795be-deb9-43ff-870f-f07a5014c620.manifest.json', 100),
      asset('../release/assets/main.js', 10),
      asset('..\\release\\assets\\main.js', 10)
    ], true);
    expect([...sizes]).toEqual([['main', 10], ['main.css', 5]]);
    expect([...shared]).toEqual([]);
  });

  it('keeps chunks apart whose own names look like a hash', () => {
    const chunk = (part: string, hash: string): IAsset => asset(`chunk.part_${part}_${hash}.js`, 185, { contenthash: hash });
    const { sizes } = readSizes([
      chunk('0123456789abcdef0123', '50f38fbfed741e6a86fa'),
      chunk('fedcba98765432100000', '0fe466b97a93d5a30513')
    ], true);
    expect([...sizes]).toEqual([['chunk.part_0123456789abcdef0123', 185], ['chunk.part_fedcba98765432100000', 185]]);
  });

  it('names the files that still have the same name, and counts them all', () => {
    const files = ['main_aa11.js', 'main_bb22.js'];
    const { sizes, shared } = readSizes([
      asset(files[0], 10, { contenthash: 'aa11' }),
      asset(files[1], 7, { contenthash: 'bb22' }),
      asset('other.js', 1)
    ], true);
    expect([...sizes]).toEqual([['main', 17], ['other', 1]]);
    expect([...shared]).toEqual([['main', files]]);
  });
});
