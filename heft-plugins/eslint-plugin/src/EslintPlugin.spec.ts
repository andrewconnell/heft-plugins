import { getEventListeners } from 'node:events';
import { existsSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type IFakeHeft, withFakeHeft } from './fakeHeft.spec.util.js';
import EslintPlugin, { type IEslintPluginOptions } from './EslintPlugin.js';

// Every test runs a real ESLint, which the project has in node_modules.

const PACKAGES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../node_modules');

const FLAT = { 'eslint.config.js': `module.exports = [{ rules: { eqeqeq: 'error', 'no-var': 'warn' } }];` };
const OLD = { '.eslintrc.js': `module.exports = { root: true, parserOptions: { ecmaVersion: 2020, sourceType: 'module' }, rules: { eqeqeq: 2, 'no-var': 1 } };` };
const ERROR = 'export const same = (a, b) =>\n  a == b;\n';
const ERROR_MESSAGE = `src/a.js:2:5 - Expected '===' and instead saw '=='. (eqeqeq)`;
const WARNING = 'var a = 1;\n';
const WARNING_MESSAGE = 'src/a.js:1:1 - Unexpected var, use let or const instead. (no-var)';

interface ISetup {
  /** The package in this folder that the project has as `eslint`. */
  eslint?: string;
  production?: boolean;
  taskName?: string;
}

/** Runs `use` in a project that has ESLint, and the TypeScript parser. */
async function withProject(
  options: IEslintPluginOptions | undefined,
  files: Record<string, string>,
  use: (heft: IFakeHeft) => Promise<void>,
  { eslint = 'eslint', production = false, taskName = 'lint' }: ISetup = {}
): Promise<void> {
  const install = async (heft: IFakeHeft): Promise<void> => {
    mkdirSync(path.join(heft.root, 'node_modules/@typescript-eslint'), { recursive: true });
    const packages = { eslint, '@typescript-eslint/parser': '@typescript-eslint/parser', '@typescript-eslint/eslint-plugin': '@typescript-eslint/eslint-plugin' };
    for (const [name, from] of Object.entries(packages)) {
      symlinkSync(realpathSync(path.join(PACKAGES, from)), path.join(heft.root, 'node_modules', name), 'junction');
    }
    await use(heft);
  };
  await withFakeHeft(new EslintPlugin(), options, { 'package.json': '{}', ...files }, install, { production, taskName });
}

