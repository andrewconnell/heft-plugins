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

## Options

The package has no options of its own. Every [Jest option](https://jestjs.io/docs/configuration) works in `config/jest.config.json`. Jest warns about a name that it does not know, and stops when a value is wrong.

Your settings are combined with these:

| Setting | How yours is combined |
| --- | --- |
| `moduleNameMapper`, `transform` | Yours come first. The same key replaces the one in this package |
| `globals` | Merged |
| `setupFilesAfterEnv`, `coverageReporters` | Added |
| `collectCoverageFrom`, `testMatch`, `transformIgnorePatterns` | Replaced. The paths are in `lib-commonjs`, not in `src` |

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

Microsoft's packages include a context for tests. Put this in `src/test/startWebPart.ts`:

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

`test-api` is not documented by Microsoft, so an SPFx update can change it. It is in 1.22 and 1.24.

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
- **`Cannot use import statement outside a module`.** A package has only ES modules, as PnPjs does. Mock it with `jest.mock` and a function that returns what the test needs.
- **`Cannot find module "@andrewconnell/jest-config-spfx/react"`.** Write `/lib/react.json`. Heft does not read the `exports` of a package.
- **A test that you deleted still runs,** in SPFx 1.22. Delete `lib-commonjs`: `--clean` does not empty it there.
- **`Cannot find module '…/@jest/core/build/watch.js'` in `heft test-watch`,** in SPFx 1.24.2. That is a bug in the Heft Jest plugin that SPFx brings, and it is there without this package. Use `heft test`. In SPFx 1.22, `test-watch` works, and runs a test again when its code or its strings change.
- **`coverage threshold … not met`, and the build passes.** Heft fails a build for failing tests only. Jest prints the message when you set `coverageThreshold`.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
