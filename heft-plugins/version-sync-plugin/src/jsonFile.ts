import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { access, chmod, chown, constants, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { parseTree, printParseErrorCode, type Node, type ParseError } from 'jsonc-parser';

const MARK: string = '\uFEFF';

/** A string in a JSON file, and where it is. */
export interface IJsonString {
  value: string;
  offset: number;
  length: number;
}

/** Returns undefined for a file that does not exist. */
export async function readText(path: string): Promise<string | undefined> {
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  // Other bytes would change when the text is written back.
  if (!isUtf8(bytes)) throw new Error('it is not UTF-8 text');
  return bytes.toString('utf-8');
}

/** Returns undefined when there is no string at `keys`. Comments are allowed. */
export function findString(text: string, keys: string[]): IJsonString | undefined {
  const start = text.startsWith(MARK) ? MARK.length : 0;
  const errors: ParseError[] = [];
  let node: Node | undefined = parseTree(text.slice(start), errors, { allowTrailingComma: true });
  const [error] = errors;
  if (error) {
    const line = text.slice(0, start + error.offset).split('\n').length;
    throw new Error(`it is not valid JSON: ${printParseErrorCode(error.error)} on line ${line}`);
  }
  for (const key of keys) {
    // As in JSON.parse, the last one counts when a name is there twice.
    const properties: Node[] = node?.type === 'object' ? (node.children ?? []) : [];
    node = properties.findLast(({ children }) => children?.[0]?.value === key)?.children?.[1];
  }
  return node?.type === 'string' ? { value: node.value as string, offset: start + node.offset, length: node.length } : undefined;
}

/**
 * Replaces the file in one step, so that a write that fails or is stopped
 * never leaves an empty or half file, and no reader sees one.
 */
async function writeWhole(path: string, text: string): Promise<void> {
  // A rename over a link would replace the link, and not the file.
  const target = await realpath(path);
  // A rename does not look at the access to the file that it replaces.
  await access(target, constants.W_OK);
  const { mode, uid, gid } = await stat(target);
  // In the same folder, because a rename cannot cross file systems.
  const temporary = `${target}.${process.pid}-${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, text, { flag: 'wx', flush: true });
    // A build as root, such as in a container, must not take the file from
    // its owner. Other users may not do this, and then it stays theirs.
    await chown(temporary, uid, gid).catch(() => undefined);
    await chmod(temporary, mode & 0o7777);
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** Writes `text` with one string replaced, and everything else as it is. */
export async function replaceString(path: string, text: string, { offset, length }: IJsonString, value: string): Promise<string> {
  const changed = text.slice(0, offset) + JSON.stringify(value) + text.slice(offset + length);
  await writeWhole(path, changed);
  return changed;
}
