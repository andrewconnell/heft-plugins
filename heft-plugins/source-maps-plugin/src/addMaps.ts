import JSZip from 'jszip';
import { commentOf, setComment, urlOf } from './comment.js';

// Where SPFx puts the bundles in a .sppkg file, which is a zip file in the
// Open Packaging Conventions format. Every file in it needs a relationship,
// and a content type for its extension.
const ASSETS: string = 'ClientSideAssets/';
const RELATIONSHIPS: string = '_rels/ClientSideAssets.xml.rels';
const CONTENT_TYPES: string = '[Content_Types].xml';
const ASSET_TYPE: string = 'http://schemas.microsoft.com/sharepoint/2012/app/relationships/clientsideasset';

export interface IPackageWithMaps {
  data: Buffer;
  /** The maps that were added, by file name. */
  added: string[];
  /** The bundles that have no map. */
  without: string[];
}

const escapeXml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function append(xml: string, end: string, part: string): string {
  const at = xml.lastIndexOf(end);
  if (at < 0) throw new Error(`the package has no ${end} where SPFx writes it`);
  return xml.slice(0, at) + part + xml.slice(at);
}

/**
 * Adds a map for each bundle in a package that SPFx wrote. A bundle that does
 * not say where its map is gets a comment that points to the added one.
 */
export async function addMaps(
  data: Buffer,
  readMap: (bundle: string) => Promise<Buffer | undefined>
): Promise<IPackageWithMaps> {
  const zip = await JSZip.loadAsync(data);
  const read = async (file: string): Promise<string> => {
    const entry = zip.file(file);
    if (!entry) throw new Error(`the package has no ${file}`);
    return entry.async('string');
  };

  const added: string[] = [];
  const without: string[] = [];
  const bundles = Object.values(zip.files).filter(
    ({ name, dir }) => !dir && name.startsWith(ASSETS) && /\.(?:[cm]?js|css)$/.test(name)
  );
  for (const { name } of bundles) {
    const bundle = name.slice(ASSETS.length);
    const map = await readMap(bundle);
    if (!map) {
      without.push(bundle);
      continue;
    }
    zip.file(`${name}.map`, map, { createFolders: false });
    const text = await read(name);
    if (commentOf(name, text) === undefined) {
      zip.file(name, setComment(name, text, `${urlOf(bundle.split('/').pop()!)}.map`), { createFolders: false });
    }
    added.push(`${bundle}.map`);
  }
  if (added.length === 0) return { data, added, without };

  // SPFx numbers the relationships of the whole package: r0, r1, …
  let next = 0;
  for (const { name } of Object.values(zip.files).filter((entry) => entry.name.endsWith('.rels'))) {
    for (const [, id] of (await read(name)).matchAll(/\bId="r(\d+)"/g)) next = Math.max(next, Number(id) + 1);
  }
  const relationships = added.map(
    (map) => `<Relationship Type="${ASSET_TYPE}" Target="/${ASSETS}${escapeXml(map)}" Id="r${next++}"></Relationship>`
  );
  zip.file(RELATIONSHIPS, append(await read(RELATIONSHIPS), '</Relationships>', relationships.join('')));

  // SPFx uses this type too for each extension that it does not know. A
  // project can set another one in config/package-solution.json.
  const types = await read(CONTENT_TYPES);
  if (!/\bExtension="map"/i.test(types)) {
    const type = '<Default Extension="map" ContentType="application/octet-stream"></Default>';
    zip.file(CONTENT_TYPES, append(types, '</Types>', type));
  }

  // The settings that SPFx packs with.
  const result = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  return { data: result, added, without };
}
