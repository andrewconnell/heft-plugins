# @andrewconnell/jest-config-spfx

Jest config for SharePoint Framework projects, so that a test can import and render a real web part.

[Documentation](https://heftplugins.andrewconnell.com/plugins/jest-config-spfx/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/jest-config-spfx/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A SharePoint Framework (SPFx) project already has Jest: `npm run build` runs `heft test`, which runs every `*.test.ts` and `*.test.tsx` file in `src`. But a test that imports a web part, or only `@microsoft/sp-core-library`, stops with `Cannot find module '@msinternal/…'`. This config extends the one of SPFx, uses the same Jest, and makes these work:

- **SPFx packages.** They run as they are. Only what Microsoft does not publish is mocked
- **Localized strings,** such as `HelloWorldWebPartStrings`. A test gets the English texts of the project
- **Styles and images,** which SPFx's own config already handles: `styles.title` is `'title'`
- **Coverage.** The output gets a table, next to the reports that SPFx writes to `jest-output`
- **React,** with a second config for Testing Library

It is not a Heft plugin, and collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this package.

```bash
npm install --save-dev @andrewconnell/jest-config-spfx
```

Do not install `jest`, `jsdom` or `ts-jest`. SPFx brings Jest and jsdom, and Jest runs the JavaScript that the build writes to `lib-commonjs`.

For tests of React components, also install Testing Library. The version depends on React:

| SPFx | React | Command |
| --- | --- | --- |
| 1.24 | 18 | `npm install --save-dev @testing-library/react@16 @testing-library/dom@10 @testing-library/jest-dom` |
| 1.22 | 17 | `npm install --save-dev @testing-library/react@12 @testing-library/jest-dom` |

For another SPFx version, look at the version of `react` in `package.json`.

## Configure

Create `config/jest.config.json`. A new SPFx project does not have this file:

```json
{
  "extends": "@andrewconnell/jest-config-spfx"
}
```

With Testing Library:

```json
{
  "extends": "@andrewconnell/jest-config-spfx/lib/react.json"
}
```

If the file exists, change only `extends`. The other settings in it stay, and win over the ones in this package.

Then run `npx heft test --clean`. The output has a line that starts with `[test:jest] PASS` for each test file.

### Coming from `@voitanos/jest-preset-spfx`

This package replaces the three older presets in projects that build with Heft. A project that still builds with gulp stays on its preset until it moves to Heft.

| Old preset | `extends` in `config/jest.config.json` |
| --- | --- |
| `@voitanos/jest-preset-spfx` | `@andrewconnell/jest-config-spfx` |
| `@voitanos/jest-preset-spfx-react15`, `@voitanos/jest-preset-spfx-react16` | `@andrewconnell/jest-config-spfx/lib/react.json` |

1. Uninstall the preset and the Jest that you installed for it. For the React 16 preset:

   ```bash
   npm uninstall @voitanos/jest-preset-spfx-react16 jest
   ```

1. Install this package, and Testing Library if you use React. See [Install](#install).
1. In `config/jest.config.json`, remove `preset` and `rootDir`, and add `extends` with the value from the table.
1. In `package.json`, set the `test` script to `heft test --clean`, and remove `test:watch`. The preset made both call its own Jest.
1. Rename `*.spec.ts` and `*.spec.tsx` files to `*.test.ts` and `*.test.tsx`. SPFx's config runs only `*.test` files, so the others are skipped without a message.
1. Remove `import 'jest'` from the tests. The presets' examples have it, and `jest` is no longer installed.
1. Rewrite tests that use Enzyme with Testing Library, and delete their snapshots. Enzyme is not included. See [Test a component](#test-a-component).
1. If your CI reads the reports, change the paths. They move from `temp/test` to `jest-output`, where the test results are in `JUnit.xml`, and coverage is in Cobertura format instead of lcov.

## Options

The package has no options of its own. Every [Jest option](https://jestjs.io/docs/configuration) works in `config/jest.config.json`. Jest warns about a name that it does not know, and stops when a value is wrong.

Your settings are combined with these:

| Setting | How yours is combined |
| --- | --- |
| `moduleNameMapper`, `transform` | Yours come first. The same key replaces the one in this package |
| `globals` | Merged |
| `setupFiles`, `setupFilesAfterEnv`, `coverageReporters` | Added |
| `collectCoverageFrom`, `roots`, `testMatch`, `transformIgnorePatterns` | Replaced. The paths are in `lib-commonjs`, not in `src` |
| `resolver` | Replaced. The one in this package finds the localized strings, so a project with its own loses them |
| `testEnvironmentOptions` | Replaced as a whole. To set `url`, also repeat `"customExportConditions": ["require", "node", "umd"]` from SPFx's config |

### What is mocked

SPFx imports packages that are not on npm. Those are mocked, and no other package is:

| Package | In a test |
| --- | --- |
| `@msinternal/sp-telemetry` and other logging | Does nothing |
| `@msinternal/ecs-flight`, `@msinternal/utilities-features` | Every feature flag of SharePoint is off |
| `@msinternal/odsp-core-bundle` | Has SPFx's error class. Experiments are off |
| `@ms/office-ui-fabric-react-bundle` | Is `@fluentui/react`, which is the public package |
| Every other `@msinternal/…` and `@ms/…` | Can be imported. It throws an error that names the function when SPFx calls it |

The config also sets two constants that exist only in a build: `DEBUG` is `false`, and `DEPRECATED_UNIT_TEST` is `true`, which tells SPFx that no SharePoint page starts it.

### Replace a mock

For one test file, use `jest.mock` or `jest.spyOn` as with any module. SPFx's dialogs need a SharePoint page, for example:

```ts
import { Dialog } from '@microsoft/sp-dialog';

const alert = jest.spyOn(Dialog, 'alert').mockResolvedValue();
```

Write `jest.mock` above the imports, because nothing moves it there: Jest runs the output of the build as it is.

For all tests, map the package to a file of your own, in `src/test/telemetryMock.ts`:

```json
{
  "extends": "@andrewconnell/jest-config-spfx",
  "moduleNameMapper": {
    "^@msinternal/sp-telemetry$": "<rootDir>/lib-commonjs/test/telemetryMock.js"
  }
}
```

## Examples

### Render a web part

Microsoft's packages include a context for tests. The code below also imports `@microsoft/sp-page-context`, which a new project does not list in `package.json`. Add it with the exact version of your other SPFx packages:

```bash
npm install --save-dev --save-exact @microsoft/sp-page-context@1.24.2
```

Without it, the build works with npm only by chance, and fails with pnpm. Put this in `src/test/startWebPart.ts`:

```ts
import { PageContext } from '@microsoft/sp-page-context';
import type { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import { MockWebPartContext, MockWebPartContextParameters } from '@microsoft/sp-webpart-base/dist/test-api';

/** Gives a web part a context and properties, as a page would. Returns the element that it renders into. */
export async function startWebPart<TProperties extends {}>(
  webPart: BaseClientSideWebPart<TProperties>,
  properties: TProperties
): Promise<HTMLElement> {
  const parameters = new MockWebPartContextParameters();
  // what the web part reads from this.context.pageContext
  const pageContext = { user: { displayName: 'Ada' } } as unknown as PageContext;
  parameters.parentServiceScope.provide(PageContext.serviceKey, pageContext);

  new MockWebPartContext(parameters).initialize(webPart);
  Object.defineProperty(webPart, 'properties', { value: properties });
  // eslint-disable-next-line dot-notation
  await webPart['onInit']();
  return parameters.domElement;
}
```

`test-api` is not documented by Microsoft, so an SPFx update can change it. It is in 1.22 and 1.24. In 1.22, its `statusRenderer` is empty, so a web part that calls `displayLoadingIndicator`, `clearLoadingIndicator` or `renderError` on it fails in a test.

Test a web part without a framework:

```ts
import { startWebPart } from '../../test/startWebPart';
import HelloWorldWebPart from './HelloWorldWebPart';

it('shows its description', async () => {
  const webPart = new HelloWorldWebPart();
  const element = await startWebPart(webPart, { description: 'my text' });
  webPart.render();
  expect(element.querySelector('strong')!.textContent).toBe('my text');
});
```

Test a web part with React, with `react.json`:

```tsx
import '@testing-library/jest-dom';
import { act, within } from '@testing-library/react';
import { startWebPart } from '../../test/startWebPart';
import HelloWorldWebPart from './HelloWorldWebPart';

it('shows its description', async () => {
  const webPart = new HelloWorldWebPart();
  const element = await startWebPart(webPart, { description: 'my text' });
  document.body.appendChild(element);
  act(() => webPart.render());
  expect(within(element).getByText('my text')).toBeVisible();
  act(() => webPart.dispose());
});
```

The first import gives TypeScript the types of matchers such as `toBeVisible`. The config loads the matchers.

### Mock a request to SharePoint

A test has no `Request`, so the `get` of `SPHttpClient` and `HttpClient` throws `Request is not defined`, also when the test sets `window.fetch`. Mock the client:

```ts
import { SPHttpClient, type SPHttpClientResponse } from '@microsoft/sp-http';
import { startWebPart } from '../../test/startWebPart';
import ListWebPart from './ListWebPart';

it('shows the lists', async () => {
  const response = { ok: true, json: async () => ({ value: [{ Title: 'Tasks' }] }) };
  const get = jest.spyOn(SPHttpClient.prototype, 'get').mockResolvedValue(response as SPHttpClientResponse);

  const webPart = new ListWebPart();
  const element = await startWebPart(webPart, {});
  webPart.render();

  expect(get).toHaveBeenCalledTimes(1);
  expect(element.textContent).toContain('Tasks');
});
```

This mocks the client before `onInit` runs. When the web part sends its request later, `jest.spyOn(webPart.context.spHttpClient, 'get')` after `startWebPart` works too.

### Mock PnPjs

PnPjs has only ES modules, which this Jest cannot load. Mock each of its imports with a function that returns what the test needs, also the ones without a name:

```ts
jest.mock('@pnp/sp', () => ({ spfi: jest.fn(), SPFx: jest.fn() }));
jest.mock('@pnp/sp/webs', () => ({}));
jest.mock('@pnp/sp/lists', () => ({}));
jest.mock('@pnp/sp/items', () => ({}));

import type { BaseComponentContext } from '@microsoft/sp-component-base';
import { spfi } from '@pnp/sp';
import { getTitles } from './tasks';

it('returns the titles', async () => {
  const items = jest.fn().mockResolvedValue([{ Title: 'Write tests' }]);
  const web = { lists: { getByTitle: () => ({ items }) } };
  (spfi as jest.Mock).mockReturnValue({ using: () => ({ web }) });
  expect(await getTitles({} as BaseComponentContext)).toEqual(['Write tests']);
});
```

Here, `getTitles` in `tasks.ts` calls `spfi().using(SPFx(context)).web.lists.getByTitle('Tasks').items()`.

### Test a component

```tsx
import '@testing-library/jest-dom';
import * as React from 'react';
import { render, screen } from '@testing-library/react';
import { Greeting } from './Greeting';

it('greets', () => {
  render(<Greeting name="Ada" />);
  expect(screen.getByRole('heading', { name: 'Hello Ada' })).toBeInTheDocument();
});
```

## Troubleshooting

- **`"…" is in a Microsoft package that is not on npm`.** The code under test uses a part of SPFx that cannot run outside SharePoint. Mock the SPFx module that calls it, which is in the stack trace. See [Replace a mock](#replace-a-mock).
- **`No strings for "…"`.** `localizedResources` in `config/config.json` points to a file that does not exist. The path starts with `lib/`, and the file must be in a folder named `loc`.
- **`needs Testing Library`.** Install it, or extend `@andrewconnell/jest-config-spfx` without `/lib/react.json`.
- **`Unexpected token 'export'`, or `Cannot use import statement outside a module`.** A package has only ES modules, such as `@pnp/sp`, `@pnp/spfx-controls-react` and `@pnp/spfx-property-controls`. Mock it as in [Mock PnPjs](#mock-pnpjs).
- **`Request is not defined`.** See [Mock a request to SharePoint](#mock-a-request-to-sharepoint).
- **`Cannot read properties of undefined (reading 'loadCss')`, or `'loadScript'`.** `SPComponentLoader` needs a SharePoint page. Mock it with `jest.spyOn`.
- **`TS2307: Cannot find module '@microsoft/sp-page-context'`.** Add the package, as in [Render a web part](#render-a-web-part).
- **`Cannot find module "@andrewconnell/jest-config-spfx/react"`.** Write `/lib/react.json`. Heft does not read the `exports` of a package.
- **A test that you deleted still runs,** in SPFx 1.22. Delete `lib-commonjs`: `--clean` does not empty it there.
- **`Cannot find module '…/@jest/core/build/watch.js'` in `heft test-watch`,** in SPFx 1.24.2. That is a bug in the Heft Jest plugin that SPFx brings, and it is there without this package. Use `heft test`. In SPFx 1.22, `test-watch` works, and runs every test again after a change to the code or the strings.
- **`coverage threshold … not met`, and the build passes.** Heft fails a build for failing tests only. Jest prints the message when you set `coverageThreshold`.

## FAQ

### Why does a Jest test that imports an SPFx web part fail with a missing module error?

A SharePoint Framework (SPFx) project already has Jest, but a test that imports a web part, or only `@microsoft/sp-core-library`, stops with `Cannot find module '@msinternal/…'`. SPFx imports packages that Microsoft does not publish on npm.

`@andrewconnell/jest-config-spfx` is a Jest config that extends the one of SPFx and mocks those packages, so that a test can import and render a real web part.

### Do I need to install Jest, jsdom or ts-jest to test an SPFx project?

No. SPFx brings Jest and jsdom, and `@andrewconnell/jest-config-spfx` uses that same Jest. Jest runs the JavaScript that the build writes to `lib-commonjs`, so do not install `ts-jest` either. The tests run with `heft test`.

### Does this Jest config mock the SPFx packages?

No. With `@andrewconnell/jest-config-spfx`, the SPFx packages run as they are. Only the packages that Microsoft does not publish on npm are mocked, such as `@msinternal/sp-telemetry`, and no other package is.

To replace a mock for one test file, use `jest.mock` or `jest.spyOn` as with any module.

### Can I test React components in an SPFx project with Testing Library?

Yes. `@andrewconnell/jest-config-spfx` has a second config for Testing Library. Set `extends` in `config/jest.config.json` to `@andrewconnell/jest-config-spfx/lib/react.json`, and install Testing Library in the version that fits the project's React. The config loads the matchers, such as `toBeVisible`.

### Does this package replace the Voitanos Jest presets for SPFx?

Yes, in projects that build with Heft. `@andrewconnell/jest-config-spfx` replaces `@voitanos/jest-preset-spfx`, `@voitanos/jest-preset-spfx-react15` and `@voitanos/jest-preset-spfx-react16`. A project that still builds with gulp stays on its preset until it moves to Heft.

Enzyme is not included, so tests that use it are rewritten with Testing Library.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
