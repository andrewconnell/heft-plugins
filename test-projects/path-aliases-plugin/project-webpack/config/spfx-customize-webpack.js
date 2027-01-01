const path = require('path');

module.exports = (config) => {
  config.resolve.alias['@Store/Store'] = path.resolve(__dirname, '../lib/store/OtherStore.js');
};
