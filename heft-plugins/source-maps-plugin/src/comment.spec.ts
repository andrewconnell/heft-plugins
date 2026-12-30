import { commentOf, hasOwnMap, readFolderUrl, setComment, urlOf } from './comment.js';

describe('setComment', () => {
  it('adds the comment as the last line', () => {
    expect(setComment('a.js', 'run();', 'a.js.map')).toBe('run();\n//# sourceMappingURL=a.js.map');
    expect(setComment('a.css', 'a{}', 'a.css.map')).toBe('a{}\n/*# sourceMappingURL=a.css.map */');
  });

  it('replaces a comment that is there', () => {
    expect(setComment('a.js', 'run();\n//# sourceMappingURL=a.js.map\n', 'https://x/a.js.map')).toBe(
      'run();\n//# sourceMappingURL=https://x/a.js.map'
    );
    expect(setComment('a.css', 'a{}\n/*# sourceMappingURL=a.css.map*/', 'b')).toBe('a{}\n/*# sourceMappingURL=b */');
  });

  it('keeps code that mentions the comment', () => {
    const code = 'const text = "//# sourceMappingURL=x";\nrun(text);';
    expect(commentOf('a.js', code)).toBeUndefined();
    expect(setComment('a.js', code, 'a.js.map')).toBe(`${code}\n//# sourceMappingURL=a.js.map`);
  });

  it('keeps minified code that writes such a comment, in one line', () => {
    const code = 'const f=u=>"//# sourceMappingURL="+u;const g="//# sourceMappingURL=x";run(f,g)';
    expect(commentOf('a.js', code)).toBeUndefined();
    expect(setComment('a.js', code, 'a.js.map')).toBe(`${code}\n//# sourceMappingURL=a.js.map`);
  });

  it('finds the comment at the end of a large bundle', () => {
    const code = 'a();'.repeat(100_000);
    expect(commentOf('a.js', code)).toBeUndefined();
    expect(commentOf('a.js', setComment('a.js', code, 'a.js.map'))).toBe('a.js.map');
  });

  // Cutting any of these at the comment would leave broken code.
  it.each([
    ['a.js', 'f(1);\n/*! lib, see //# sourceMappingURL=x.map */'],
    ['a.js', 'f(1);\n/*!\n * lib\n//# sourceMappingURL=x.map\n*/'],
    ['a.js', 'f(1);\n/*!\n//# sourceMappingURL=x.map*/'],
    ['a.js', 'f(1);\n/*!\n//# sourceMappingURL=*/'],
    ['a.js', 'f(/\\/*# sourceMappingURL=(.*)/.exec(u))'],
    ['a.js', 'f(/[*//# sourceMappingURL=]+/.exec(u))'],
    ['a.js', 'f(`\n//# sourceMappingURL=x.map`)'],
    ['a.js', 'f(`\n//# sourceMappingURL=x.map\n`)'],
    ['a.js', 'f(1);\n/*# sourceMappingURL=x.map */'],
    ['a.js', 'var sourceMappingURL;\n//#\nsourceMappingURL=x'],
    ['a.js', 'f(1); //# sourceMappingURL=x.map'],
    ['a.css', '.a{b:url(//# sourceMappingURL=x)}'],
    ['a.css', '.a{b:url(\n//# sourceMappingURL=x\n)}'],
    ['a.css', '.a{}\n//# sourceMappingURL=x'],
    ['a.css', '.a{} /*# sourceMappingURL=x */']
  ])('leaves other text alone (%s, %j)', (file, code) => {
    expect(commentOf(file, code)).toBeUndefined();
    const text = setComment(file, code, 'new.map');
    expect(text.startsWith(`${code}\n`)).toBe(true);
    expect(commentOf(file, text)).toBe('new.map');
  });

  it('finds a comment before a license, and does not cut the license', () => {
    for (const [file, comment] of [
      ['a.js', '//# sourceMappingURL=x.map'],
      ['a.css', '/*# sourceMappingURL=x.map */']
    ] as const) {
      const code = `f\n${comment}\n/*! lib ** MIT */\n/* two */`;
      expect(commentOf(file, code)).toBe('x.map');
      const text = setComment(file, code, 'new.map');
      expect(text.startsWith(code)).toBe(true);
      expect(commentOf(file, text)).toBe('new.map');
    }
    expect(commentOf('a.js', 'f\n//# sourceMappingURL=x.map\n// one // two\ng()')).toBeUndefined();
  });

  it('reads many comments fast', () => {
    const code = `f\n//# sourceMappingURL=x.map\n${'// a '.repeat(5_000)}\n${'/* * a */ '.repeat(5_000)}\ng()`;
    expect(commentOf('a.js', code)).toBeUndefined();
  });
});

