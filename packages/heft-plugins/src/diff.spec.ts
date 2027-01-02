import { diffLines } from './diff.js';

describe('diffLines', () => {
  it('marks every line of a new file as added', () => {
    expect(diffLines('', '{\n  "a": 1\n}\n')).toBe('+ {\n+   "a": 1\n+ }');
  });

  it('shows a changed line as removed, then added, with the lines around it', () => {
    expect(diffLines('a\nb\nc\n', 'a\nB\nc\n')).toBe('  a\n- b\n+ B\n  c');
  });

  it('leaves out lines that are far from a change', () => {
    const before = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
    const after = [...before.slice(0, 5), 'new', ...before.slice(5)];
    expect(diffLines(before.join('\n'), after.join('\n'))).toBe(['  ...', '  3', '  4', '  5', '+ new', '  6', '  7', '  8', '  ...'].join('\n'));
  });

  it('shows nothing for the same text, whatever its line ends are', () => {
    expect(diffLines('a\r\nb\r\n', 'a\nb\n')).toBe('  ...');
  });
});
