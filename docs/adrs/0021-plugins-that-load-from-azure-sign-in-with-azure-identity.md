---
number: "0021"
title: Plugins that load values from Azure sign in with Azure Identity
status: Accepted
approval_date: 2027-01-01
---

# Plugins that load values from Azure sign in with Azure Identity

## Context

The Key Vault plugin (#33) needs a token and then one GET request for each secret. The App Configuration plugin (#34) needs the same for settings. Both put values in the environment of the build, where other tasks must find them in time.

- The sign-in must work on a developer's computer and on a build server, without a key in the project
- The value of a secret must never be in the output, also not in an error
- Tested on SPFx 1.22.2 and 1.24.2: Heft runs all tasks in one process. A variable that one task sets is there for later tasks, for `config/spfx-customize-webpack.js` and for Jest

### Options considered for the sign-in

**Option 1: `DefaultAzureCredential` of `@azure/identity` (chosen)**

- Pros: Microsoft's own library. Finds the Azure CLI, a managed identity, a workload identity and the `AZURE_` variables. No option needed
- Cons: about 30 packages more in the project

**Option 2: run `az account get-access-token`**

- Pros: no dependency
- Cons: needs the Azure CLI everywhere, also on a build server that has an identity of its own

### Options considered for the request

**Option A: `fetch` (chosen)**

- Pros: the answer with the secret stays in the plugin's own code. No more packages
- Cons: the plugin has its own waits, and does not find the tenant of the vault by itself. It names the tenant in the message

**Option B: `@azure/keyvault-secrets`**

- Pros: Microsoft's own library. Finds the tenant
- Cons: the answer with the secret passes through a library with its own errors and log, which this repo cannot check at each update. More packages, for one GET request

### Options considered for the address of the vault

- Only the suffixes of Microsoft's clouds (chosen). Tests replace `fetch` in their own process
- A variable or hidden option that allows another address for tests. Rejected: it would also let a user, or somebody who can change the environment, send the token elsewhere

## Decision

Options 1 and A. The task runs in the `check-env` phase of ADR [0010](0010-checks-before-the-build-get-their-own-phase.md), and the env-validator task gets `"taskDependencies": ["key-vault"]`.

- Messages never hold the text of an answer or of an error from a library
- The modules for the sign-in, the request and the environment know nothing about Key Vault, so that #34 can take them over

## Consequences

**Positive**

- The same setup works on a computer and on a build server
- The env-validator plugin can check variables that came from Azure

**Trade-offs**

- Every later task and package in the build can read the values, as with any environment variable
- `heft package-solution` is another process, and does not have the variables
- The person must add `taskDependencies` by hand. Without it, the check runs too early and fails
- A new Azure cloud needs a new version of the plugin
- Tests use a fake `az` and a fake vault. Only a live check proves that a real sign-in works

**Follow-up**

- #34 decides whether the shared modules become a package. It did: they are copies that a check keeps the same. See ADR [0026](0026-plugins-share-code-as-checked-copies.md)

## References

- Issues: #33, #34
- [Credential chains in the Azure Identity library](https://learn.microsoft.com/azure/developer/javascript/sdk/authentication/credential-chains)
- [Get Secret](https://learn.microsoft.com/rest/api/keyvault/secrets/get-secret/get-secret)
