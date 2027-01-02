import { findPlugin, readCatalog } from './catalog.js';

describe('the catalog', () => {
  const catalog = readCatalog();

  it('has the plugins of this repo', () => {
    expect(Object.keys(catalog)).toEqual(expect.arrayContaining(['stylelint', 'build-metrics', 'webpack-plugins']));
    expect(catalog.stylelint).toMatchObject({
      package: '@andrewconnell/heft-stylelint-plugin',
      homepage: 'https://heftplugins.andrewconnell.com/plugins/stylelint/',
    });
  });

  it.each(['stylelint', 'stylelint-plugin', 'heft-stylelint-plugin', '@andrewconnell/heft-stylelint-plugin'])('finds a plugin as %s', (name) => {
    expect(findPlugin(catalog, name)).toMatchObject({ name: 'stylelint', package: '@andrewconnell/heft-stylelint-plugin' });
  });

  it('finds a plugin whose own name ends in "plugins"', () => {
    expect(findPlugin(catalog, 'webpack-plugins')?.package).toBe('@andrewconnell/heft-webpack-plugins-plugin');
    expect(findPlugin(catalog, '@andrewconnell/heft-webpack-plugins-plugin')?.name).toBe('webpack-plugins');
  });

  it('finds nothing for a name that is not a plugin, or that every object has', () => {
    expect(findPlugin(catalog, 'nope')).toBeUndefined();
    expect(findPlugin(catalog, 'constructor')).toBeUndefined();
    expect(findPlugin(catalog, 'jest-config-spfx')).toBeUndefined();
  });
});