describe('hasOwnMap', () => {
  const data = `data:application/json;charset=utf-8;base64,${'eyJ2'.repeat(10_000)}`;

  it('finds a map in the comment', () => {
    expect(hasOwnMap('a.js', `a();\n//# sourceMappingURL=${data}`)).toBe(true);
    expect(hasOwnMap('a.css', `a{}\n/*# sourceMappingURL=${data}*/`)).toBe(true);
    expect(hasOwnMap('a.js', `a();\n//# sourceMappingURL=${data}\n/*! MIT */`)).toBe(true);
  });

  it('finds the maps that webpack puts in the text of the modules', () => {
    const module = `eval("a();//# sourceURL=[module]\\n//# sourceMappingURL=${data}\\n//# sourceURL=webpack-internal:///1\\n");b();`;
    expect(hasOwnMap('a.js', module)).toBe(true);
  });

  it('finds a map that is not at the end when the devtool puts it there', () => {
    const code = `a();\n//# sourceMappingURL=${data}\nb();`;
    expect(hasOwnMap('a.js', code, 'inline-source-map')).toBe(true);
    expect(hasOwnMap('a.js', code, 'hidden-source-map')).toBe(false);
    expect(hasOwnMap('a.js', 'a();', 'inline-source-map')).toBe(false);
  });

  it('ignores a file name, code that creates such a comment, and a map in the text of a library', () => {
    expect(hasOwnMap('a.js', 'a();\n//# sourceMappingURL=a.js.map')).toBe(false);
    expect(hasOwnMap('a.js', 'f("sourceMappingURL=data:application/json;charset=utf-8;base64,"+btoa(x))')).toBe(false);
    expect(hasOwnMap('a.js', `addStyle(".a{}\\n/*# sourceMappingURL=${data} */");b();`)).toBe(false);
    expect(hasOwnMap('a.js', `addStyle(\`.a{}\n/*# sourceMappingURL=${data} */\`);b();`)).toBe(false);
  });
});

describe('urlOf', () => {
  it('encodes names, and keeps folders', () => {
    expect(urlOf('chunks/a b#1.js.map', 'https://x/maps/')).toBe('https://x/maps/chunks/a%20b%231.js.map');
    expect(urlOf('a.js.map')).toBe('a.js.map');
  });
});

describe('readFolderUrl', () => {
  it('takes an address with or without a slash at the end', () => {
    expect(readFolderUrl('https://maps.example.com')).toBe('https://maps.example.com/');
    expect(readFolderUrl('https://maps.example.com/one/')).toBe('https://maps.example.com/one/');
    expect(readFolderUrl('http://localhost:8080/one two')).toBe('http://localhost:8080/one%20two/');
  });

  it.each([
    ['maps/', 'is not a full address'],
    ['file:///maps', 'must start with https:// or http://'],
    ['https://maps.example.com/?sig=not-a-secret', 'must not have a "?" or "#"'],
    ['https://maps.example.com/#', 'must not have a "?" or "#"'],
    ['https://me:not-a-secret@maps.example.com/', 'must not have a user name or password']
  ])('refuses %s, and does not repeat it', (value, reason) => {
    expect(() => readFolderUrl(value)).toThrow(`The "sourceMappingUrl" option ${reason}`);
    expect(() => readFolderUrl(value)).not.toThrow('not-a-secret');
  });
});
