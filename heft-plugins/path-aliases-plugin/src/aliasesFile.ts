import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import type { IAlias } from './aliases.js';

// Jest starts its resolver itself, without Heft, so the resolver does not
// know the plugin's options. The plugin leaves the aliases in this file.

const FILE: string = 'temp/heft-path-aliases-plugin.json';

export function writeAliasesFile(root: string, aliases: IAlias[]): void {
  const file = path.join(root, FILE);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ aliases }, undefined, 2)}\n`);
}

export function readAliasesFile(root: string): IAlias[] {
  let text: string;
  try {
    text = readFileSync(path.join(root, FILE), 'utf-8');
  } catch {
    throw new Error(
      `heft-path-aliases-plugin: ${FILE} does not exist. Add the task of the plugin to config/heft.json, and run "heft test", which builds first.`
    );
  }
  return (JSON.parse(text) as { aliases: IAlias[] }).aliases;
}
