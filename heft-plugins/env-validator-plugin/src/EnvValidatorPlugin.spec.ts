import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import EnvValidatorPlugin, { type IEnvValidatorPluginOptions } from './EnvValidatorPlugin.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';

const SECRET = 'not-a-real-secret';
const NAME = 'ENV_VALIDATOR_TEST';
const SCHEMA = JSON.stringify({ properties: { [NAME]: { type: 'integer' } }, required: [NAME] });
const MISSING = `${NAME} is missing. Set it in the environment or in .env`;

function use(options: IEnvValidatorPluginOptions | undefined, files: Record<string, string>, work: (heft: IFakeHeft) => Promise<void>): Promise<void> {
  return withFakeHeft(new EnvValidatorPlugin(), options, files, work);
}

afterEach(() => {
  delete process.env[NAME];
});

describe('EnvValidatorPlugin', () => {
  it('without a schema, says so on one line and passes', async () => {
    await use(undefined, { '.env': `A=${SECRET}` }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual([
        'Nothing to check: there is no env.schema.json. Create it, or set the "schemaFile" option in config/heft.json.'
      ]);
    });
  });

  it('fails when schemaFile is set and does not exist, also with the default name', async () => {
    for (const schemaFile of ['nope.json', 'env.schema.json']) {
      await use({ schemaFile }, {}, async (heft) => {
        await expect(heft.run()).rejects.toThrow(`The "schemaFile" option is "${schemaFile}", and `);
      });
    }
  });

  it('reports a missing variable, and passes when the environment or .env has it', async () => {
    await use(undefined, { 'env.schema.json': SCHEMA }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([MISSING]);
      expect(heft.lines).toEqual(['Checked 1 variable with env.schema.json, from the environment. There is no .env']);

      heft.write('.env', `\uFEFF${NAME}=1\r\n`);
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual(['Checked 1 variable with env.schema.json, from the environment and .env']);

      heft.remove('.env');
      process.env[NAME] = '1';
      await heft.run();
      expect(heft.errors).toEqual([]);
    });
  });

  it('prefers the environment to .env, also when it is empty, and says which one is wrong', async () => {
    await use(undefined, { 'env.schema.json': SCHEMA, '.env': `${NAME}=1` }, async (heft) => {
      process.env[NAME] = SECRET;
      await heft.run();
      expect(heft.errors).toEqual([`${NAME} must be integer (set in the environment)`]);
      process.env[NAME] = '';
      await heft.run();
      expect(heft.errors).toEqual([`${NAME} is empty (set in the environment)`]);
      delete process.env[NAME];
      heft.write('.env', `${NAME}=${SECRET}`);
      await heft.run();
      expect(heft.errors).toEqual([`${NAME} must be integer (set in .env)`]);
    });
  });

  it('prefers the environment for a variable that is not at the top of the schema', async () => {
    const schema = { if: true, then: { properties: { [NAME]: { const: 'good' } }, required: [NAME] } };
    await use(undefined, { 'env.schema.json': JSON.stringify(schema), '.env': `${NAME}=bad` }, async (heft) => {
      process.env[NAME] = 'good';
      await heft.run();
      expect(heft.errors).toEqual([]);
      process.env[NAME] = 'wrong';
      heft.write('.env', `${NAME}=good`);
      await heft.run();
      expect(heft.errors).toEqual([`${NAME} must be good (set in the environment)`]);
    });
  });

  it('never shows a name that it read from a broken line of .env', async () => {
    const schema = { patternProperties: { '^CONTOSO_': { type: 'string', format: 'uri' } } };
    const env = `CONTOSO_API_KEY: https://h/?tok=abc\nCONTOSO_TOKEN ${SECRET}==\nCONTOSO_KEYs3cr3t==\n`;
    await use(undefined, { 'env.schema.json': JSON.stringify(schema), '.env': env }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual(['A variable whose name is not in the schema must match format "uri" (set in .env)']);
    });
  });

  it('does not change the environment', async () => {
    await use(undefined, { 'env.schema.json': SCHEMA, '.env': `${NAME}=1` }, async (heft) => {
      await heft.run();
      expect(process.env[NAME]).toBeUndefined();
    });
  });

  it('never shows a line of .env that it cannot read', async () => {
    const env = `${SECRET}\n=${SECRET}\n${NAME}="${SECRET}\nB='${SECRET}`;
    await use({ writeExample: true }, { 'env.schema.json': SCHEMA, '.env': env }, async (heft) => {
      await heft.run();
      expect(heft.errors).toHaveLength(1);
      expect([...heft.errors, ...heft.lines, readFileSync(path.join(heft.root, '.env.example'), 'utf-8')].join()).not.toContain(SECRET);
    });
  });

  it('uses the files in the options', async () => {
    const files = { 'config/env.json': SCHEMA, 'config/.env.local': `${NAME}=1` };
    await use({ schemaFile: 'config/env.json', envFile: 'config/.env.local' }, files, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual(['Checked 1 variable with config/env.json, from the environment and config/.env.local']);
    });
  });

  it('names the option of a file that it cannot read', async () => {
    for (const option of ['schemaFile', 'envFile']) {
      await use({ [option]: 'folder' }, { 'folder/a': '', 'env.schema.json': SCHEMA }, async (heft) => {
        await expect(heft.run()).rejects.toThrow(new RegExp(`^Could not read folder: EISDIR.*"${option}" option`));
      });
    }
  });

  it('names the schema file when the schema is wrong', async () => {
    await use(undefined, { 'env.schema.json': '{ "requird": [] }' }, async (heft) => {
      await expect(heft.run()).rejects.toThrow('env.schema.json is not a schema that this plugin can use: strict mode: unknown keyword: "requird"');
    });
  });

  it('writes .env.example only when asked, also when a variable is missing', async () => {
    await use(undefined, { 'env.schema.json': SCHEMA }, async (heft) => {
      await heft.run();
      expect(existsSync(path.join(heft.root, '.env.example'))).toBe(false);
    });
    await use({ writeExample: true }, { 'env.schema.json': SCHEMA, '.env': `${NAME}=${SECRET}` }, async (heft) => {
      const file = path.join(heft.root, '.env.example');
      await heft.run();
      expect(heft.errors).toHaveLength(1);
      expect(heft.lines).toContain('Wrote .env.example');
      const { mtimeMs } = statSync(file);
      expect(readFileSync(file, 'utf-8')).not.toContain(SECRET);

      await heft.run();
      expect(heft.lines).toHaveLength(1);
      expect(statSync(file).mtimeMs).toBe(mtimeMs);

      heft.write('.env.example', '# mine\n');
      await heft.run();
      expect(heft.lines).toContain(`Added to .env.example: ${NAME}`);
      expect(readFileSync(file, 'utf-8')).toBe(`# mine\n\n# Required, integer\n${NAME}=\n`);
    });
  });

  it('keeps every byte of an existing .env.example', async () => {
    await use({ writeExample: true }, { 'env.schema.json': SCHEMA, '.env.example': '\uFEFFOLD=1 \r\n\r\n\r\n' }, async (heft) => {
      const file = path.join(heft.root, '.env.example');
      const before = readFileSync(file);
      await heft.run();
      const after = readFileSync(file);
      expect(after.subarray(0, before.length).equals(before)).toBe(true);
      expect(after.subarray(before.length).toString()).toBe(`\r\n# Required, integer\r\n${NAME}=\r\n`);
    });
  });

  it.each([
    ['Latin-1', Buffer.from('# caf\u00e9\n', 'latin1')],
    ['UTF-16', Buffer.from('\uFEFFOLD=1\n', 'utf16le')],
    ['UTF-16 without a mark', Buffer.from('OLD=1\n', 'utf16le')]
  ])('leaves a .env.example in %s alone, and says so', async (_encoding, bytes) => {
    await use({ writeExample: true }, { 'env.schema.json': SCHEMA }, async (heft) => {
      const file = path.join(heft.root, '.env.example');
      writeFileSync(file, bytes);
      await expect(heft.run()).rejects.toThrow('Could not write .env.example: it is not UTF-8 text. Save it as UTF-8');
      expect(readFileSync(file).equals(bytes)).toBe(true);
    });
  });

  it('says when it cannot write .env.example', async () => {
    await use({ writeExample: true }, { 'env.schema.json': SCHEMA }, async (heft) => {
      mkdirSync(path.join(heft.root, '.env.example'));
      await expect(heft.run()).rejects.toThrow(/^Could not write \.env\.example: EISDIR.*"writeExample" option/);
    });
    await use({ writeExample: true, envFile: './.env.example' }, { 'env.schema.json': SCHEMA }, async (heft) => {
      await expect(heft.run()).rejects.toThrow('which is also the "envFile" option');
    });
  });

  it('in watch mode, follows both files, and checks only after a change', async () => {
    await use({ writeExample: true }, { 'env.schema.json': SCHEMA }, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toEqual([MISSING]);
      // .env does not exist, and must be found when it does
      expect(heft.watched).toEqual(['env.schema.json', '.env']);

      // nothing changed: the problem is still there, so it still fails
      await heft.runIncremental();
      expect(heft.errors).toEqual([MISSING]);
      expect(heft.lines).toEqual([]);

      heft.write('.env', `${NAME}=1`);
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);

      heft.write('env.schema.json', SCHEMA.replace('integer', 'boolean'));
      await heft.runIncremental();
      expect(heft.errors).toEqual([`${NAME} must be boolean (set in .env)`]);

      heft.remove('env.schema.json');
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
    });
  });

  it('in watch mode, checks again after a round that failed', async () => {
    await use(undefined, { 'env.schema.json': SCHEMA }, async (heft) => {
      heft.write('env.schema.json', '{');
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('not valid JSON')]);
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('not valid JSON')]);
      expect(heft.watched).toHaveLength(2);
      heft.write('env.schema.json', SCHEMA);
      await heft.runIncremental();
      expect(heft.errors).toEqual([MISSING]);
    });
  });
});
