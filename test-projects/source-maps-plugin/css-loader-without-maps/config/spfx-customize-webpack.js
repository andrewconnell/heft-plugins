// SPFx loads this file itself, so it must be JavaScript.
// The project adds its own rule for style sheets, and the web part has one.
module.exports = (config) => {
  config.module.rules.unshift({ test: /\.pcss$/, use: [{ loader: 'css-loader', options: { sourceMap: false } }] });
  for (const [name, entry] of Object.entries(config.entry)) {
    const { import: modules, ...more } = typeof entry === 'string' || Array.isArray(entry) ? { import: entry } : entry;
    // The last module of an entry is the one that it exports.
    config.entry[name] = { ...more, import: ['./config/own.pcss', ...[modules].flat()] };
  }
};
