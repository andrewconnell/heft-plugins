// Webpack cannot build the web part.
module.exports = (config) => {
  config.module.rules.push({ test: /HelloWorldWebPart\.js$/, use: 'missing-loader' });
};
