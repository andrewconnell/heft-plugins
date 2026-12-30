import { readDeclared } from './declared.js';

describe('readDeclared', () => {
  it.each([
    ['https://cdn.example.com', 'https://cdn.example.com'],
    ['https://cdn.example.com/', 'https://cdn.example.com'],
    ['HTTPS://CDN.example.com', 'https://cdn.example.com'],
    ['cdn.example.com', 'https://cdn.example.com'],
    ['*.example.com', 'https://a.b.example.com'],
    ['https://*.example.com', 'https://cdn.example.com'],
    ['http://cdn.example.com', 'http://cdn.example.com'],
    ['http://cdn.example.com', 'https://cdn.example.com'],
    ['https://cdn.example.com:443', 'https://cdn.example.com'],
    ['https://cdn.example.com:8443', 'https://cdn.example.com:8443'],
    ['localhost:4321', 'https://localhost:4321'],
    ['https://bücher.example', 'https://xn--bcher-kva.example']
  ])('%s covers %s', (text, origin) => {
    expect(readDeclared(text).covers(origin)).toBe(true);
  });

  it.each([
    ['https://cdn.example.com', 'https://example.com'],
    ['https://cdn.example.com', 'http://cdn.example.com'],
    ['cdn.example.com', 'http://cdn.example.com'],
    ['cdn.example.com', 'https://cdn.example.com:8443'],
    ['*.example.com', 'https://example.com'],
    ['*.example.com', 'https://badexample.com'],
    ['example.com', 'https://cdn.example.com']
  ])('%s does not cover %s', (text, origin) => {
    expect(readDeclared(text).covers(origin)).toBe(false);
  });

  it.each([
    ['https://cdn.example.com/npm/', /more than an origin/],
    ['cdn.example.com/npm', /more than an origin/],
    ['https://cdn.example.com/*', /more than an origin/],
    ['https://cdn.example.com?x', /more than an origin/],
    ['*', /not an origin/],
    ['https://*', /not an origin/],
    ["'self'", /not an origin/],
    ["'unsafe-inline'", /not an origin/],
    ['https:', /not an origin/],
    ['data:', /not an origin/],
    ['ftp://cdn.example.com', /not an origin/],
    ['cdn.*.com', /not an origin/],
    ['https://cdn.example.com:99999', /not an origin/],
    ['', /not an origin/],
    ['a.example.com b.example.com', /not an origin/],
    ['*.com', /allows too much/]
  ])('refuses %j, and names the option', (text, reason) => {
    expect(() => readDeclared(text)).toThrow(reason);
    expect(() => readDeclared(text)).toThrow(`The "declared" option has "${text}"`);
  });
});
