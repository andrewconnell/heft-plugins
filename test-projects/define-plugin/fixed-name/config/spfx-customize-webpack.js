// Without a hash in its name, so that the case can name the bundle.
module.exports = (config) => {
  config.output.filename = '[name].js';
};
