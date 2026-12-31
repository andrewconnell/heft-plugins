import { findScriptUrls, originOf } from './scriptUrls.js';

const origins = (code: string): string[] => [...new Set(findScriptUrls(code).map(({ origin }) => origin))].sort();
const CDN = 'https://cdn.example.com';

const FONT = 'https://fonts.example.com/css?family=Roboto';
const LINK = `const link = document.createElement('link'); link.href`;
const SCRIPT = `const script = document.createElement('script'); script.src`;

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
    ['a template string for ES5', `loadScript("${CDN}/lib?key=".concat(key));`],
    ['a longer one', `s = document.createElement('script'); s.src = "${CDN}/lib?key=".concat(key, "&v=").concat(v);`],
    ['one that starts with a constant', `var A = '${CDN}'; loadScript("".concat(A, "/lib").concat(b));`],
    ['a script file in a template string for ES5', `var a = "${CDN}/".concat(version, "/a.min.js");`],
    ['a tag in a template string for ES5', `x.innerHTML = "<script src=\\"${CDN}/lib?".concat(a, "\\"></").concat("script>");`],
    ['a list of addresses with one more', `var a = urls.concat('${CDN}/a.js');`],
    ['a spread argument for ES5', `loadScript.apply(void 0, ['${CDN}/lib']);`],
    ['settings that are spread for ES5', `React.createElement("script", __assign({ src: "${CDN}/lib" }, props));`],
    ['settings that are spread', `Object.assign(document.createElement('script'), { ...more, src: '${CDN}/lib' });`],
    ['a default value for ES5', `function f(url) { if (url === void 0) { url = '${CDN}/lib'; } loadScript(url); }`],
    ['a destructured default for ES5', `function f(_a) { var _b = _a === void 0 ? {} : _a, _c = _b.q, q = _c === void 0 ? '${CDN}/lib' : _c; loadScript(q); }`],
    ['optional chaining for ES5', `var C = { url: '${CDN}/lib' }; loadScript((_a = C) === null || _a === void 0 ? void 0 : _a.url); var _a;`],
    ['a static field', `class A { static URL = '${CDN}/lib'; f() { loadScript(A.URL); } }`],
    ['a static field for ES5', `var A = (function () { function A() {} A.prototype.f = function () { loadScript(A.URL); }; A.URL = '${CDN}/lib'; return A; }());`],
    ['a static field for ES5, outside the class', `var A = (function () { function A() {} A.URL = '${CDN}/lib'; return A; }()); loadScript(A.URL);`],
    ['a field in an arrow function for ES5', `var A = (function (_super) { function A() { var _this = _super.call(this) || this; _this.url = '${CDN}/lib'; return _this; } A.prototype.f = function () { var _this = this; x(function () { return loadScript(_this.url); }); }; return A; }(B));`],
    ['a field of a parent class', `class A { url = '${CDN}/lib'; } class B extends A { f() { loadScript(this.url); } }`],
    ['an object', `const C = { url: '${CDN}/lib' }; loadScript(C.url);`],
    ['an object in an object', `const C = Object.freeze({ a: { url: '${CDN}/lib' } }); loadScript(C.a['url']);`],
    ['an object that is filled later', `const C = {}; C.url = '${CDN}/lib'; loadScript(C.url);`],
    ['an object that is taken apart', `const C = { url: '${CDN}/lib' }; const { url, b: { c } } = C; loadScript(url);`],
    ['an enum', `var U; (function (U) { U["Map"] = "${CDN}/lib"; })(U || (U = {})); loadScript(U.Map);`],
    ['a helper', `function add(url) { const s = document.createElement('script'); s.src = url; } add('${CDN}/lib');`],
    ['a helper with the address in second place', `const add = (id, url) => { loadScript(url + '?id=' + id); }; add('a', '${CDN}/lib');`],
    ['a method', `class A { add(url) { loadScript(url); } f() { this.add('${CDN}/lib'); } }`],
    ['a method for ES5', `var A = (function () { function A() {} A.prototype.add = function (url) { loadScript(url); }; A.prototype.f = function () { var _this = this; x(function () { return _this.add("${CDN}/lib?a=".concat(b)); }); }; return A; }());`],
    ['a static method', `class A { static add(url) { loadScript(url); } } A.add('${CDN}/lib');`],
    ['a constructor', `class A { constructor(base) { this.base = base; } f() { loadScript(this.base + '/lib'); } } new A('${CDN}');`],
    ['a function that is called where it is written', `(function (tag, base) { var e = document.createElement(tag); e.src = base + 'lib'; })('script', '${CDN}/');`],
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

  it('every address that a helper is called with', () => {
    const calls = Array.from({ length: 40 }, (_, index) => `add('https://h${index}.example.com/lib');`);
    expect(origins(`function add(url) { loadScript(url); } ${calls.join(' ')}`)).toHaveLength(40);
  });

  it.each([
    ['a script file of a helper for more than scripts', `function load(url, type) { if (type === 'css') { ${LINK} = url; } else { ${SCRIPT} = url; } } load('${FONT}', 'css'); load('${CDN}/a.js?v=1', 'js');`],
    ['a helper that takes an element which is there', `function add(url, id) { let e = document.getElementById(id); if (e) return; e = document.createElement('script'); e.src = url; } add('${CDN}/lib', 'a');`],
    ['a variable that is cleared', `function add(url) { let e = document.createElement('script'); e.src = url; e = null; e = void 0; e = undefined; } add('${CDN}/lib');`],
    ['a helper for scripts next to one for style sheets', `function css(url) { ${LINK} = url; } function js(url) { ${SCRIPT} = url; } css('${FONT}'); js('${CDN}/lib');`],
    ['a function expression that calls itself', `var q = function t(u) { loadScript(u); t('${CDN}/a'); };`]
  ])('%s', (_, code) => {
    expect(origins(code)).toEqual([CDN]);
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
    ['a link that is set as an attribute', `a.setAttribute('href', '${CDN}/a.js'); $(a).attr('href', "${CDN}/".concat(b, "/a.js"));`],
    ['another field of an object', `const C = { api: '${CDN}/api', url: '/lib' }; loadScript(C.url);`],
    ['a field of another class', `class A { url = '${CDN}/api'; } class B { url = '/lib'; f() { loadScript(this.url); } }`],
    ['a field of another class for ES5', `var A = (function () { function A() { this.url = '${CDN}/api'; } return A; }()); var B = (function () { function B() { this.url = '/lib'; } B.prototype.f = function () { loadScript(this.url); }; return B; }());`],
    ['a helper for more than scripts', `function set(e, url) { e.src = url; } set(new Image(), '${CDN}/a'); set(document.createElement('script'), '/lib');`],
    ['a helper that makes any element', `function make(tag, url) { const e = document.createElement(tag); e.src = url; } make('img', '${CDN}/a'); make('script', '/lib');`],
    ['another argument of a helper', `function add(url, help) { loadScript(url); } add('/lib', '${CDN}/docs');`],
    ['a style sheet that goes through a helper', `function add(url) { if (css) { l.href = url; } else { s = document.createElement('script'); s.src = url; } } add('${CDN}/a.css?v=1');`],
    ['a function with the same name elsewhere', `function f() { function add(url) { loadScript(url); } } function g(add) { add('${CDN}/a'); }`],
    ['getTranscript', `getTranscript('${CDN}/a'); getSubscription('${CDN}/a');`],
    ['a host that is not known', `loadScript('https://' + host + '/a.js'); loadScript(\`https://\${region}.example.com/a.js\`); loadScript(url);`],
    ['a file of the solution', `loadScript('/sites/a/b.js'); import('./chunk.js');`],
    ['a style sheet of a helper for both', `function load(url, type) { if (type === 'css') { ${LINK} = url; } else { ${SCRIPT} = url; } } load('${FONT}', 'css');`],
    ['a style sheet in a template string', `function load(url, type) { if (type === 'css') { ${LINK} = \`\${url}&v=1\`; } else { ${SCRIPT} = \`\${url}&v=1\`; } } load('${FONT}', 'css');`],
    ['a style sheet in a template string for ES5', `function load(url, type) { if (type === 'css') { ${LINK} = "".concat(url, "&v=1"); } else { ${SCRIPT} = "".concat(url, "&v=1"); } } load('${FONT}', 'css');`],
    ['a style sheet in a local variable', `function load(url, type) { const full = url + '&v=1'; if (type === 'css') { ${LINK} = full; } else { ${SCRIPT} = full; } } load('${FONT}', 'css');`],
    ['a style sheet in a local variable of one branch', `function load(url, type) { if (type === 'css') { const a = url; ${LINK} = a; } else { const b = url; ${SCRIPT} = b; } } load('${FONT}', 'css');`],
    ['a style sheet that a method changes', `function load(url, type) { if (type === 'css') { ${LINK} = url.trim(); } else { ${SCRIPT} = url; } } load('${FONT}', 'css');`],
    ['a style sheet as an attribute', `function load(url, type) { if (type === 'css') { l.setAttribute('href', url); } else { ${SCRIPT} = url; } } load('${FONT}', 'css');`],
    ['a style sheet in settings', `function load(url, css) { return css ? h.createElement('link', { href: url }) : h.createElement('script', { src: url }); } load('${FONT}', true);`],
    ['a style sheet of a class', `class A { constructor(url) { this.url = url; } css() { ${LINK} = this.url; } js() { ${SCRIPT} = this.url; } } new A('${FONT}').css();`],
    ['a style sheet of a helper that calls two others', `function css(a) { ${LINK} = a; } function js(b) { ${SCRIPT} = b; } function load(url, isCss) { isCss ? css(url) : js(url); } load('${FONT}', true);`],
    ['a style sheet of a helper that calls a package', `function load(url, isCss) { if (isCss) SPComponentLoader.loadCss(url); else SPComponentLoader.loadScript(url); } load('${FONT}', true);`],
    ['a style sheet as HTML', `function load(url, css) { document.write(css ? '<link rel="stylesheet" href="' + url + '">' : '<script src="' + url + '"><\\/script>'); } load('${FONT}', true);`],
    ['a style sheet as HTML in a template string', `function load(url, css) { if (css) a.innerHTML = \`<link href="\${url}">\`; else { ${SCRIPT} = url; } } load('${FONT}', true);`],
    ['a style sheet as CSS', `function load(url, css) { if (css) a.textContent = "@import url(".concat(url, ")"); else { ${SCRIPT} = url; } } load('${FONT}', true);`],
    ['an image of a helper for both', `function add(url, isImage) { if (isImage) { new Image().src = url; } else { ${SCRIPT} = url; } } add('${CDN}/pixel?id=1', true);`],
    ['an image in a template string', `function add(url, isImage) { if (isImage) { const i = new Image(); i.src = \`\${url}&v=1\`; } else { ${SCRIPT} = \`\${url}&v=1\`; } } add('${CDN}/pixel?id=1', true);`],
    ['an image in a local variable', `function add(url, isImage) { const full = url; if (isImage) { const i = document.createElement('img'); i.setAttribute('src', full); } else { ${SCRIPT} = full; } } add('${CDN}/pixel?id=1', true);`],
    ['one variable for an image or a script', `function add(url, isImage) { const e = isImage ? document.createElement('img') : document.createElement('script'); e.src = url; } add('${CDN}/pixel?id=1', true);`],
    ['one variable for both, in a template string', `function add(url, isImage) { let e; if (isImage) e = new Image(); else e = document.createElement('script'); e.src = \`\${url}&v=1\`; } add('${CDN}/pixel?id=1', true);`],
    ['one variable for both, and a local variable', `function add(url, isImage) { const full = url; const e = document.createElement(isImage ? 'img' : 'script'); e.src = full; } add('${CDN}/pixel?id=1', true);`],
    ['a field of another minified class', `var A=function(){function e(){this.url="${CDN}/api"}return e.prototype.a=function(){},e}(),B=function(){function e(){this.url="/lib"}return e.prototype.f=function(){loadScript(this.url)},e}();`],
    ['a function expression with the name of another function', `function t(u) { loadScript(u); } var q = function t(u) { fetch(u); t('${CDN}/a'); }; (function t(u) { fetch(u); t('${CDN}/b'); })('/c');`]
  ])('%s', (_, code) => {
    expect(origins(code)).toEqual([]);
  });

  it('a name that stands for itself', () => {
    expect(origins(`let a = b, b = a; a = a + '//x/script'; loadScript(a);`)).toEqual([]);
    expect(origins(`const a = {}; a.x = a.x || a; a.y = a.x.y; function f(b) { loadScript(b); f(b + a.y); f(f); } f(a.x); loadScript(this.z); this.z = this.z;`)).toEqual([]);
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
