// Another plugin that fails the build after webpack, as ADR 0009 describes. It
// is first in the list, so its error is there before the report is written.
const guard = {
  apply: (compiler) =>
    compiler.hooks.done.tap('guard', (stats) => {
      stats.compilation.errors.push(new Error('bundle too big'));
    })
};

module.exports = (config) => {
  config.plugins.unshift(guard);
};
