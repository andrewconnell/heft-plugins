import { spawnSync } from 'node:child_process';
import { chmodSync, chownSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { findString, replaceString } from './jsonFile.js';

const TEXT = '{ "version": "1.0.0" }\n';

describe('replaceString', () => {
  let folder: string;
  let file: string;
  const replace = (target: string): Promise<string> => replaceString(target, TEXT, findString(TEXT, ['version'])!, '2.0.0');

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'json-file-'));
    file = path.join(folder, 'a.json');
    writeFileSync(file, TEXT);
  });
  afterEach(() => {
    chmodSync(folder, 0o755);
    rmSync(folder, { recursive: true });
  });

  it('replaces the file, keeps its mode, and leaves no other file', async () => {
    // A mode that the usual umask would change.
    chmodSync(file, 0o666);
    await replace(file);
    expect(readFileSync(file, 'utf-8')).toBe('{ "version": "2.0.0" }\n');
    expect(statSync(file).mode & 0o777).toBe(0o666);
    expect(readdirSync(folder)).toEqual(['a.json']);
  });

  it('keeps the group of the file', async () => {
    // Only root can give a file to another user.
    const group = process.getgroups!().find((id) => id !== statSync(file).gid) ?? process.getgid!();
    chownSync(file, process.getuid!(), group);
    await replace(file);
    expect(readFileSync(file, 'utf-8')).toContain('2.0.0');
    expect(statSync(file).gid).toBe(group);
  });

  it('writes the target of a link, and keeps the link', async () => {
    mkdirSync(path.join(folder, 'links'));
    const link = path.join(folder, 'links/b.json');
    symlinkSync('../a.json', link);
    await replace(link);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(file, 'utf-8')).toContain('2.0.0');
    expect(readdirSync(folder)).toEqual(['a.json', 'links']);
    expect(readdirSync(path.join(folder, 'links'))).toEqual(['b.json']);
  });

  it('does not replace a read-only file', async () => {
    chmodSync(file, 0o444);
    await expect(replace(file)).rejects.toThrow('EACCES');
    expect(readFileSync(file, 'utf-8')).toBe(TEXT);
    expect(readdirSync(folder)).toEqual(['a.json']);
  });

  it('keeps the old text when the disk refuses the new one', () => {
    // No file can grow in this shell. Node.js runs the source as it is.
    const script =
      `import { replaceString } from ${JSON.stringify(path.resolve('src/jsonFile.ts'))};` +
      `await replaceString(${JSON.stringify(file)}, '{}', { value: '', offset: 0, length: 0 }, 'x').catch((error) => { console.log(error.code); });`;
    const command = 'ulimit -f 0; exec "$0" --disable-warning=ExperimentalWarning --input-type=module -e "$1"';
    const { stdout, stderr } = spawnSync('sh', ['-c', command, process.execPath, script], { encoding: 'utf-8' });
    expect({ stdout, stderr }).toEqual({ stdout: 'EFBIG\n', stderr: '' });
    expect(readFileSync(file, 'utf-8')).toBe(TEXT);
    expect(readdirSync(folder)).toEqual(['a.json']);
  });
});
