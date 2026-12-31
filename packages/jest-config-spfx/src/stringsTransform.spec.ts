import transformer from './stringsTransform';

const transform = transformer.process;

/** Runs a file as a CommonJS module. */
function load(source: string): unknown {
  const module = { exports: {} as unknown };
  const run = new Function('module', 'exports', 'require', transform(source).code);
  run(module, module.exports, (name: string) => `required ${name}`);
  return module.exports;
}

describe('the transform for strings', () => {
  it('exports what an SPFx strings file returns', () => {
    expect(load('define([], function() {\n  return { "Title": "Hello" }\n});')).toEqual({ Title: 'Hello' });
  });

  it('supports the other forms of an AMD module', () => {
    expect(load('define({ a: 1 });')).toEqual({ a: 1 });
    expect(load('define(function () { return { a: 1 }; });')).toEqual({ a: 1 });
    expect(load('define("name", [], function () { return { a: 1 }; });')).toEqual({ a: 1 });
    expect(load('define(["other"], function (other) { return { other: other }; });')).toEqual({ other: 'required other' });
    // what TypeScript writes
    expect(load('define(["require", "exports"], function (require, exports) { exports.a = 1; });')).toEqual({ a: 1 });
  });

  it('leaves a CommonJS module in a loc folder as it is', () => {
    expect(load('"use strict"; exports.a = 1;')).toEqual({ a: 1 });
    expect(load('module.exports = { a: typeof define.amd };')).toEqual({ a: 'undefined' });
  });

  it('keeps line numbers', () => {
    expect(transform('a\nb').code.split('\n')).toHaveLength(2);
  });
});
