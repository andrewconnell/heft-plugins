import type { Release } from './released.mts';
export async function waitForNpm(_: Pick<Release, 'name' | 'version'>[], _latest: (name: string) => Promise<string>, _timeout: number, _interval: number): Promise<string[]> {
  return ['not implemented'];
}
