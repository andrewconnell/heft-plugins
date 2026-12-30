// SPFx runs this file after every other change to the config.
module.exports = (config, _taskSession, _heftConfiguration, webpack) => {
  config.plugins.push(new webpack.DefinePlugin({ APP_LABEL: JSON.stringify('their-value') }));
};
