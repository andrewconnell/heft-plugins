import { withFakeHeft } from './fakeHeft.spec.util.js';
import {{Name}}Plugin from './{{Name}}Plugin.js';

describe('{{Name}}Plugin', () => {
  it('passes when no file holds the text', async () => {
    await withFakeHeft(new {{Name}}Plugin(), { forbidden: 'FIXME' }, { 'src/a.ts': 'ok\n' }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual(['Checking 1 files']);
    });
  });

  it('names the file, the line and the fix', async () => {
    await withFakeHeft(new {{Name}}Plugin(), { forbidden: 'FIXME' }, { 'src/a.ts': 'ok\n// FIXME\n' }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual(['src/a.ts:2 - remove "FIXME"']);
    });
  });

  it('checks only the files it is given', async () => {
    const files = { 'src/a.ts': 'FIXME', 'src/b.scss': 'FIXME' };
    await withFakeHeft(new {{Name}}Plugin(), { forbidden: 'FIXME', files: ['src/*.scss'] }, files, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual(['src/b.scss:1 - remove "FIXME"']);
    });
  });

  it('without options, says which one to set and lets the build pass', async () => {
    await withFakeHeft(new {{Name}}Plugin(), undefined, { 'src/a.ts': 'FIXME' }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines[0]).toContain('"forbidden"');
    });
  });

  it('in watch mode, follows changed, new and deleted files', async () => {
    await withFakeHeft(new {{Name}}Plugin(), { forbidden: 'FIXME' }, { 'src/a.ts': 'FIXME' }, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      // nothing changed: the problem is still there, so it still fails
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      heft.write('src/a.ts', 'fixed');
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      heft.write('src/b.ts', 'FIXME');
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      heft.remove('src/b.ts');
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
    });
  });

  it('in watch mode, reports a failure, and recovers', async () => {
    await withFakeHeft(new {{Name}}Plugin(), { forbidden: 'FIXME' }, { 'src/a.ts': 'ok' }, async (heft) => {
      heft.afterGlob = () => heft.remove('src/a.ts');
      await heft.runIncremental();
      heft.afterGlob = undefined;
      expect(heft.errors).toHaveLength(1);
      heft.write('src/a.ts', 'ok, again');
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
    });
  });

  it('in watch mode, still finds a problem after a round that failed', async () => {
    await withFakeHeft(new {{Name}}Plugin(), { forbidden: 'FIXME' }, { 'src/a.ts': 'ok' }, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      heft.write('src/a.ts', 'FIXME');
      heft.afterGlob = () => {
        throw new Error('no access');
      };
      await heft.runIncremental();
      expect(heft.errors).toEqual(['no access']);
      heft.afterGlob = undefined;
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringMatching(/^src\/a\.ts:1:?/)]);
    });
  });
});
