// Webpack fails this build itself, after it wrote every bundle.
module.exports = (config) => {
  config.performance = { hints: 'error', maxAssetSize: 1 };
};