describe('EslintPlugin', () => {
  it.each([
    ['eslint', FLAT, /^ESLint 9\.\S+: checked 1 file with eslint\.config\.js$/],
    ['eslint-10', FLAT, /^ESLint 10\.\S+: checked 1 file with eslint\.config\.js$/],
    ['eslint-8', FLAT, /^ESLint 8\.\S+: checked 1 file with eslint\.config\.js$/]
  ])('with %s and an eslint.config.js, names the file, the line and the rule', async (eslint, config, line) => {
    await withProject(undefined, { ...config, 'src/a.js': ERROR }, async (heft) => {
      await heft.run();
      expect(heft.lines).toEqual([expect.stringMatching(line)]);
      expect(heft.errors).toEqual([ERROR_MESSAGE]);
      expect(heft.warnings).toEqual([]);
    }, { eslint });
  });

  it('with ESLint 8 and an .eslintrc.js, checks the TypeScript files', async () => {
    const files = { ...OLD, 'src/a.ts': ERROR, 'src/b.tsx': ERROR, 'src/loc/en-us.js': ERROR };
    await withProject(undefined, files, async (heft) => {
      await heft.run();
      expect(heft.lines).toEqual([expect.stringMatching(/^ESLint 8\.\S+: checked 2 files with \.eslintrc\.js$/)]);
      expect(heft.errors).toEqual([ERROR_MESSAGE, ERROR_MESSAGE].map((text, index) => text.replace('a.js', ['a.ts', 'b.tsx'][index]!)));
    }, { eslint: 'eslint-8' });
  });

  it('reads an ESLint 8 config from package.json', async () => {
    const files = { 'package.json': '{ "eslintConfig": { "root": true, "rules": { "no-var": 2 } } }', 'src/a.ts': WARNING };
    await withProject(undefined, files, async (heft) => {
      await heft.run();
      expect(heft.lines[0]).toMatch(/with package\.json$/);
      expect(heft.errors).toEqual([expect.stringContaining('(no-var)')]);
    }, { eslint: 'eslint-8' });
  });

  it('follows ESLINT_USE_FLAT_CONFIG, as ESLint does', async () => {
    process.env.ESLINT_USE_FLAT_CONFIG = 'false';
    try {
      await withProject(undefined, { ...OLD, ...FLAT, 'src/a.ts': ERROR }, async (heft) => {
        await heft.run();
        expect(heft.lines).toEqual([expect.stringMatching(/^ESLint 9\.\S+: checked 1 file with \.eslintrc\.js$/)]);
        expect(heft.errors).toEqual([expect.stringContaining('(eqeqeq)')]);
      });
    } finally {
      delete process.env.ESLINT_USE_FLAT_CONFIG;
    }
  });

  it.each([
    ['error', [], [WARNING_MESSAGE]],
    ['warning', [WARNING_MESSAGE], []],
    ['never', [], [WARNING_MESSAGE]]
  ] as const)('sorts a warning with failOn "%s"', async (failOn, errors, warnings) => {
    await withProject({ failOn }, { ...FLAT, 'src/a.js': WARNING }, async (heft) => {
      await heft.run();
      expect([heft.errors, heft.warnings]).toEqual([errors, warnings]);
    });
  });

  it('reports an error as a warning with failOn "never"', async () => {
    await withProject({ failOn: 'never' }, { ...FLAT, 'src/a.js': ERROR }, async (heft) => {
      await heft.run();
      expect([heft.errors, heft.warnings]).toEqual([[], [ERROR_MESSAGE]]);
    });
  });

  it('fails on a file that ESLint cannot parse', async () => {
    await withProject(undefined, { ...FLAT, 'src/a.js': 'const = 1;' }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual(['src/a.js:1:7 - Parsing error: Unexpected token =']);
    });
  });

  it.each([
    [undefined, true, true],
    [undefined, false, true],
    ['all', true, true],
    ['development', false, true],
    ['development', true, false],
    ['production', true, true],
    ['production', false, false],
    ['none', true, false],
    ['none', false, false]
  ] as const)('with runIn "%s" and production %s, lints: %s', async (runIn, production, lints) => {
    await withProject(runIn && { runIn }, { ...FLAT, 'src/a.js': ERROR }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual(lints ? [ERROR_MESSAGE] : []);
      const build = production ? 'production' : 'development';
      const skipped = `Nothing lints this ${build} build: the "runIn" option is "${runIn}", and this plugin replaces the SPFx lint task.`;
      expect(heft.lines).toEqual(lints ? [expect.stringContaining('checked 1 file')] : []);
      // Heft repeats a real warning in its summary. A line is enough for a
      // development build, which people run all day.
      expect(heft.warnings).toEqual(!lints && production ? [skipped] : []);
      expect(heft.warningLines).toEqual(!lints && !production ? [skipped] : []);
      // Watch mode calls it for every round.
      await heft.run();
      if (!lints) expect([...heft.lines, ...heft.warnings, ...heft.warningLines]).toEqual([]);
    }, { production });
  });

  it('warns that the SPFx lint task can still run when the task has another name', async () => {
    await withProject(undefined, { ...FLAT, 'src/a.js': ERROR }, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toEqual([ERROR_MESSAGE]);
      expect(heft.warnings).toEqual([expect.stringMatching(/^This task is named "eslint".*"lint"/)]);
      await heft.runIncremental();
      expect(heft.warnings).toEqual([]);
      await heft.run();
      expect(heft.warnings).toEqual([]);
    }, { taskName: 'eslint' });
  });

  it.each([true, false])('under another name, does not claim that nothing lints (production %s)', async (production) => {
    await withProject({ runIn: 'none' }, FLAT, async (heft) => {
      await heft.run();
      const said = [...heft.warnings, ...heft.warningLines];
      expect(said).toEqual(expect.arrayContaining([
        expect.stringMatching(/^This task is named "eslint"/),
        expect.stringMatching(/^This task does not lint this \w+ build: the "runIn" option is "none"\.$/)
      ]));
      expect(said.join()).not.toContain('Nothing lints');
    }, { taskName: 'eslint', production });
  });

  it.each(['eslint.config.mjs', 'eslint.config.cjs'])('reads %s', async (name) => {
    const text = name.endsWith('mjs') ? `export default [{ rules: { eqeqeq: 'error' } }];` : FLAT['eslint.config.js'];
    await withProject(undefined, { [name]: text, 'src/a.js': ERROR }, async (heft) => {
      await heft.run();
      expect(heft.lines[0]).toMatch(name);
      expect(heft.errors).toEqual([ERROR_MESSAGE]);
    });
  });

  it.each(['ts', 'mts', 'cts'])('hands an eslint.config.%s to ESLint 9, which asks for jiti', async (extension) => {
    await withProject(undefined, { [`eslint.config.${extension}`]: 'export default [];', 'src/a.js': '' }, async (heft) => {
      await expect(heft.run()).rejects.toThrow(new RegExp(`could not run with eslint\\.config\\.${extension}: .*jiti`));
    });
  });

  it('with ESLint 8, does not choose a TypeScript config, which it cannot read', async () => {
    await withProject(undefined, { ...OLD, 'eslint.config.ts': 'export default [];', 'src/a.ts': ERROR }, async (heft) => {
      await heft.run();
      expect(heft.lines[0]).toMatch(/with \.eslintrc\.js$/);
      expect(heft.errors).toHaveLength(1);
    }, { eslint: 'eslint-8' });
    await withProject(undefined, { 'eslint.config.ts': 'export default [];', 'src/a.ts': ERROR }, async (heft) => {
      await expect(heft.run()).rejects.toThrow(/^ESLint 8\.\S+ needs \.eslintrc\.js .* has only eslint\.config\.ts\./);
    }, { eslint: 'eslint-8' });
  });

  it('with ESLint 10, ignores ESLINT_USE_FLAT_CONFIG, as ESLint does', async () => {
    process.env.ESLINT_USE_FLAT_CONFIG = 'false';
    try {
      await withProject(undefined, { ...OLD, ...FLAT, 'src/a.js': ERROR }, async (heft) => {
        await heft.run();
        expect(heft.lines[0]).toMatch(/^ESLint 10\..* with eslint\.config\.js$/);
        expect(heft.errors).toEqual([ERROR_MESSAGE]);
      }, { eslint: 'eslint-10' });
    } finally {
      delete process.env.ESLINT_USE_FLAT_CONFIG;
    }
  });

  it('names an ESLint that is too old', async () => {
    const old = { 'node_modules/eslint/package.json': '{ "version": "6.8.0", "main": "api.js" }', 'node_modules/eslint/api.js': '' };
    await withFakeHeft(new EslintPlugin(), undefined, { 'package.json': '{}', ...OLD, ...old }, async (heft) => {
      await expect(heft.run()).rejects.toThrow('The project has ESLint 6.8.0, and this plugin needs ESLint 8 or later.');
    });
  });

  it('says when the project has no ESLint', async () => {
    await withFakeHeft(new EslintPlugin(), undefined, { 'package.json': '{}', ...FLAT }, async (heft) => {
      await expect(heft.run()).rejects.toThrow(/^The project's ESLint cannot be loaded\. Install .* devDependencies/);
    });
  });

  it.each([
    ['eslint', {}, 'The project has no ESLint config. Create eslint.config.js in the project folder.'],
    ['eslint-8', {}, 'The project has no ESLint config. Create .eslintrc.js in the project folder.'],
    ['eslint', OLD, /^ESLint 9\.\S+ needs eslint\.config\.js in the project folder, and the project has only \.eslintrc\.js\. Convert it/]
  ])('with %s, says which config is missing', async (eslint, files, message) => {
    await withProject(undefined, files as Record<string, string>, async (heft) => {
      await expect(heft.run()).rejects.toThrow(message);
    }, { eslint });
  });

  it.each([
    ['eslint', { 'eslint.config.js': 'module.exports = [' }, /^ESLint 9\.\S+ could not run with eslint\.config\.js: Unexpected/],
    ['eslint', { 'eslint.config.js': `require('not-installed');` }, /could not run with eslint\.config\.js: Cannot find module 'not-installed'/],
    ['eslint', { 'eslint.config.js': `module.exports = [{ rules: { eqeqeq: 'sometimes' } }];` }, /could not run with eslint\.config\.js: .*"eqeqeq\\?"/s],
    ['eslint-8', { '.eslintrc.js': 'module.exports = {', 'src/a.ts': '' }, /could not run with \.eslintrc\.js: .*Unexpected/s],
    ['eslint-8', { 'src/a.ts': '', '.eslintrc.js': `module.exports = { root: true, extends: ['not-installed'] };` }, /^ESLint 8\.\S+ could not run with \.eslintrc\.js: Failed to load config "not-installed"/]
  ])('with %s, says why a config does not load', async (eslint, files, message) => {
    // "never" is about what ESLint finds. This is ESLint not working.
    await withProject({ failOn: 'never' }, { ...files, 'src/a.js': '' }, async (heft) => {
      await expect(heft.run()).rejects.toThrow(message);
    }, { eslint });
  });

  it('names the rule and the file when a rule throws', async () => {
    const config = `const rule = { create() { throw new Error('broken'); } };
      module.exports = [{ plugins: { own: { rules: { rule } } }, rules: { 'own/rule': 'error' } }];`;
    await withProject(undefined, { 'eslint.config.js': config, 'src/a.js': '' }, async (heft) => {
      await expect(heft.run()).rejects.toThrow(/own\/rule.*broken.*src\/a\.js/s);
    });
  });

  it.each([
    ['process.exit(3);', 'it stopped without a result, with exit code 3.'],
    [`module.exports = new Promise(() => setTimeout(() => { throw new Error('late'); }, 0));`, 'late'],
    [
      `module.exports = new Promise(() => setTimeout(() => { throw Object.assign(new Error('heap'), { code: 'ERR_WORKER_OUT_OF_MEMORY' }); }, 0));`,
      'heap. Give it more memory with the environment variable NODE_OPTIONS=--max-old-space-size=8192, in MB.'
    ]
  ])('names ESLint and the config when the thread ends: %s', async (config, reason) => {
    await withProject(undefined, { 'eslint.config.js': config, 'src/a.js': '' }, async (heft) => {
      await expect(heft.run()).rejects.toThrow(/^ESLint 9\.\S+ could not run with eslint\.config\.js: /);
      await expect(heft.run()).rejects.toThrow(reason);
    });
  });

  it('passes when there is nothing to check', async () => {
    await withProject(undefined, FLAT, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines[0]).toContain('checked 0 files');
    });
  });

  it('in watch mode, follows changed, new and deleted files, and the config', async () => {
    await withProject(undefined, { ...FLAT, 'src/a.js': ERROR, 'src/a.scss': '' }, async (heft) => {
      const round = async (): Promise<[number, number]> => {
        await heft.runIncremental();
        return [heft.lines.length, heft.errors.length];
      };
      expect(await round()).toEqual([1, 1]);
      // nothing changed: no new check, and the problem is still there
      expect(await round()).toEqual([0, 1]);
      heft.write('src/a.scss', 'a { color: red }');
      expect(await round()).toEqual([0, 1]);
      heft.write('src/a.js', 'export const a = 1;\n');
      expect(await round()).toEqual([1, 0]);
      heft.write('src/b.js', ERROR);
      expect(await round()).toEqual([1, 1]);
      heft.remove('src/b.js');
      expect(await round()).toEqual([1, 0]);
      heft.write('eslint.config.js', `module.exports = [{ rules: { 'id-length': 'error' } }];`);
      expect(await round()).toEqual([1, 1]);
      expect(heft.errors[0]).toContain('(id-length)');
    });
  });

  it('in watch mode, reports a config that does not load, and recovers', async () => {
    await withProject(undefined, { ...FLAT, 'src/a.js': ERROR }, async (heft) => {
      heft.write('eslint.config.js', 'module.exports = [');
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('could not run with eslint.config.js')]);
      // not fixed yet, so it is still a failure
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('could not run with eslint.config.js')]);
      heft.write('eslint.config.js', FLAT['eslint.config.js']);
      await heft.runIncremental();
      expect(heft.errors).toEqual([ERROR_MESSAGE]);
    });
  });

  it('in watch mode, finds what a change does to the types in another file', async () => {
    const files = {
      'eslint.config.js': `module.exports = [{
        files: ['**/*.ts'],
        languageOptions: { parser: require('@typescript-eslint/parser'), parserOptions: { project: './tsconfig.json', tsconfigRootDir: __dirname } },
        plugins: { ts: require('@typescript-eslint/eslint-plugin') },
        rules: { 'ts/no-floating-promises': 'error' }
      }];`,
      'tsconfig.json': '{ "compilerOptions": { "strict": true, "target": "es2022", "module": "esnext", "types": [] }, "include": ["src"] }',
      'src/a.ts': `import { save } from './z';\nsave();\n`,
      'src/z.ts': 'export function save(): void {}\n'
    };
    await withProject(undefined, files, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      heft.write('src/z.ts', 'export async function save(): Promise<void> {}\n');
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringMatching(/^src\/a\.ts:2:1 - .*\(ts\/no-floating-promises\)$/)]);
    });
  });

  it('in watch mode, does not forget a broken config when something else changes', async () => {
    await withProject(undefined, { ...FLAT, 'src/a.js': '', 'src/a.scss': '' }, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      heft.write('eslint.config.js', 'module.exports = [');
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('could not run with')]);
      heft.write('src/a.scss', 'a { color: red }');
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('could not run with')]);
    });
  });

  it.each(['tsconfig.json', '.eslintignore', 'package.json', 'src/deep/.eslintrc.json'])('in watch mode, lints again when %s changes', async (file) => {
    const files = { ...OLD, [file]: '{ }', 'src/a.ts': '' };
    await withProject(undefined, files, async (heft) => {
      await heft.runIncremental();
      await heft.runIncremental();
      expect(heft.lines).toEqual([]);
      heft.write(file, '{}');
      await heft.runIncremental();
      expect(heft.lines).toEqual([expect.stringContaining('checked')]);
    }, { eslint: 'eslint-8' });
  });

  it('in watch mode, follows a kind of file that only the config names', async () => {
    const config = `module.exports = [{ files: ['**/*.own'], rules: { eqeqeq: 'error' } }];`;
    await withProject(undefined, { 'eslint.config.js': config, 'src/a.own': '' }, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      heft.write('src/a.own', ERROR);
      await heft.runIncremental();
      expect(heft.errors).toEqual([ERROR_MESSAGE.replace('a.js', 'a.own')]);
    });
  });

  it('in watch mode, stops when Heft aborts the round, and lints in the next one', async () => {
    // Blocks its thread for good, as a slow rule does for a while.
    const slow = `require('fs').writeFileSync(__dirname + '/started', ''); for (;;);`;
    await withProject(undefined, { 'eslint.config.js': slow, 'src/a.js': ERROR }, async (heft) => {
      const controller = new AbortController();
      const round = heft.runIncremental(controller.signal);
      while (!existsSync(path.join(heft.root, 'started'))) await new Promise((resolve) => setTimeout(resolve, 20));
      controller.abort();
      await round;
      expect([...heft.errors, ...heft.warnings, ...heft.lines]).toEqual([]);
      expect(getEventListeners(controller.signal, 'abort')).toEqual([]);

      heft.write('eslint.config.js', FLAT['eslint.config.js']);
      await heft.runIncremental(AbortSignal.abort());
      expect([...heft.errors, ...heft.lines]).toEqual([]);

      // Nothing changed since that round, and it still has to lint.
      const { signal } = new AbortController();
      await heft.runIncremental(signal);
      expect(heft.errors).toEqual([ERROR_MESSAGE]);
      expect(getEventListeners(signal, 'abort')).toEqual([]);
    });
  });
});
