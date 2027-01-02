import { findMapObjects } from './mapObjects.js';

const MAP = { version: 3, sources: ['webpack://./src/a.css'], names: [], mappings: 'AAAA;AACA', sourcesContent: ['a { b: "c" }\n\\ it\'s `${x}`'], sourceRoot: '' };
const JSON_MAP = JSON.stringify(MAP);
const quote = (text: string): string => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

// How many times larger the large text of a speed test is than the small one.
const GROWTH = 8;

/**
 * How many times longer the search of `large` takes than that of `small`.
 * It takes the fastest of seven searches of each, in turns. One after the
 * other, the first text pays for code that is not compiled yet, and a busy
 * machine can slow every search of one text.
 */
function growthOf(small: string, large: string): number {
  const fastest = { small: Infinity, large: Infinity };
  const time = (text: string): number => {
    const start = performance.now();
    findMapObjects(text);
    return performance.now() - start;
  };
  for (let round = 0; round < 7; round++) {
    fastest.small = Math.min(fastest.small, time(small));
    fastest.large = Math.min(fastest.large, time(large));
  }
  return fastest.large / fastest.small;
}

describe('findMapObjects', () => {
  for (const [name, text] of [
    ['JSON', `e.push([t.id,"a",${JSON_MAP}]);`],
    ['keys without quotes', `e.push({version:3,sources:["webpack://./src/a.css"],names:[],mappings:"AAAA;AACA",sourcesContent:['a { b: "c" }\\n\\\\ it\\'s \`\${x}\`'],sourceRoot:""})`],
    ['templates, another order and a comma at the end', '({ sourcesContent: [`a { b: "c" }\\n\\\\ it\'s \\`\\${x}\\``], mappings: `AAAA;AACA`, file: void 0, sources: ["webpack://./src/a.css",], })'],
    ['JSON in single quotes', `x=JSON.parse(${quote(JSON_MAP)})`],
    ['JSON in double quotes', `x=JSON.parse(${JSON.stringify(JSON_MAP)})`],
    ['code in eval', `eval(${JSON.stringify(`x=1;e.push(["a",${JSON_MAP}])`)})`]
  ]) {
    it(`finds ${name}`, () => {
      expect(findMapObjects(text)).toEqual([{ sources: MAP.sources, sourcesContent: MAP.sourcesContent, mappings: MAP.mappings }]);
    });
  }

  for (const text of [
    'x={version:3,sources:s,names:[],mappings:m,sourcesContent:c}',
    'x={version:3,sources:[],names:[],mappings:"",sourcesContent:[]}',
    'x={version:3,sources:["a"],mappings:"AAAA",sourcesContent:[c]}',
    'x={version:3,sources:["a"],mappings:"AAAA",sourcesContent:[null]}',
    'x={version:3,sources:["a"],mappings:"AAAA"}',
    'x={version:3,sources:["a"],mappings:"AA"+b,sourcesContent:["c"]}',
    'x={version:3,sources:["a"],mappings:"AAAA",sourcesContent:[`c${d}`]}',
    '"{version:3,mappings:"',
    'x={version:3,mappings:"'
  ]) {
    it(`does not take ${text} for a map`, () => expect(findMapObjects(text)).toEqual([]));
  }

  it('finds each map once in a string that has several', () => {
    const two = `${JSON_MAP},${JSON_MAP}`;
    for (const text of [`f(${quote(two)})`, `f(${JSON.stringify(two)})`, `f(${JSON.stringify(`[${two}]`)})`]) {
      expect(findMapObjects(text)).toHaveLength(2);
    }
  });

  // A search that reads the rest of the text again for each object takes
  // time that grows with the square of the size. These tests compare two
  // sizes, because a limit in seconds measures how busy the machine is.
  for (const [name, small, build] of [
    [
      'a long string that has many objects',
      500,
      (size: number): string => {
        const many = JSON.stringify(JSON.stringify(Array.from({ length: size }, () => ({ names: ['a'] }))));
        return `f(${many});g(${many.slice(0, -1)}\n${JSON.stringify(JSON_MAP)})`;
      }
    ],
    ['a large file', 2_500, (size: number): string => `${'x={version:"1",names:[a]};f("{names:");'.repeat(size)}${JSON_MAP}`]
  ] as const) {
    it(`is quick for ${name}`, () => {
      const large = build(small * GROWTH);
      expect(findMapObjects(large)).toHaveLength(1);
      expect(growthOf(build(small), large)).toBeLessThan(GROWTH * 3);
    });
  }
});
