import { findScriptUrls, originOf } from './scriptUrls.js';

const origins = (code: string): string[] => [...new Set(findScriptUrls(code).map(({ origin }) => origin))].sort();
const CDN = 'https://cdn.example.com';

describe('originOf', () => {
  it.each([
    ['https://cdn.example.com/a.js?key=1', CDN],
    ['HTTPS://CDN.Example.com', CDN],
    ['//cdn.example.com/a.js', CDN],
    ['https://user:secret@cdn.example.com/a.js', CDN],
    ['http://cdn.example.com:8080/a', 'http://cdn.example.com:8080'],
    ['https://cdn.example.com:443/a', CDN],
    ['https://localhost:4321/a.js', 'https://localhost:4321']
  ])('reads %s', (text, origin) => {
    expect(originOf(text)).toBe(origin);
  });

  it.each(['', '/a.js', '//folder/a.js', 'ftp://a.example.com/a.js', 'https://', 'https://{host}/a.js', 'https://cdn\0/a.js', 'https://cdn.example.com\0/a', '<!-- PATH TO CDN -->'])(
    'has none for %j',
    (text) => {
      expect(originOf(text)).toBeUndefined();
    }
  );
});

describe('findScriptUrls finds', () => {
  it.each([
    ['SPComponentLoader', `SPComponentLoader.loadScript('${CDN}/lib');`],
    ['a call as TypeScript writes it', `(0, loader_1.loadScript)("${CDN}/lib");`],
    ['jQuery', `$.getScript('${CDN}/lib', done);`],
    ['a worker', `importScripts('${CDN}/lib');`],
    ['a dynamic import', `import(/* webpackIgnore: true */ '${CDN}/lib');`],
    ['a script element', `const s = document.createElement('script'); s.async = true; s.src = '${CDN}/api/js?key=1';`],
    ['minified code', `!function(e,t){var n=e.createElement(t="script");n=e.createElement("script"),n.src="${CDN}/x",e.head.appendChild(n)}(document);`],
    ['setAttribute', `const s = document.createElement('SCRIPT'); s.setAttribute('src', '${CDN}/lib');`],
    ['Object.assign', `Object.assign(document.createElement('script'), { src: '${CDN}/lib' });`],
    ['a field', `class A { a() { this._s = document.createElement('script'); } b() { this._s.src = '${CDN}/lib'; } }`],
    ['React', `React.createElement('script', { src: '${CDN}/lib' });`],
    ['HTML', `document.write('<script async src="${CDN}/lib"><\\/script>');`],
    ['HTML that is put together', `const url = '${CDN}/lib'; html = '<script src="' + url + '">' + end;`],
    ['the address of a script file, whatever it is for', `export const settings = { workerSrc: '${CDN}/pdf.worker.min.mjs' };`],
    ['a script file with a query', `const a = ['${CDN}/a.js?v=2'];`],
    ['an address without a scheme', `x('//cdn.example.com/a.js');`],
    ['an address with escapes', `x("https:\\/\\/cdn.example.com\\/a.js");`],
    ['a constant', `function f() { loadScript(URL_1); } const URL_1 = '${CDN}/lib';`],
    ['a constant of a class', `class A { url = '${CDN}/lib'; f() { loadScript(this.url); } }`],
    ['a default value', `function f(url = '${CDN}/lib') { loadScript(url); }`],
    ['a base address', `const base = '${CDN}'; loadScript(base + '/lib/' + version);`],
    ['an end that is not known', `loadScript(\`${CDN}/lib/\${version}/\${name}\`);`],
    ['a file in a folder that is not known', `const a = \`${CDN}/\${version}/a.min.js\`;`],
    ['code that is not a module', `with (a) { loadScript('${CDN}/lib'); }`]
  ])('%s', (_, code) => {
    expect(origins(code)).toEqual([CDN]);
  });

  it('every value that a variable gets', () => {
    expect(origins(`let url = 'https://a.example.com/x'; if (b) url = 'https://b.example.com/x'; loadScript(c ? url : d || 'https://c.example.com/x');`)).toEqual([
      'https://a.example.com',
      'https://b.example.com',
      'https://c.example.com'
    ]);
  });

  it('the host as the code has it', () => {
    expect(findScriptUrls(`loadScript('https://CDN.' + 'example.com/a')`)).toEqual([{ origin: CDN, probe: 'CDN.' }]);
  });
});

describe('findScriptUrls leaves out', () => {
  it.each([
    ['a link', `const a = { url: '${CDN}/docs', script: 1 };`],
    ['a link to a script file', `a.href = '${CDN}/a.js'; b = { href: '${CDN}/a.js', 'href': '${CDN}/b.js' }; window.open('${CDN}/a.js');`],
    ['a page on GitHub', `const source = 'https://github.com/owner/repo/blob/main/a.js';`],
    ['an API', `fetch('${CDN}/api/scripts');`],
    ['a style sheet', `SPComponentLoader.loadCss('${CDN}/a.css'); loadScript;`],
    ['data', `x('${CDN}/a.json', '${CDN}/js/', '${CDN}/a.js.map');`],
    ['a sentence', `throw new Error('See ${CDN}/a.js'); x = '${CDN}/a.js is gone';`],
    ['a comment', `// loadScript('${CDN}/a.js')\nconst script = 1;`],
    ['an image', `const s = document.createElement('script'); const i = document.createElement('img'); i.src = '${CDN}/a';`],
    ['an image with the name of a script elsewhere', `function a() { const e = document.createElement('script'); } function b(e) { e.src = '${CDN}/a'; }`],
    ['an image in a block of its own', `let e = document.createElement('script'); { let e = new Image(); e.src = '${CDN}/a'; }`],
    ['getTranscript', `getTranscript('${CDN}/a'); getSubscription('${CDN}/a');`],
    ['a host that is not known', `loadScript('https://' + host + '/a.js'); loadScript(\`https://\${region}.example.com/a.js\`); loadScript(url);`],
    ['a file of the solution', `loadScript('/sites/a/b.js'); import('./chunk.js');`]
  ])('%s', (_, code) => {
    expect(origins(code)).toEqual([]);
  });

  it('a name that stands for itself', () => {
    expect(origins(`let a = b, b = a; a = a + '//x/script'; loadScript(a);`)).toEqual([]);
    const names = Array.from({ length: 60 }, (_, index) => `let a${index} = c ? a${index + 1} : a${index + 1} + a${index + 2};`);
    expect(origins(`${names.join('\n')} loadScript('//x.example.com/' + a0);`)).toEqual(['https://x.example.com']);
  });

  it('nothing silently when the code cannot be read', () => {
    expect(() => findScriptUrls(`loadScript('//a' ???`)).toThrow();
  });
});

it('reads a long text and a large file in a moment', () => {
  const long = Array.from({ length: 1500 }, (_, index) => `'part ${index} //'`).join(' + ');
  const code = `loadScript('${CDN}/a');\nx = '${CDN}/' + ${long} + '/a.js'; loadScript('${CDN}/' + ${long});\n${`var a = function (e) { e.b = "//c" + e.d; };\n`.repeat(30_000)}`;
  const start = performance.now();
  expect(origins(code)).toEqual([CDN]);
  expect(performance.now() - start).toBeLessThan(10_000);
});
