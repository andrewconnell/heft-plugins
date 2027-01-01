const path = require('path');

module.exports = (config) => {
  config.resolve.alias['@settings$'] = path.resolve(__dirname, '../lib/patchedSettings.js');
  return config;
};
