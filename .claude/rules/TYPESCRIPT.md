# TypeScript Only

Every file this repo maintains is TypeScript, except where a tool accepts only JavaScript. Today that is `eslint.config.js` in SPFx projects, `commitlint.config.js`, SPFx's `loc/*.js` files, and `common/scripts/`, which Rush generates.

## Plugins

- `src/` compiles to `lib/` with Heft. Packages are ESM (`"type": "module"`), and relative imports end in `.js`
- `strict: true`, always
- Data from outside the plugin (plugin options, parsed JSON, environment variables, process output) is typed `unknown` or as a declared interface, and narrowed before use
- `any` only with a comment that says why narrowing is not worth it

## Repo tooling

- Scripts are `.mts` files in `scripts/`, run directly with `node scripts/foo.mts`. Node.js strips the types, so there is no build step
- Use only syntax that Node.js can strip: no `enum`, `namespace` or constructor parameter properties
- Use Node.js built-ins only in `scripts/`. The repo root has no `package.json`, so scripts have no dependencies to install
- Tests are `scripts/*.test.mts`, run with `node --test`
