// A plugin with a compilation of its own, as some webpack plugins have, and an
// error only in there. Heft does not report it.
module.exports = (config, _taskSession, _heftConfiguration, webpack) => {
  config.plugins.push({
    apply(compiler) {
      compiler.hooks.make.tapAsync('parent', (compilation, done) => {
        const child = compilation.createChildCompiler('child', {});
        child.hooks.thisCompilation.tap('child', (inner) => {
          inner.errors.push(new webpack.WebpackError('The child compilation failed'));
        });
        child.runAsChild(() => done());
      });
    }
  });
};
