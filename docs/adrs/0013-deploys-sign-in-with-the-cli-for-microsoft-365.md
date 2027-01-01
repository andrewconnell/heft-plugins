---
number: "0013"
title: App catalog deploys sign in with the CLI for Microsoft 365
status: Accepted
---

# App catalog deploys sign in with the CLI for Microsoft 365

## Context

The app catalog plugin (#32) needs a token that SharePoint's app catalog API accepts, on a developer's computer and on a build server. The approved options have nothing about signing in.

- The token must be for the tenant's own SharePoint address. A Microsoft Graph token does not work
- It needs `AllSites.FullControl` for a person, or `Sites.FullControl.All` for an app
- From January 31, 2027, Microsoft plans that an app without a person also needs `SharePointTenantSettings.ReadWrite.All`, of Office 365 SharePoint Online, to upload to the tenant app catalog. Site app catalogs and people are not affected. See [Microsoft's page](https://learn.microsoft.com/sharepoint/dev/spfx/tenant-app-catalog-app-only-permissions)
- Without a person, SharePoint wants an app that proves itself with a certificate or a federated identity, not with a client secret

### Options considered

**Option 1: ask the CLI for Microsoft 365 for a token (chosen)**

- Pros: Microsoft's page about the API names this CLI. It is documented for a person (browser, device code) and for a build server (certificate, federated identity, managed identity). `m365 util accesstoken get --resource` is documented for a SharePoint address. No option, dependency or secret in the project
- Cons: one more tool to install, and it needs an Entra app of the organization

**Option 2: ask the Azure CLI**

- Pros: many people have it
- Cons: we found no Microsoft page that supports it for SharePoint's app catalog, and what its app may do in SharePoint cannot be set by the user

**Option 3: a library such as `@azure/identity`, or a token in an environment variable**

- Pros: no other tool
- Cons: the library needs an app and tenant id, so new options. A token in a variable is a secret that the user must create, renew and protect

**Option 4: let `m365 spo app add` and `deploy` do the work**

- Pros: less code
- Cons: its errors are text for people, so the plugin could not say what went wrong, or be sure that no secret is in what it prints

## Decision

Option 1. The plugin runs `m365 util accesstoken get --resource <address> --new --output text`, and calls the API itself.

- The plugin keeps the token in memory, and never prints what the CLI writes. The CLI saves its sign-in and tokens in files in the home folder, as it does for every command
- `siteUrl` must be an address in SharePoint Online, so that a token cannot go elsewhere
- When there is no token, the build fails and says to run `m365 login`

## Consequences

**Positive**

- The same setup works on a computer and on a build server
- Another sign-in can be added later without changing the options

**Trade-offs**

- The plugin depends on a command of a community tool. Microsoft gives no support for it
- On a build server, the app needs wide rights in the tenant
- Tests use a fake CLI. Only a live check proves that a real token works

## References

- Issue: #32
- [Application Lifecycle Management APIs](https://learn.microsoft.com/sharepoint/dev/apis/alm-api-for-spfx-add-ins)
- [`m365 login`](https://pnp.github.io/cli-microsoft365/cmd/login) and [`m365 util accesstoken get`](https://pnp.github.io/cli-microsoft365/cmd/util/accesstoken/accesstoken-get)
