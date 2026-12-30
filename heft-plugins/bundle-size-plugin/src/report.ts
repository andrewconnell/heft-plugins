import type { Sizes } from './sizes.js';

export function formatBytes(size: number): string {
  return size.toLocaleString('en-US');
}

function change(size: number, before: number | undefined): string {
  if (before === undefined) return 'new';
  const difference = size - before;
  if (difference === 0) return 'no change';
  const sign = difference > 0 ? '+' : '-';
  const percent = before > 0 ? ` (${sign}${((Math.abs(difference) / before) * 100).toFixed(1)}%)` : '';
  return `${sign}${formatBytes(Math.abs(difference))}${percent}`;
}

/** One line for each bundle, the largest first. */
export function report(sizes: Sizes, limits: Map<string, number>, before?: Sizes): string[] {
  const rows = [...sizes]
    .sort(([a, sizeA], [b, sizeB]) => sizeB - sizeA || (a < b ? -1 : 1))
    .map(([name, size]) => {
      const limit = limits.get(name);
      return [
        name,
        formatBytes(size),
        before ? change(size, before.get(name)) : '',
        limit === undefined ? '' : `limit ${formatBytes(limit)}`
      ];
    });
  const width = (column: number): number => Math.max(0, ...rows.map((row) => row[column].length));
  const [names, bytes, changes] = [width(0), width(1), width(2)];
  return rows.map(([name, size, difference, limit]) =>
    `  ${name.padEnd(names)}  ${size.padStart(bytes)}  ${before ? `${difference.padEnd(changes)}  ` : ''}${limit}`.trimEnd()
  );
}
