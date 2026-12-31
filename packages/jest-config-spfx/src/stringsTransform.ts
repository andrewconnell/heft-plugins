// SPFx's files with localized strings are AMD modules, and Jest runs
// CommonJS. This gives them a `define` that exports what they return. It
// adds no line, so that line numbers stay right.
const DEFINE =
  'var define = function () {' +
  ' var last = arguments[arguments.length - 1], names = Array.isArray(arguments[arguments.length - 2]) ? arguments[arguments.length - 2] : [];' +
  ' var given = { require: require, exports: exports, module: module };' +
  ' var load = function (name) { return Object.prototype.hasOwnProperty.call(given, name) ? given[name] : require(name); };' +
  " var result = typeof last === 'function' ? last.apply(undefined, names.map(load)) : last;" +
  ' if (result !== undefined) module.exports = result;' +
  ' }; ';

// a default export, because that is what Jest takes from an ES module
export default {
  process: (source: string): { code: string } => ({ code: DEFINE + source }),
};
