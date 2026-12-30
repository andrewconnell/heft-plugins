import type { IFinding } from './findings.js';
import SpfxDoctorPlugin from './SpfxDoctorPlugin.js';
import { withFakeHeft } from './fakeHeft.spec.util.js';
import { checkPackages } from './packages.js';

type Json = Record<string, unknown>;

/** Checks a project that has these packages installed, by folder. */
async function check(packageJson: Json, installed: Record<string, Json>, nodeVersion: string = '22.24.0'): Promise<IFinding[]> {
  const files = Object.fromEntries(
    Object.entries(installed).map(([name, json]) => [`node_modules/${name}/package.json`, JSON.stringify(json)])
  );
  let findings: IFinding[] = [];
  await withFakeHeft(new SpfxDoctorPlugin(), {}, { ...files, 'package.json': JSON.stringify(packageJson) }, async ({ root }) => {
    findings = await checkPackages(root, nodeVersion);
  });
  return findings;
}

const RIG = '@microsoft/spfx-web-build-rig';
const WEB_PART = '@microsoft/sp-webpart-base';
/** The package.json of a package that Microsoft releases with SPFx. */
const spfx = (version: string, more: Json = {}): Json => ({ version, license: 'https://aka.ms/spfx/license', ...more });

describe('checkPackages', () => {
  it('has no findings when everything fits', async () => {
    const node = { node: '>=18.17.1 <19.0.0 || >=22.14.0 < 23.0.0' };
    const findings = await check(
      { dependencies: { [WEB_PART]: '1.22.2', react: '17.0.1' }, devDependencies: { [RIG]: '1.22.2' } },
      {
        [WEB_PART]: spfx('1.22.2', { dependencies: { react: '17.0.1' }, peerDependencies: { '@types/react': '<18' }, engines: node }),
        [RIG]: spfx('1.22.2'),
        react: { version: '17.0.1' },
        '@types/react': { version: '17.0.45' }
      }
    );
    expect(findings).toEqual([]);
  });

  const RELEASED_TOGETHER = [
    RIG,
    ...['spfx-heft-plugins', 'sp-core-library', 'sp-http', 'sp-lodash-subset', 'sp-office-ui-fabric-core'].map((name) => `@microsoft/${name}`),
    ...['decorators', 'eslint-config-spfx', 'eslint-plugin-spfx'].map((name) => `@microsoft/${name}`)
  ];
  const RELEASE = Object.fromEntries(RELEASED_TOGETHER.map((name) => [name, spfx('1.24.2')]));
  const using = (installed: Record<string, Json>): Json => ({
    dependencies: Object.fromEntries(Object.keys(installed).map((name) => [name, '*']))
  });

  it.each(RELEASED_TOGETHER)('reports %s when its version is not that of the others', async (name) => {
    const installed = { ...RELEASE, [name]: spfx('1.23.0') };
    const findings = await check(using(installed), installed);
    expect(findings).toEqual([expect.objectContaining({ id: 'spfx-version-mismatch' })]);
    expect(findings[0]!.problem).toContain(`1.24.2 (8 of 9 packages), 1.23.0 (${name})`);
  });

  // The licenses, dependencies and versions are those of the real packages.
  it.each([
    ['spfx-cli', { version: '0.1.0-pre.5', license: 'MIT', dependencies: { '@microsoft/spfx-template-api': '0.1.0-pre.5' } }],
    ['spfx-template-api', { version: '0.1.0-pre.5', license: 'MIT', dependencies: { '@microsoft/spfx-heft-plugins': '1.24.2' } }],
    ['sp-polyfills', { version: '1.15.2', license: 'SEE LICENSE IN "EULA" FOLDER' }],
    ['sp-client-preview', { version: '1.9.1', license: 'SEE LICENSE IN "EULA" FOLDER' }]
  ])('leaves out %s, which has its own versions', async (name, json) => {
    const installed = { ...RELEASE, [`@microsoft/${name}`]: json };
    expect(await check(using(installed), installed)).toEqual([]);
  });

  it('leaves out packages of Microsoft that have their own versions, and ones that are not installed', async () => {
    const findings = await check(
      { dependencies: { [WEB_PART]: '1.24.2', '@microsoft/teams-js': '2.0.0', '@microsoft/sp-http': '1.23.0' } },
      { [WEB_PART]: spfx('1.24.2'), '@microsoft/teams-js': { version: '2.0.0' } }
    );
    expect(findings).toEqual([]);
  });

  it('reports a React that the installed SPFx does not accept, once', async () => {
    const findings = await check(
      { dependencies: { [WEB_PART]: '1.22.2', '@microsoft/sp-core-library': '1.22.2', '@microsoft/sp-loader': '1.22.2', react: '18.3.1' } },
      {
        [WEB_PART]: spfx('1.22.2', { dependencies: { react: '17.0.1', tslib: '2.3.1' } }),
        '@microsoft/sp-loader': spfx('1.22.2', { dependencies: { react: '17.0.1' } }),
        '@microsoft/sp-core-library': spfx('1.22.2', { peerDependencies: { react: '>=16.13.1 <18.0.0' } }),
        react: { version: '18.3.1' },
        // Not at runtime in the page, so it can be another version.
        tslib: { version: '2.9.1' }
      }
    );
    expect(findings).toEqual([expect.objectContaining({ id: 'unsupported-package-version' })]);
    expect(findings[0]!.fix).toContain('https://learn.microsoft.com/sharepoint/dev/spfx/compatibility');
    expect(findings[0]!.problem).toBe(
      'react 18.3.1 is installed, and the SPFx packages need ">=16.13.1 <18.0.0" (@microsoft/sp-core-library 1.22.2) and "17.0.1" (@microsoft/sp-loader 1.22.2)'
    );
  });

  it('accepts a project without React', async () => {
    const findings = await check(
      { dependencies: { [WEB_PART]: '1.24.2' } },
      { [WEB_PART]: spfx('1.24.2', { peerDependencies: { react: '>=17.0.1 <19.0.0' } }) }
    );
    expect(findings).toEqual([]);
  });

  // npm puts a React there for other packages, and SPFx has its own inside.
  it('leaves out a React that is installed, but not in package.json', async () => {
    const findings = await check(
      { dependencies: { [WEB_PART]: '1.22.2' } },
      { [WEB_PART]: spfx('1.22.2', { dependencies: { react: '17.0.1' } }), react: { version: '17.0.2' } }
    );
    expect(findings).toEqual([]);
  });

  it('reports a Node.js that the installed SPFx does not accept', async () => {
    const installed = { [WEB_PART]: spfx('1.22.2', { engines: { node: '>=22.14.0 < 23.0.0' } }) };
    const findings = await check({ dependencies: { [WEB_PART]: '1.22.2' } }, installed, '24.15.0');
    expect(findings).toEqual([expect.objectContaining({ id: 'unsupported-node-version' })]);
    expect(findings[0]!.problem).toContain('Node.js 24.15.0, and @microsoft/sp-webpart-base 1.22.2 needs ">=22.14.0 < 23.0.0"');
  });
});
