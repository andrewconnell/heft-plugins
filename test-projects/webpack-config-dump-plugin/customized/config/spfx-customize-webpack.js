// SPFx runs this file after every other change to the config.
class BuildLabelPlugin {
  constructor(label) {
    this.label = label;
  }
  apply() {}
}

module.exports = (config, _taskSession, _heftConfiguration, webpack) => {
  config.externals.push(function pickExternal(_data, callback) {
    callback();
  });
  config.plugins.push(
    new webpack.DefinePlugin({ TEST_ENDPOINT: JSON.stringify('https://example.com/endpoint') }),
    new BuildLabelPlugin(`built with ${process.env.TEST_DEPLOY_TOKEN}`)
  );
};
