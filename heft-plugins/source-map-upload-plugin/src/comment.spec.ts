import { findMapObjects } from './comment.js';

const MAP = { version: 3, sources: ['webpack://./src/a.css'], names: [], mappings: 'AAAA;AACA', sourcesContent: ['a { b: "c" }\n\\ it\'s `${x}`'], sourceRoot: '' };
const JSON_MAP = JSON.stringify(MAP);
const quote = (text: string): string => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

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

  it('is quick for a large file', () => {
    const text = `${'x={version:"1",names:[a]};f("{names:");'.repeat(50_000)}${JSON_MAP}`;
    const start = performance.now();
    expect(findMapObjects(text)).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(5_000);
  });
});
