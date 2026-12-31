---
"@kanzo-tech/shared": minor
---

**The storage service no longer reads `STORAGE_LOCATIONS` or `AUTH_ORGANIZATION`: the application sends the workspace's storage credential with each ask.** A credential is Unity Catalog's: one cloud identity the workspace trusts the deployment as, with no path and no key — `{ aws: { roleArn, externalId?, region, stsEndpoint?, s3Endpoint? } }`, `{ azure: { tenantId, clientId } }` (an app registration with a federated credential) or `{ gcp: { serviceAccount } }` (impersonated). `POST /v1/credentials` now takes `{ location, access, credential }`, and asks no membership of the token: whether the person may open the path is the application's decision, a guest reading a graph shared with them included. The application keeps its external locations and decides the path lies in one. Two routes are new: `POST /v1/validate` `{ credential }` (204 when the deployment can act as it) and `GET /v1/identity` (what a workspace's cloud is told to trust).

To upgrade: drop `STORAGE_LOCATIONS` and `AUTH_ORGANIZATION` from the service's environment, and send `credential` in each request. A request naming a location in another cloud than its credential's is `storage/path`; one whose credential names no one cloud is the new `storage/credential`.
