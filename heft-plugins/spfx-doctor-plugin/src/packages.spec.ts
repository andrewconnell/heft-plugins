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

describe('checkPackages', () => {
  it('has no findings when everything fits', async () => {
    const node = { node: '>=18.17.1 <19.0.0 || >=22.14.0 < 23.0.0' };
    const findings = await check(
      { dependencies: { [WEB_PART]: '1.22.2', react: '17.0.1' }, devDependencies: { [RIG]: '1.22.2' } },
      {
        [WEB_PART]: { version: '1.22.2', dependencies: { react: '17.0.1' }, peerDependencies: { '@types/react': '<18' }, engines: node },
        [RIG]: { version: '1.22.2' },
        react: { version: '17.0.1' },
        '@types/react': { version: '17.0.45' }
      }
    );
    expect(findings).toEqual([]);
  });

  it('names the SPFx packages whose version is not that of the others', async () => {
    const names = [WEB_PART, RIG, '@microsoft/sp-http', '@microsoft/decorators', '@microsoft/eslint-config-spfx'];
    const findings = await check(
      { dependencies: Object.fromEntries(names.map((name) => [name, '1.24.2'])) },
      Object.fromEntries(names.map((name) => [name, { version: name === '@microsoft/sp-http' ? '1.23.0' : '1.24.2' }]))
    );
    expect(findings).toEqual([expect.objectContaining({ id: 'spfx-version-mismatch' })]);
    expect(findings[0]!.problem).toContain('1.24.2 (4 of 5 packages), 1.23.0 (@microsoft/sp-http)');
  });

  it('leaves out packages of Microsoft that have their own versions, and ones that are not installed', async () => {
    const findings = await check(
      { dependencies: { [WEB_PART]: '1.24.2', '@microsoft/teams-js': '2.0.0', '@microsoft/sp-http': '1.23.0' } },
      { [WEB_PART]: { version: '1.24.2' }, '@microsoft/teams-js': { version: '2.0.0' } }
    );
    expect(findings).toEqual([]);
  });

  it('reports a React that the installed SPFx does not accept, once', async () => {
    const findings = await check(
      { dependencies: { [WEB_PART]: '1.22.2', '@microsoft/sp-core-library': '1.22.2', '@microsoft/sp-loader': '1.22.2', react: '18.3.1' } },
      {
        [WEB_PART]: { version: '1.22.2', dependencies: { react: '17.0.1', tslib: '2.3.1' } },
        '@microsoft/sp-loader': { version: '1.22.2', dependencies: { react: '17.0.1' } },
        '@microsoft/sp-core-library': { version: '1.22.2', peerDependencies: { react: '>=16.13.1 <18.0.0' } },
        react: { version: '18.3.1' },
        // Not at runtime in the page, so it can be another version.
        tslib: { version: '2.9.1' }
      }
    );
    expect(findings).toEqual([expect.objectContaining({ id: 'unsupported-package-version' })]);
    expect(findings[0]!.problem).toBe(
      'react 18.3.1 is installed, and the SPFx packages need ">=16.13.1 <18.0.0" (@microsoft/sp-core-library 1.22.2) and "17.0.1" (@microsoft/sp-loader 1.22.2)'
    );
  });

  it('accepts a project without React', async () => {
    const findings = await check(
      { dependencies: { [WEB_PART]: '1.24.2' } },
      { [WEB_PART]: { version: '1.24.2', peerDependencies: { react: '>=17.0.1 <19.0.0' } } }
    );
    expect(findings).toEqual([]);
  });

  it('reports a Node.js that the installed SPFx does not accept', async () => {
    const installed = { [WEB_PART]: { version: '1.22.2', engines: { node: '>=22.14.0 < 23.0.0' } } };
    const findings = await check({ dependencies: { [WEB_PART]: '1.22.2' } }, installed, '24.15.0');
    expect(findings).toEqual([expect.objectContaining({ id: 'unsupported-node-version' })]);
    expect(findings[0]!.problem).toContain('Node.js 24.15.0, and @microsoft/sp-webpart-base 1.22.2 needs ">=22.14.0 < 23.0.0"');
  });
});
