// A project that already has an analyzer of its own.
const { BundleAnalyzerPlugin } = require('webpack-bundle-analyzer');

module.exports = (config) => {
  config.plugins.push(new BundleAnalyzerPlugin({ analyzerMode: 'json', reportFilename: '../temp/own-report.json' }));
};
