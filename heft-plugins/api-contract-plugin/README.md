# @andrewconnell/heft-api-contract-plugin

Checks that TypeScript types match the schemas in a local OpenAPI file.

[Documentation](https://heftplugins.andrewconnell.com/plugins/api-contract/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/api-contract/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A SharePoint Framework (SPFx) web part that calls an API often has its own interfaces for what the API returns. When the API changes, TypeScript does not notice, and the web part fails in SharePoint. This plugin compares those interfaces with the OpenAPI file of the API in every build, and fails when a field is missing or has another type. It makes no network calls, reads no other API files, and generates no code. The plugin collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-api-contract-plugin
```

## Configure

Put the OpenAPI file of the API in the project, for example in `api/openapi.yaml`. Then add the task to `config/heft.json`. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "build": {
      "tasksByName": {
        "api-contract": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-api-contract-plugin",
            "options": {
              "contracts": [
                {
                  "openApiFile": "api/openapi.yaml",
                  "schema": "Order",
                  "typeFile": "src/models/IOrder.ts",
                  "type": "IOrder"
                }
              ]
            }
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `api-contract` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean`. The output has a line such as `[build:api-contract] Compared IOrder in src/models/IOrder.ts with Order in api/openapi.yaml: 7 fields`. When something differs, the build fails and names the place in your code, the path of the field, and what both sides say:

```text
src/models/IOrderLine.ts:3:3 - IOrder.lines[].price: the API says number, and the type says string (Order in api/openapi.yaml)
```

The check runs in development and production builds. While `heft start` runs, it checks again only when a type file, a file that it imports, `tsconfig.json` or the OpenAPI file changes. Files in `node_modules` are not watched.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `contracts` | `object[]` | `[]` | The pairs to compare. Without any, the plugin logs one line and checks nothing |

Each contract needs all four of these:

| Option | Type | What it does |
| --- | --- | --- |
| `openApiFile` | `string` | Path to an OpenAPI 3.0 or 3.1 file in JSON or YAML, relative to the project folder |
| `schema` | `string` | Name of the schema in `components.schemas` of the OpenAPI file |
| `typeFile` | `string` | Path to the TypeScript file that has the type, relative to the project folder |
| `type` | `string` | Name of the interface, type alias, class or enum in `typeFile`. It does not have to be exported |

An option with the wrong name or type, a file that does not exist, and a name that is not in its file fail the build.

A contract also compares everything inside the schema and the type, so `Order` covers its order lines. You do not need a contract for each of them.

### What fails the build

The plugin asks one question: does every value that the API describes fit the type?

| Difference | Result |
| --- | --- |
| The API has a field, required or optional, and the type does not | Fails |
| The type requires a field that the API does not have | Fails |
| The two have different types, such as `number` and `string` | Fails |
| The API can send `null` (`nullable`, or `null` in `type`), and the type does not have `null`. `name?: string` is not enough | Fails |
| The API lists a value in an `enum` that the type does not have | Fails |
| A date is a `Date` in the type. JSON has only text, so the type of a `date-time` is `string` | Fails |
| A field is optional in the API and required in the type. Your code can read `undefined` there, and TypeScript does not warn | Passes, and is listed |
| A `writeOnly` field is required in the type. In a response, your code reads `undefined` there | Passes, and is listed |
| A required field is only in the type, and is `any`, `unknown` or a union with `undefined` | Passes, and is listed |
| An optional field, a method or an accessor is only in the type | Passes, and is listed |
| A `readOnly` or `writeOnly` field of the API is not in the type, because one type is often for only requests or only responses. When the type has the field, it is compared | Passes, and is listed |
| The API says `string` or `number`, and the type lists values, such as `'a' \| 'b'` | Passes, and is listed |
| The type accepts more than the API sends, such as `string \| null` or one more enum value | Passes |

"Listed" means a line in the output below the one for the contract, such as `Optional in the API and required in the type, so the code can read undefined there: IOrder.comment`. Many APIs do not say which fields are required, so this does not fail the build. If the API can really leave the field out, make it optional in the type (`comment?: string`), and TypeScript finds the code that does not expect it.

**To leave a field out of the check,** declare it as `unknown`: `internalNotes?: unknown`. TypeScript then makes your code look at the value before it uses it.

### What it reads

- **OpenAPI:** 3.0 and 3.1, and 3.2, which has the schemas of 3.1. `$ref` inside the file, also in a circle, `allOf`, `oneOf`, `anyOf`, `enum`, `const`, arrays, maps (`additionalProperties`) and fields
- **TypeScript:** everything that gives a type, such as `extends`, `Partial<T>`, `Omit<T>`, unions, enums, and types from other files or packages. It uses the project's own TypeScript and `tsconfig.json`
- **Not read:** Swagger 2.0, and a `$ref` to another file or an address. These fail the build. The plugin never opens a file or an address that the OpenAPI file names
- **`oneOf` and `anyOf`:** each choice must fit a part of the union in the type, or one type that has the fields of all choices as optional fields
- **`discriminator`:** with `oneOf` or `anyOf`, the keys of its `mapping` are the values of that field in each choice. Without a `mapping`, the value is the name of the schema. When the field has an `enum` or `const` of its own, only the values that are also keys for that choice count. If none of them is a key, the values of the field count. A choice that is a union itself uses the keys of its own choices. A schema with several keys fits one part of the type for all of them, and also one part for each key. A `discriminator` on a base schema without `oneOf` or `anyOf` has no effect
- **Template literal types:** the values that the API lists must fit, such as `order-1` for `` `order-${number}` ``
- **Tuples:** OpenAPI 3.0 can say how many items a list has (`minItems` equal to `maxItems`), and what each can be, but not in which order. So `[string, number]` fits a list of two items that are `string` or `number`, and the order is listed as not checked. A tuple fails when the items of the list can be something that no part of the tuple accepts
- **Files:** `format: binary`, and `contentMediaType: application/octet-stream` in 3.1, also fit a `Blob`

### What it cannot compare

A field that the plugin cannot compare gives a warning with `not compared`, and the build passes. If that is the whole type, or the items of a type that is only a list, the build fails, because the contract would check nothing. This is also so for `unknown`, `unknown[]` and `Record<string, unknown>` as the whole type.

- The type is `any`, or the OpenAPI file does not say what a field is, such as `{ "type": "object" }` without `properties`
- `not`, `if`, `then`, `else`, `dependentSchemas`, `patternProperties`, `prefixItems`, `$dynamicRef`, `$id`, and `unevaluatedProperties` with a schema, in the OpenAPI file
- A field that `allOf` describes more than once, when no value fits all of them, such as `integer` and `string`
- Keywords without an effect: `nullable` in OpenAPI 3.1, and keywords next to a `$ref` in 3.0

Limits such as `maxLength`, `pattern` and `minimum` have no form in TypeScript, so the plugin ignores them without a message. This is also so for the text in a `format` such as `uuid`.

## Examples

Check a request and a response of the same API. In `options`:

```json
"contracts": [
  {
    "openApiFile": "api/openapi.yaml",
    "schema": "Order",
    "typeFile": "src/models/IOrder.ts",
    "type": "IOrder"
  },
  {
    "openApiFile": "api/openapi.yaml",
    "schema": "CreateOrderRequest",
    "typeFile": "src/models/INewOrder.ts",
    "type": "INewOrder"
  }
]
```

Check a generic type. A contract needs a type without parameters, so give it a name:

```ts
import type { IPage } from './IPage';
import type { IOrder } from './IOrder';

export type OrderPage = IPage<IOrder>;
```

## Troubleshooting

- **`Nothing to check. Set the "contracts" option in config/heft.json.`** The build passes. Add a contract.
- **`… the API has this field …, and the type does not. Add it to the type`** Add the field. If the code does not need it, add it as `unknown`.
- **`… the type requires this field …, and the API does not have it …`** The API removed or renamed it, or only your code uses it. Remove it, or make it optional.
- **`… the API says …, and the type says …, without …`** The last part is what the type does not accept. For `null`, add `| null`.
- **ESLint warns `Usage of "null" is deprecated except when describing legacy APIs`** The ESLint config of a new SPFx project has this rule, `@rushstack/no-new-null`. The build passes. An API that sends `null` is such a case, so turn the rule off for the files with those types.
- **`… JSON has no such type`** The type has a `Date`, `Map` or the like, and `JSON.parse` never returns one. If the code converts the data, make a type for what the API sends, and compare that one.
- **`… TypeScript cannot find this type. Check its name and its import`** TypeScript's own task also reports it.
- **`… Without a "mapping", the value is the name of the schema. …`** The OpenAPI file has a `discriminator` without a `mapping` for this schema. OpenAPI then says that the value is the name of the schema. If the API sends another value, add the `mapping` to the file.
- **`… not compared, because …`** See [What it cannot compare](https://heftplugins.andrewconnell.com/plugins/api-contract/#what-it-cannot-compare).
- **`The "openApiFile" option of contracts[0] is "…", and it is a Swagger 2.0 file …`** The first contract is number 0. Let the API write OpenAPI 3, or convert the file.
- **`… points outside the file, and this plugin reads only the OpenAPI file itself`** Bundle the files into one, for example with `npx @redocly/cli bundle`, and name the result.
- **`… components.schemas does not have it. It has …`** The name of a schema is exact, with upper and lower case.
- **`… it is generic. Name a type without parameters`** See the example above.
- **`… cannot be compared with …`** The OpenAPI file has a mistake, such as a `$ref` to something that is not there, or is too large to compare: too many choices in `oneOf` and `anyOf`, or more than 100 levels. The message has the reason.
- **`TypeScript cannot read …`** The file has a syntax error, or `tsconfig.json` is wrong.
- **`The project's TypeScript … has no API that this plugin can use.`** Use the TypeScript version that your SPFx version brings.
- **`Can be null in the API. Not compared, because strictNullChecks is off in tsconfig.json`** New SPFx projects have `strict` on. Turn on `strictNullChecks` to compare `null`.
- **The check passes, and the API returns something else.** The plugin compares the type with the file, and not with the API. Update the file when the API changes.

## FAQ

### Does the API contract plugin call my API or need network access?

No. `@andrewconnell/heft-api-contract-plugin` makes no network calls. It reads the OpenAPI file that is in the project, and never opens a file or an address that the OpenAPI file names.

The plugin compares the TypeScript type with the file, and not with the API. Update the file when the API changes.

### Does the API contract plugin generate TypeScript types from the OpenAPI file?

No. `@andrewconnell/heft-api-contract-plugin` generates no code. It compares the interfaces, type aliases, classes and enums that you wrote with the schemas in `components.schemas` of the OpenAPI file, and uses the project's own TypeScript and `tsconfig.json` to read them.

### Does the API contract plugin fail the SPFx build, or only warn?

`@andrewconnell/heft-api-contract-plugin` fails the build when a value that the API describes does not fit the type. Examples are a field of the API that the type does not have, a different type such as `number` and `string`, and a `null` that the type does not accept.

Other differences pass and are listed in the output, such as a field that is optional in the API and required in the type. A field that the plugin cannot compare gives a warning with `not compared`, and the build passes.

### Does the API contract check run in `heft start` and in production builds?

Yes. The check of `@andrewconnell/heft-api-contract-plugin` runs in development and production builds. While `heft start` runs, it checks again only when a type file, a file that it imports, `tsconfig.json` or the OpenAPI file changes. Files in `node_modules` are not watched.

### Which OpenAPI versions does the API contract plugin read?

`@andrewconnell/heft-api-contract-plugin` reads OpenAPI 3.0 and 3.1 files in JSON or YAML, and 3.2, which has the schemas of 3.1. A Swagger 2.0 file fails the build, and so does a `$ref` to another file or an address.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
