// A case is one command. This makes a production build write what
// `heft build` without --production leaves in release/ for SPFx to pack:
// webpack's development mode, and no hash in the names.
module.exports = (config) => {
  config.mode = 'development';
  config.optimization = { ...config.optimization, minimize: false, nodeEnv: false };
  config.output.filename = config.output.filename.replace('_[contenthash]', '');
};
