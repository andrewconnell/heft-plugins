import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseJson } from './resolver';

interface Config {
  extends: string;
  globals: Record<string, unknown>;
  resolver: string;
  transform: Record<string, string>;
  transformIgnorePatterns: string[];
  moduleNameMapper: Record<string, string | string[]>;
  setupFilesAfterEnv?: string[];
}

const read = (path: string): Config => parseJson(readFileSync(join(__dirname, path), 'utf8')) as Config;
const base = read('base.json');
const react = read('react.json');

/** Where Jest finds a module: the first pattern wins. */
function mapped(request: string): string[] | undefined {
  for (const [pattern, to] of Object.entries(base.moduleNameMapper)) {
    const match = new RegExp(pattern).exec(request);
    if (match) return [to].flat().map((path) => path.replace(/\$(\d)/g, (_, index) => match[Number(index)]!));
  }
  return undefined;
}

describe('the config', () => {
  it('names only files that are in the package', () => {
    const files = (config: Config): string[] =>
      [config.resolver, ...Object.values(config.transform ?? {}), ...Object.values(config.moduleNameMapper ?? {}).flat(), ...(config.setupFilesAfterEnv ?? [])]
        .filter((path) => path?.startsWith('<configDir>'))
        .map((path) => path.replace('<configDir>/', ''));
    expect(files(base).length).toBeGreaterThan(5);
    for (const file of files(base)) expect([file, existsSync(join(__dirname, file))]).toEqual([file, true]);
    expect(files(react)).toEqual(['reactSetup.js']);
    expect(existsSync(join(__dirname, 'reactSetup.js'))).toBe(true);
    expect(react.extends).toBe('./base.json');
  });

  it('sets the constants that webpack sets in a build', () => {
    expect(base.globals).toEqual({ DEBUG: false, DEPRECATED_UNIT_TEST: true });
  });

  it('does not need Testing Library without react.json', () => {
    expect(JSON.stringify(base)).not.toContain('testing-library');
    expect(base.setupFilesAfterEnv).toBeUndefined();
  });

  it('mocks each package that Microsoft does not publish', () => {
    expect(mapped('@msinternal/sp-telemetry')).toEqual(['<configDir>/mocks/sp-telemetry.js']);
    expect(mapped('@msinternal/odsp-core-bundle')).toEqual(['<configDir>/mocks/odsp-core-bundle.js']);
    expect(mapped('@msinternal/odsp-core-bundle/lib/index')).toEqual(['<configDir>/mocks/odsp-core-bundle.js']);
    expect(mapped('@msinternal/ecs-flight')).toEqual(['<configDir>/mocks/inert.js']);
    expect(mapped('@msinternal/sp-appbar-ngsp/lib/utils/VisualRefreshUtilities')).toEqual(['<configDir>/mocks/inert.js']);
    expect(mapped('@msinternal/sp-safehtml')).toEqual(['<configDir>/mocks/unpublished.js']);
    expect(mapped('@ms/something-new')).toEqual(['<configDir>/mocks/unpublished.js']);
    expect(mapped('@ms/office-ui-fabric-react-bundle')).toEqual(['@fluentui/react']);
  });

  it('leaves the published SPFx modules alone, and loads the CommonJS files of a deep import', () => {
    for (const name of ['@microsoft/sp-core-library', '@microsoft/sp-webpart-base/dist/test-api', '@microsoft/teams-js/lib/a', 'react']) {
      expect(mapped(name)).toBeUndefined();
    }
    expect(mapped('@microsoft/sp-property-pane/lib/a/B')?.[0]).toBe('@microsoft/sp-property-pane/lib-commonjs/a/B');
  });

  it('transforms strings, and no other output of the build', () => {
    const [strings] = Object.keys(base.transform);
    const ignored = (path: string): boolean => base.transformIgnorePatterns.some((pattern) => new RegExp(pattern).test(path));
    for (const path of ['/p/lib-commonjs/webparts/a/loc/en-us.js', '/p/lib-commonjs/loc/en-us.js', 'C:\\p\\lib-commonjs\\a\\loc\\en-us.js']) {
      expect([path, new RegExp(strings!).test(path), ignored(path)]).toEqual([path, true, false]);
    }
    for (const path of ['/p/lib-commonjs/webparts/a/A.js', '/p/lib-commonjs/loc/deep/A.js', '/p/lib-commonjs/block/A.js']) {
      expect([path, ignored(path)]).toEqual([path, true]);
    }
  });
});
