// Lets "heft start" end by itself, without a browser and without the
// development certificate. SPFx runs this file after the plugin.
const { mkdirSync, readFileSync, existsSync, writeFileSync } = require('node:fs');
const { get } = require('node:https');
const { createServer } = require('node:net');
const { createContext, runInContext } = require('node:vm');

const read = (url) =>
  new Promise((resolve, reject) => {
    get(url, { rejectUnauthorized: false }, (response) => {
      let text = '';
      response.on('data', (part) => (text += part));
      response.on('end', () => resolve({ status: response.statusCode, text }));
    }).on('error', reject);
  });

// The debug manifests, in the way that a page gets them: from the address in
// its query. Then the script of each component, from the first address that
// its manifest has.
async function check(page) {
  const file = new URL(page).searchParams.get('debugManifestsFile');
  // SPFx writes http here when config/serve.json has no "https". The dev
  // server has only https.
  const { text } = await read(file.replace(/^http:/, 'https:'));
  const context = { URL, define: () => {}, document: { currentScript: { tagName: 'SCRIPT', src: file } }, location: { search: '' } };
  context.self = context.window = context;
  runInContext(text, createContext(context));
  const result = { page, file, origins: {}, missing: [], scripts: 0 };
  for (const { alias, loaderConfig } of context.debugManifests.getManifests()) {
    const { internalModuleBaseUrls: [base], entryModuleId, scriptResources } = loaderConfig;
    result.origins[new URL(base).origin] = (result.origins[new URL(base).origin] ?? 0) + 1;
    const { path, defaultPath } = scriptResources[entryModuleId];
    const script = typeof path === 'string' ? path : path?.path ?? path?.default ?? defaultPath?.path ?? defaultPath;
    const answer = await read(new URL(script, base)).catch((error) => ({ status: error.code }));
    result.scripts += 1;
    if (answer.status !== 200) result.missing.push(`${alias} ${new URL(script, base)} ${answer.status}`);
  }
  return result;
}

module.exports = (webpackConfiguration) => {
  const config = [].concat(webpackConfiguration)[0];
  const { devServer } = config;
  if (!devServer) return;
  // When the plugin does not see that the port is in use, the server starts.
  setTimeout(() => {
    console.error('heft start did not end');
    process.exit(0);
  }, 120_000).unref();

  // A certificate that webpack-dev-server makes for itself. Nothing trusts it.
  devServer.server = 'https';
  const page = devServer.open;
  devServer.open = false;

  if (existsSync('config/port-to-set.txt')) devServer.port = Number(readFileSync('config/port-to-set.txt', 'utf8'));
  if (existsSync('config/port-to-hold.txt')) {
    // Not the address that the dev server would use where "localhost" is ::1.
    createServer().listen(Number(readFileSync('config/port-to-hold.txt', 'utf8')), '127.0.0.1');
  }

  let started;
  const listening = new Promise((resolve) => (started = resolve));
  devServer.onListening = started;
  config.plugins.push({
    apply: (compiler) =>
      compiler.hooks.done.tap('test', () => {
        // Not awaited, because webpack's task waits for this hook.
        void listening
          .then(() => check(page))
          .catch((error) => ({ error: error.stack }))
          .then((result) => {
            mkdirSync('temp', { recursive: true });
            writeFileSync('temp/served.json', JSON.stringify(result, undefined, 2));
            console.log('The test has ended heft start');
            process.exit(0);
          });
      }),
  });
};
