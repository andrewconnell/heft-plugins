// SPFx loads this file itself, so it must be JavaScript.
// As a project that copies the script of somebody else to dist.
const map = Buffer.from(JSON.stringify({ version: 3, sources: ['vendor.ts'], sourcesContent: ['x'.repeat(20000)], names: [], mappings: 'AAAA' })).toString('base64');

module.exports = (config) => {
  config.plugins.push({
    apply: (compiler) =>
      compiler.hooks.thisCompilation.tap('copy', (compilation) =>
        compilation.hooks.processAssets.tap({ name: 'copy', stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL }, () =>
          compilation.emitAsset('vendor.js', new compiler.webpack.sources.RawSource(`v();\n//# sourceMappingURL=data:application/json;base64,${map}\n`))
        )
      )
  });
};
