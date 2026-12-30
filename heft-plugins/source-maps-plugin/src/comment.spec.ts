import { commentOf, hasInlineMap, readFolderUrl, setComment, urlOf } from './comment.js';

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
    expect(commentOf(code)).toBeUndefined();
    expect(setComment('a.js', code, 'a.js.map')).toBe(`${code}\n//# sourceMappingURL=a.js.map`);
  });

  it('keeps minified code that writes such a comment, in one line', () => {
    const code = 'const f=u=>"//# sourceMappingURL="+u;const g="//# sourceMappingURL=x";run(f,g)';
    expect(commentOf(code)).toBeUndefined();
    expect(setComment('a.js', code, 'a.js.map')).toBe(`${code}\n//# sourceMappingURL=a.js.map`);
  });

  it('finds the comment at the end of a large bundle', () => {
    const code = 'a();'.repeat(100_000);
    expect(commentOf(code)).toBeUndefined();
    expect(commentOf(setComment('a.js', code, 'a.js.map'))).toBe('a.js.map');
  });
});

describe('hasInlineMap', () => {
  const data = `data:application/json;charset=utf-8;base64,${'eyJ2'.repeat(10_000)}`;

  it('finds a map in the comment, or in the text of a module', () => {
    expect(hasInlineMap(`a();\n//# sourceMappingURL=${data}`)).toBe(true);
    expect(commentOf(`a();\n//# sourceMappingURL=${data}`)).toBe(data);
    expect(hasInlineMap(`eval("a();//# sourceMappingURL=${data}\\n");b();`)).toBe(true);
  });

  it('ignores a file name, and code that creates such a comment', () => {
    expect(hasInlineMap('a();\n//# sourceMappingURL=a.js.map')).toBe(false);
    expect(hasInlineMap('f("sourceMappingURL=data:application/json;charset=utf-8;base64,"+btoa(x))')).toBe(false);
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
