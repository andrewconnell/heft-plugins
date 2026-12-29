import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskSession } from '@rushstack/heft';
import StylelintPlugin from './StylelintPlugin.js';

/**
 * Runs the plugin on a temporary project that holds one stylesheet, or none
 * when `scss` is undefined, and returns the warnings it prints. The session
 * is a hand-written fake: the `jest` global does not exist when Jest runs in
 * ESM mode.
 */
async function lint(scss: string | undefined, stylelintrc: string): Promise<string[]> {
  const buildFolderPath = mkdtempSync(path.join(tmpdir(), 'heft-stylelint-'));
  try {
    mkdirSync(path.join(buildFolderPath, 'src'));
    if (scss !== undefined) {
      writeFileSync(path.join(buildFolderPath, 'src', 'a.scss'), scss);
    }
    writeFileSync(path.join(buildFolderPath, '.stylelintrc'), stylelintrc);

    const warnings: string[] = [];
    let run: (() => Promise<void>) | undefined;
    const session = {
      parameters: { verbose: false },
      hooks: {
        run: {
          tapPromise: (_options: unknown, callback: () => Promise<void>) => {
            run = callback;
          }
        }
      },
      logger: {
        terminal: {
          writeLine: () => {},
          writeVerboseLine: () => {},
          writeWarningLine: (line: string) => warnings.push(line)
        }
      }
    } as unknown as IHeftTaskSession;

    new StylelintPlugin().apply(session, { buildFolderPath } as HeftConfiguration, {});
    await run!();
    return warnings;
  } finally {
    rmSync(buildFolderPath, { recursive: true });
  }
}

describe('StylelintPlugin', () => {
  const config = JSON.stringify({ rules: { 'color-no-invalid-hex': true } });

  it('prints a violation as a warning', async () => {
    const warnings = await lint('a { color: #ggg; }\n', config);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^src\/a\.scss:1:\d+ - \(color-no-invalid-hex\)/);
  });

  it('prints no warning for a clean file', async () => {
    const warnings = await lint('a { color: #fff; }\n', config);
    expect(warnings).toHaveLength(0);
  });

  it('fails when Stylelint throws, here because no file matches', async () => {
    await expect(lint(undefined, config)).rejects.toThrow('No files matching the pattern');
  });

  it('accepts the example config in the README', async () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf-8');
    const example = /\.\/\.stylelintrc\*\*\s+```\w+\n([\s\S]*?)```/.exec(readme)?.[1];
    expect(example).toBeDefined();

    const warnings = await lint('a {\n  color: #fff;\n}\n', example!);
    expect(warnings).toEqual([]);
  });
});
