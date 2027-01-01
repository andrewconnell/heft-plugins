# Runbook: add @andrewconnell/heft-api-contract-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a check to every build that compares TypeScript types with the schemas in an OpenAPI file that is in the project.

It ends with a working build and an open pull request. It does not merge, deploy, download an OpenAPI file, or change types, unless the person asks for that.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.
1. Find the OpenAPI file. Search the project, without `node_modules`, for `.json`, `.yaml` and `.yml` files with `openapi` or `swagger` at the top. If there is none, stop and ask the person for it. Do not download one, or write one from the types.
1. The file has `openapi` with a version that starts with `3.`, and `components.schemas`. If it has `swagger: "2.0"`, stop: the person must get an OpenAPI 3 file.
1. Find the types. Search `src` for the code that calls the API, and for the interface or type that it gives to the response or the request. Match each one with a schema by its fields, and not only by its name.

## Ask the person first

- Which pairs of schema and type must match? Show the pairs that you found. If nobody can confirm them, stop here: change nothing, and hand back the list of pairs. Suggest the types of data that the API sends or receives, and not the ones that the code builds itself
- Only if step 4 finds differences: fix the types, or leave a field out as `unknown`? The OpenAPI file can be old too, so ask which side is right. Suggest fixing the types

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-api-contract-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`, with one item in `contracts` for each pair that the person confirmed. All paths start at the project folder. If the file exists, add only the `api-contract` entry and keep everything else. If it does not, create it:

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

   Check: the file is valid JSON, and every task that was there before is still there.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: the output has one line for each contract, such as `[build:api-contract] Compared IOrder in src/models/IOrder.ts with Order in api/openapi.yaml: 7 fields`, and the build passes. Three other results are possible:

   - An error that starts with `The "…" option of contracts[…]`: fix the option.
   - An error that names a field: the plugin works and found a difference. Ask the person, as above. Do not change a type to `any` to pass.
   - A warning with `not compared`: the build passes. Note it for the hand back.

1. Prove that it catches a problem. In one of the type files, rename a field of a compared type that the API has, and run the same build again. Check: the build fails, and a `[build:api-contract]` line names the old name with `the API has this field`. Other tasks can fail too, because code uses the field.
1. Undo that change, and run the build once more. Check: the result is the same as in step 4, and `git status` does not list the type file unless the person asked for a fix in it.
1. Run the project's production build, which is usually `npm run build`. Check: it passes.
1. Commit `package.json`, the lockfile, `config/heft.json`, and the types that the person asked you to fix. Push, and open a pull request.

## Undo

If the change is a commit of its own, revert it and install again. Otherwise:

1. Remove the `api-contract` task from `config/heft.json`. Delete the file if you created it and nothing else is in it.
1. `npm uninstall @andrewconnell/heft-api-contract-plugin`
1. `npx heft build --clean`. Check: it passes, with no `[build:api-contract]` lines.

## Hand back

- The pull request link
- The pairs that are compared, and types of the API that are not, with the reason
- The differences on the first build, and what was done about each one
- Lines below a contract, such as `Optional in the API and required in the type, so the code can read undefined there`, and warnings with `not compared`
- That the OpenAPI file must be updated when the API changes, because the plugin does not call the API
- Anything you skipped, and why
