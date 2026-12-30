import { addMaps } from './addMaps.js';
import { checkPackage, createPackage, readPackage } from './package.spec.util.js';

const mapsOf =
  (maps: Record<string, string>) =>
  async (bundle: string): Promise<Buffer | undefined> =>
    maps[bundle] === undefined ? undefined : Buffer.from(maps[bundle]);

describe('addMaps', () => {
  it('adds a map as a full part of the package, and points the bundle to it', async () => {
    const before = await createPackage({ 'a_1.js': 'a();', 'strings_en-us_2.js': 's();', 'logo.png': 'png' });
    expect(checkPackage(await readPackage(before))).toEqual([]);

    const { data, added, without } = await addMaps(before, mapsOf({ 'a_1.js': '{"version":3}' }));
    const files = await readPackage(data);
    expect(checkPackage(files)).toEqual([]);
    expect(added).toEqual(['a_1.js.map']);
    expect(without).toEqual(['strings_en-us_2.js']);
    expect(files['ClientSideAssets/a_1.js.map']).toBe('{"version":3}');
    expect(files['ClientSideAssets/a_1.js']).toBe('a();\n//# sourceMappingURL=a_1.js.map');
    expect(files['ClientSideAssets/strings_en-us_2.js']).toBe('s();');
    // r4 is in another file of the package
    expect(files['_rels/ClientSideAssets.xml.rels']).toContain(
      '<Relationship Type="http://schemas.microsoft.com/sharepoint/2012/app/relationships/clientsideasset" ' +
        'Target="/ClientSideAssets/a_1.js.map" Id="r5"></Relationship></Relationships>'
    );
    expect(files['[Content_Types].xml']).toContain(
      '<Default Extension="map" ContentType="application/octet-stream"></Default></Types>'
    );
  });

  it('keeps an address that the bundle has', async () => {
    const code = 'a();\n//# sourceMappingURL=https://maps.example.com/a.js.map';
    const { data } = await addMaps(await createPackage({ 'a.js': code }), mapsOf({ 'a.js': '{}' }));
    expect((await readPackage(data))['ClientSideAssets/a.js']).toBe(code);
  });

  it('handles folders, and names with a space', async () => {
    const before = await createPackage({ 'chunks/one two.js': 'a();' });
    const { data } = await addMaps(before, mapsOf({ 'chunks/one two.js': '{}' }));
    const after = await readPackage(data);
    expect(checkPackage(after)).toEqual([]);
    expect(after['ClientSideAssets/chunks/one two.js']).toMatch(/sourceMappingURL=one%20two\.js\.map$/);
    expect(after['ClientSideAssets/chunks/one two.js.map']).toBe('{}');
  });

  it('escapes names in the XML', async () => {
    const { data } = await addMaps(await createPackage({ 'r&d.js': 'b();' }), mapsOf({ 'r&d.js': '{}' }));
    expect((await readPackage(data))['_rels/ClientSideAssets.xml.rels']).toContain('Target="/ClientSideAssets/r&amp;d.js.map"');
  });

  it('keeps the content type that the project set', async () => {
    const type = '<Default Extension="map" ContentType="application/json"></Default>';
    const { data } = await addMaps(await createPackage({ 'a.js': 'a();' }, type), mapsOf({ 'a.js': '{}' }));
    const files = await readPackage(data);
    expect(checkPackage(files)).toEqual([]);
    expect(files['[Content_Types].xml']).toContain(type);
  });

  it('changes nothing when there is no map', async () => {
    const before = await createPackage({ 'a.js': 'a();' });
    expect(await addMaps(before, mapsOf({}))).toEqual({ data: before, added: [], without: ['a.js'] });
  });

  it('fails on a file that is not a package', async () => {
    await expect(addMaps(Buffer.from('text'), mapsOf({}))).rejects.toThrow();
  });
});
