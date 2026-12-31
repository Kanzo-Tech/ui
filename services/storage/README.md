# Storage

A credential that opens **one prefix** of a workspace's storage — to read and list it, or to write
under it — **for an hour**, in [Iceberg REST's `StorageCredential`](https://github.com/apache/iceberg/blob/main/open-api/rest-catalog-open-api.yaml)
form. It is what Unity Catalog and Polaris vend for a table, narrowed (writing never deletes and
does not read), for any prefix an application decides a person may open.

```http
POST /v1/credentials
x-forwarded-access-token: <the person's Keycloak access token>

{
  "location": "s3://bucket/graphs/graph-42/",
  "access": "write",
  "credential": { "aws": { "roleArn": "arn:aws:iam::123:role/keasy", "externalId": "…", "region": "eu-west-1" } }
}
```

```json
{ "storage-credentials": [{ "prefix": "s3://bucket/graphs/graph-42/", "config": { "s3.access-key-id": "…", "s3.session-token": "…" } }] }
```

`credential` is Unity Catalog's **storage credential**: a cloud identity the workspace created for
the deployment to act as, with no path and no key — exactly one of

| Cloud | `credential` | The workspace trusts the deployment by |
|---|---|---|
| AWS (and S3-compatible) | `{ "aws": { "roleArn", "externalId"?, "region", "stsEndpoint"?, "s3Endpoint"? } }` | a trust policy naming the deployment's principal and the external ID |
| Azure (ADLS Gen2) | `{ "azure": { "tenantId", "clientId" } }` | a federated credential on its app registration naming the deployment's issuer and subject |
| Google Cloud Storage | `{ "gcp": { "serviceAccount" } }` | `roles/iam.serviceAccountTokenCreator` on the service account for the deployment's |

The application keeps each workspace's credentials and **external locations** (a path and the
credential that reaches it, with who may read and write files there) and sends the credential with
each ask. Nothing about a workspace is configured here. The service refuses (`storage/path`) a
`location` in another cloud than the credential's, a whole bucket, and one that names a `.`, a `..`
or an empty segment; a credential naming no one cloud is `storage/credential`.

`POST /v1/validate` `{ credential }` answers 204 when the deployment can act as the
credential (the role assumed, the app signed into, the service account impersonated) — Unity
Catalog's *Validate*. `GET /v1/identity` answers what a workspace's cloud is told to trust:
`{ aws?: { principalArn }, azure?: { issuer, subject, audience }, gcp?: { serviceAccount } }`, each
cloud the deployment has an identity in.

## Nothing here signs

| Store | What opens the prefix | Done by |
|---|---|---|
| S3 and S3-compatible | AssumeRole with a session policy | `@aws-sdk/client-sts` |
| Azure (ADLS Gen2) | a user delegation SAS over the directory | `@azure/storage-file-datalake` |
| Google Cloud Storage | a Credential Access Boundary on the impersonated service account's token | `google-auth-library` |

The service chooses the scope and names the keys (`src/vend.ts`). Its authority is the
**deployment's identity** — the AWS default chain, `DefaultAzureCredential`, Google's ADC — which the
workspace's credential trusts. No key of the workspace's is stored or sent.

## Who may call it

An application's **server**, after its own permission check, on the `kanzo-storage` network that
only it joins. It forwards the person's access token as the edge forwarded it; the service verifies
it against the realm (`@kanzo-tech/auth/server`) and names the person in the cloud's audit log
(`RoleSessionName`). Whether this person may open this path is the application's decision: the
service holds no permissions of its own and no workspace's configuration, and asks no membership,
since a guest reading a graph someone shared with them belongs to no workspace here.

## Running it

```sh
AUTH_ISSUER=https://id.example/realms/kanzo AUTH_CLIENT_ID=my-app \
docker compose -f compose.yaml up -d --wait
```

`compose.dev.yaml` publishes :8090 and uses the application's development store's user in place
of the deployment's identity (`dev/dev.env`); the application's development credential names that
store's endpoints (`stsEndpoint`, `s3Endpoint`).

Each release publishes the image to `ghcr.io/kanzo-tech/keasy-storage`, for `linux/amd64` and
`linux/arm64`, tagged with the release's version (`0.50.2`, and `0.50` for a stable one): the same
number as `@kanzo-tech/ui`, so an application pins the two together. `compose.yaml` builds it from
this repository instead.
