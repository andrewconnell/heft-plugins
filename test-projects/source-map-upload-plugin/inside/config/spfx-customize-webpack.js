// SPFx loads this file itself, so it must be JavaScript.
// The web part gets a map of its own, and a script that it loads has its map inside.
module.exports = (config) => {
  config.devtool = false;
  // SPFx's minifier drops the maps.
  config.optimization = { ...config.optimization, minimize: false };
  // The other script loads later, as with a dynamic import in the web part.
  // The last module of an entry is the one that it exports.
  for (const [name, entry] of Object.entries(config.entry)) {
    const { import: modules, ...more } = typeof entry === 'string' || Array.isArray(entry) ? { import: entry } : entry;
    config.entry[name] = { ...more, import: ['./config/lazy.js', ...[modules].flat()] };
  }
  config.plugins.push({
    apply: (compiler) => {
      const { SourceMapDevToolPlugin } = compiler.webpack;
      new SourceMapDevToolPlugin({ exclude: /other/, filename: '[file].map', append: false }).apply(compiler);
      new SourceMapDevToolPlugin({ include: /other/ }).apply(compiler);
    }
  });
};
