import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import StylelintPlugin, { type IStylelintPluginOptions } from './StylelintPlugin.js';

const HEX = JSON.stringify({ rules: { 'color-no-invalid-hex': true } });
const HEX_WARNING = JSON.stringify({ rules: { 'color-no-invalid-hex': [true, { severity: 'warning' }] } });
const BAD = 'a { color: #ggg; }\n';
const GOOD = 'a { color: #fff; }\n';

/** One build. Copies the messages out, because the project is deleted. */
async function build(
  options: IStylelintPluginOptions | undefined,
  files: Record<string, string>
): Promise<Pick<IFakeHeft, 'errors' | 'warnings' | 'lines'>> {
  let result: Pick<IFakeHeft, 'errors' | 'warnings' | 'lines'> | undefined;
  await withFakeHeft(new StylelintPlugin(), options, files, async (heft) => {
    await heft.run();
    result = { errors: [...heft.errors], warnings: [...heft.warnings], lines: [...heft.lines] };
  });
  return result!;
}

describe('StylelintPlugin', () => {
  it('passes a clean file', async () => {
    const { errors, warnings, lines } = await build({}, { '.stylelintrc': HEX, 'src/a.scss': GOOD });
    expect([errors, warnings]).toEqual([[], []]);
    expect(lines.join('\n')).toMatch(/Stylelint 18\.\d+\.\d+: checked 1 file with \.stylelintrc/);
  });

  it('fails on an error, and names the file, line and rule', async () => {
    const { errors } = await build({}, { '.stylelintrc': HEX, 'src/a.scss': BAD });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^src\/a\.scss:1:\d+ - .*\(color-no-invalid-hex\)$/);
  });

  it('fails on a file that cannot be parsed', async () => {
    const { errors } = await build({}, { '.stylelintrc': HEX, 'src/a.scss': 'a {' });
    expect(errors[0]).toMatch(/^src\/a\.scss:1:\d+ - .*CssSyntaxError/);
  });

  it.each(['.a)b', '.a[=x]'])('fails once on the selector %s, which cannot be parsed', async (selector) => {
    const scss = `${selector} { color: red; }\n`;
    const { errors } = await build({}, { 'src/a.scss': scss });
    expect(errors.filter((error) => error.includes('Cannot parse selector'))).toHaveLength(1);
    expect(errors[0]).toMatch(/^src\/a\.scss:1:\d+ - /);
  });

  it('fails on a rule that is set up wrong, once for all files', async () => {
    const config = JSON.stringify({ rules: { 'color-hex-length': 'medium' } });
    const { errors } = await build({}, { '.stylelintrc': config, 'src/a.scss': GOOD, 'src/b.scss': GOOD });
    expect(errors).toEqual([expect.stringContaining('color-hex-length')]);
  });

  describe('failOn', () => {
    it('by default lets a warning pass', async () => {
      const { errors, warnings } = await build({}, { '.stylelintrc': HEX_WARNING, 'src/a.scss': BAD });
      expect(errors).toEqual([]);
      expect(warnings).toHaveLength(1);
    });

    it('"warning" fails on a warning', async () => {
      const { errors } = await build({ failOn: 'warning' }, { '.stylelintrc': HEX_WARNING, 'src/a.scss': BAD });
      expect(errors).toHaveLength(1);
    });

    it('"never" reports an error as a warning', async () => {
      const { errors, warnings } = await build({ failOn: 'never' }, { '.stylelintrc': HEX, 'src/a.scss': BAD });
      expect(errors).toEqual([]);
      expect(warnings).toHaveLength(1);
    });
  });

  describe('files', () => {
    it('checks only the files it is given', async () => {
      const files = { '.stylelintrc': HEX, 'src/a.scss': BAD, 'styles/b.scss': BAD, 'styles/skip/c.scss': BAD };
      const { errors } = await build({ files: ['styles/**/*.scss', '!styles/skip/**'] }, files);
      expect(errors).toEqual([expect.stringMatching(/^styles\/b\.scss:/)]);
    });

    it('passes and says so when nothing matches', async () => {
      const { errors, lines } = await build({}, { '.stylelintrc': HEX });
      expect(errors).toEqual([]);
      expect(lines).toEqual(['No files match "src/**/*.scss". Nothing to check.']);
    });

    it('respects .stylelintignore', async () => {
      const files = { '.stylelintrc': HEX, '.stylelintignore': 'src/a.scss\n', 'src/a.scss': BAD };
      const { errors, lines } = await build({}, files);
      expect(errors).toEqual([]);
      expect(lines.join('\n')).toContain('checked 0 files');
    });
  });

  describe('configuration', () => {
    it('uses the bundled config when the project has none, and says so', async () => {
      const { errors, lines } = await build({}, { 'package.json': '{}', 'src/a.scss': 'a {\n  color: #ggg;\n}\n' });
      expect(lines.join('\n')).toContain('the bundled config, because the project has no Stylelint config');
      expect(errors).toEqual([expect.stringContaining('color-no-invalid-hex')]);
    });

    it('bundles a config that accepts what the SPFx generator writes', async () => {
      // every pattern that breaks stylelint-config-standard-scss in the
      // stylesheets of the SPFx 1.22 and 1.24 generators
      const scss = [
        "@import '~@fluentui/react/dist/sass/References.scss';",
        '',
        '.helloWorld {',
        '  color: "[theme:bodyText, default: #323130]";',
        '  color: var(--bodyText);',
        '  background-color: #ffffff;',
        '  word-break: break-word;',
        '  &.teams {',
        '    font-family: $ms-font-family-fallbacks;',
        '  }',
        '}',
        ''
      ].join('\n');
      const { errors, warnings } = await build({}, { 'src/a.module.scss': scss });
      expect([errors, warnings]).toEqual([[], []]);
    });

    it.each([
      ['stylelint.config.mjs', `export default ${HEX};`],
      ['.stylelintrc.json', HEX],
      ['.config/stylelintrc.json', HEX],
      ['package.json', `{ "stylelint": ${HEX} }`]
    ])('finds the project config in %s', async (name, text) => {
      const { errors, lines } = await build({}, { [name]: text, 'src/a.scss': 'a{color:#ggg}' });
      expect(errors).toHaveLength(1);
      expect(lines.join('\n')).toContain(`with ${name}`);
    });

    it('reads configFile, and what it extends from its own folder', async () => {
      const files = {
        '.stylelintrc': '{ "rules": {} }',
        'config/lint.json': '{ "extends": "./base.json" }',
        'config/base.json': HEX,
        'src/a.scss': BAD
      };
      expect((await build({ configFile: 'config/lint.json' }, files)).errors).toHaveLength(1);
    });

    it('fails when configFile does not exist, and names the option', async () => {
      await expect(build({ configFile: 'nope.json' }, { 'src/a.scss': GOOD })).rejects.toThrow(
        /"configFile".*nope\.json/
      );
    });

    it('fails when configFile is a folder, and names the option', async () => {
      await expect(build({ configFile: 'src' }, { 'src/a.scss': GOOD })).rejects.toThrow(/"configFile".*src/);
    });

    it('fails when the config is broken, and names the file', async () => {
      await expect(build({}, { '.stylelintrc': '{ "rules": ', 'src/a.scss': GOOD })).rejects.toThrow(/\.stylelintrc/);
    });

    it('names a package that the config needs and the project does not have', async () => {
      const files = { '.stylelintrc': '{ "extends": "stylelint-config-nope" }', 'src/a.scss': GOOD };
      await expect(build({}, files)).rejects.toThrow('Could not find "stylelint-config-nope"');
    });

    it('reads the folders in a config from the project', async () => {
      const config = JSON.stringify({
        rules: { 'color-no-invalid-hex': true },
        ignoreFiles: ['src/legacy/**'],
        overrides: [{ files: ['src/strict/**'], rules: { 'color-named': 'never' } }]
      });
      const files = {
        '.stylelintrc': config,
        'src/legacy/a.scss': BAD,
        'src/strict/b.scss': 'a { color: red; }\n',
        'src/c.scss': 'a { color: red; }\n'
      };
      const { errors, lines } = await build({}, files);
      expect(errors).toEqual([expect.stringMatching(/^src\/strict\/b\.scss:.*color-named/)]);
      expect(lines.join('\n')).toContain('checked 2 files');
    });
  });

  it('in watch mode, follows changes to files and to the config', async () => {
    await withFakeHeft(new StylelintPlugin(), {}, { '.stylelintrc': HEX, 'src/a.scss': BAD }, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      // nothing changed, so the last result still stands
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      expect(heft.lines).toEqual([]);
      heft.write('.stylelintrc', HEX_WARNING);
      await heft.runIncremental();
      expect([heft.errors.length, heft.warnings.length]).toEqual([0, 1]);
      heft.write('src/a.scss', GOOD);
      await heft.runIncremental();
      expect([heft.errors, heft.warnings]).toEqual([[], []]);
      heft.remove('src/a.scss');
      await heft.runIncremental();
      expect(heft.lines[0]).toContain('No files match');
    });
  });

  it('in watch mode, reports a broken config, and recovers', async () => {
    await withFakeHeft(new StylelintPlugin(), {}, { '.stylelintrc': HEX, 'src/a.scss': GOOD }, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      heft.write('.stylelintrc', '{ "rules": ');
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('.stylelintrc')]);
      // still broken, so still failing
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      heft.write('.stylelintrc', HEX);
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
    });
  });

  it('in watch mode, still finds a problem after a round that failed', async () => {
    await withFakeHeft(new StylelintPlugin(), {}, { '.stylelintrc': HEX, 'src/a.scss': GOOD }, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      heft.write('src/a.scss', BAD);
      heft.afterGlob = () => {
        throw new Error('no access');
      };
      await heft.runIncremental();
      expect(heft.errors).toEqual(['no access']);
      heft.afterGlob = undefined;
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringMatching(/^src\/a\.scss:1:?/)]);
    });
  });
});
