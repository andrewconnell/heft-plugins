const CONTEXT = 3;

interface Line {
  mark: ' ' | '+' | '-';
  text: string;
}

/** The lines of both texts, in order, each marked as kept, added or removed. */
function compare(before: string[], after: string[]): Line[] {
  // The longest run of lines that both have, from each pair of positions.
  const common: number[][] = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      common[i]![j] = before[i] === after[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const lines: Line[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      lines.push({ mark: ' ', text: before[i]! });
      i++;
      j++;
    } else if (i < before.length && (j === after.length || common[i + 1]![j]! >= common[i]![j + 1]!)) {
      lines.push({ mark: '-', text: before[i++]! });
    } else {
      lines.push({ mark: '+', text: after[j++]! });
    }
  }
  return lines;
}

function split(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/**
 * What changes between two texts: added lines start with `+`, removed ones
 * with `-`, and a few lines around them show where. `...` stands for lines
 * that stay the same.
 */
export function diffLines(before: string, after: string): string {
  const lines = compare(split(before), split(after));
  const shown = lines.map((_, at) => lines.slice(Math.max(0, at - CONTEXT), at + CONTEXT + 1).some((line) => line.mark !== ' '));
  const output: string[] = [];
  lines.forEach((line, at) => {
    if (shown[at]) output.push(`${line.mark} ${line.text}`.trimEnd());
    else if (at === 0 || shown[at - 1]) output.push('  ...');
  });
  return output.join('\n');
}
