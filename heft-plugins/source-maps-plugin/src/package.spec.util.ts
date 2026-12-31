import JSZip from 'jszip';

const XML = '<?xml version="1.0" encoding="utf-8"?>';
const TYPE = 'http://schemas.microsoft.com/sharepoint/2012/app/relationships';

/** A package with the parts of one that SPFx writes, and these assets. */
export async function createPackage(assets: Record<string, string>, extraType: string = ''): Promise<Buffer> {
  const zip = new JSZip();
  const rels = (items: string[]): string =>
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join('')}</Relationships>`;
  const names = Object.keys(assets);
  const types = ['xml', 'rels', 'js', 'png', 'txt'].map(
    (extension) => `<Default Extension="${extension}" ContentType="application/octet-stream"></Default>`
  );
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${types.join('')}${extraType}</Types>`
  );
  zip.file('AppManifest.xml', `${XML}<App></App>`);
  zip.file('ClientSideAssets.xml', `${XML}<Feature></Feature>`);
  zip.file('_rels/.rels', rels([`<Relationship Type="${TYPE}/package-manifest" Target="/AppManifest.xml" Id="r0"></Relationship>`]));
  zip.file(
    '_rels/AppManifest.xml.rels',
    rels([`<Relationship Type="${TYPE}/manifest-clientsideasset" Target="/ClientSideAssets.xml" Id="r${names.length + 1}"></Relationship>`])
  );
  zip.file(
    '_rels/ClientSideAssets.xml.rels',
    rels(names.map((name, i) => `<Relationship Type="${TYPE}/clientsideasset" Target="/ClientSideAssets/${name}" Id="r${i + 1}"></Relationship>`))
  );
  for (const [name, text] of Object.entries(assets)) zip.file(`ClientSideAssets/${name}`, text);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** The files of a package, by name. */
export async function readPackage(data: Buffer): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(data, { checkCRC32: true });
  const files = Object.values(zip.files).filter(({ dir }) => !dir);
  return Object.fromEntries(await Promise.all(files.map(async (file) => [file.name, await file.async('string')])));
}

/** What is wrong with a package in the Open Packaging Conventions format. */
export function checkPackage(files: Record<string, string>): string[] {
  const problems: string[] = [];
  const names = Object.keys(files);
  const extensions = [...files['[Content_Types].xml']!.matchAll(/Extension="([^"]+)"/g)].map(([, extension]) => extension);
  if (new Set(extensions).size < extensions.length) problems.push('an extension has two content types');
  const targets = new Set<string>();
  const ids: string[] = [];
  for (const name of names.filter((file) => file.endsWith('.rels'))) {
    for (const [, target, id] of files[name]!.matchAll(/Target="\/([^"]+)" Id="([^"]+)"/g)) {
      targets.add(target!.replaceAll('&amp;', '&'));
      ids.push(id!);
    }
  }
  if (new Set(ids).size < ids.length) problems.push('two relationships have the same ID');
  for (const target of targets) if (!names.includes(target)) problems.push(`${target} is missing`);
  for (const name of names.filter((file) => file !== '[Content_Types].xml')) {
    if (!extensions.includes(name.split('.').pop()!)) problems.push(`${name} has no content type`);
    if (!name.endsWith('.rels') && !targets.has(name)) problems.push(`${name} has no relationship`);
  }
  return problems;
}
