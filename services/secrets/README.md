# Secrets

OpenBao, holding **the keys that encrypt an application's secrets, never the secrets**. Its
[Transit](https://openbao.org/docs/secrets/transit/) engine keeps one key per workspace,
`ws-<organization id>`, and one per person, `user-<sub>`; the application's server sends it a
secret and keeps the ciphertext in its own row, in its own database, under that database's
isolation. The key never leaves OpenBao, every decrypt is in its audit log with the identity that
asked, a key rotates by version without touching a row, and deleting `ws-<id>` makes every secret of
that workspace unreadable at once.

## Run it

From `services/`:

```sh
docker compose -f compose.dev.yaml up -d --wait auth-postgres secrets   # OpenBao on :8200, on identity's Postgres
docker compose -f compose.dev.yaml up secrets-access                    # its access, applied
secrets/scripts/verify.sh                                               # the contract below, restart included
docker compose -f compose.dev.yaml down -v                              # gone, with the platform's database
```

## The contract

The application's server, on the `kanzo-secrets` network, calls `http://secrets:8200`.

**Logging in.** The server presents its workload token — on Kubernetes, its service account's token
projected with `audience: openbao`; in development, `server.jwt` in the `kanzo-secrets-tokens`
volume — and gets an OpenBao token for an hour:

```http
POST /v1/auth/workload/login
{ "role": "server", "jwt": "<the file's contents, read again at each login>" }
→ { "auth": { "client_token": "…", "lease_duration": 3600 } }
```

The file is rotated under it (the kubelet does, and the development issuer every ten minutes, each
token living an hour), so it is read at each login, never once at start. No secret stands between
the server and OpenBao: OpenBao trusts the token's issuer by OIDC discovery.

**Sealing and opening**, with `X-Vault-Token: <client_token>`:

```http
POST /v1/transit/encrypt/ws-<id>     { "plaintext": "<base64>" }   → { "data": { "ciphertext": "vault:v1:…" } }
POST /v1/transit/decrypt/ws-<id>     { "ciphertext": "vault:v1:…" } → { "data": { "plaintext": "<base64>" } }
```

The same for `user-<sub>`. The first encrypt that names a key makes it. The ciphertext names its key
version and is what the row keeps; a ciphertext opens only under the key that sealed it.

**Erasing** a workspace's (or a person's) secrets:

```http
POST   /v1/transit/keys/ws-<id>/config   { "deletion_allowed": true }
DELETE /v1/transit/keys/ws-<id>
```

**Refused:** any key outside `ws-*` and `user-*`, reading or exporting key material, and anything
outside Transit. **Unavailable:** if OpenBao does not answer, what needs a secret fails with a
notice and nothing else does — the application's to draw.

Until a person's token names a single workspace (M10), the server is the identity and its policy
covers every key; then a mount that trusts Keycloak binds `ws-<id>` to the token's organization
([`access/main.tf`](access/main.tf) says what changes).

## How it is made

| What | Where | When |
|---|---|---|
| Listener, storage, audit device | [`openbao.hcl`](openbao.hcl) | every start |
| The seal | `compose.yaml`'s `secrets-seal` config: the static key from `SECRETS_UNSEAL_KEY` | every start |
| The `workload` mount, its issuer, the `provision` identity | `openbao.hcl`'s `initialize` | the first start of an empty storage |
| Transit, the server's role and policy | [`access/`](access/), Terraform, applied as `provision` | every `up` (`secrets-access`) |
| The `openbao` database and role on Keycloak's Postgres | `compose.yaml`'s `secrets-db` | every `up` |

No root token outlives initialization and none is stored: `initialize` runs with one that OpenBao
revokes when it finishes, and everything after it is applied as `provision`, a workload like the
server, whose policy manages Transit, the server's policy and its role, and decrypts nothing.
`openbao.hcl` says why the split, and what would fold it back.

A deployment sets the values `compose.yaml` lists, with no default: the database password, the
unseal key, the issuer of its workload tokens (a cluster's service-account issuer) and the two
workloads' subjects (`system:serviceaccount:<namespace>:<name>`). A deployment with a cloud KMS
replaces the `secrets-seal` config with that KMS's seal stanza.

**Backup** is Postgres's: OpenBao keeps its state in the `openbao` database, encrypted under its
barrier, and that state is small — keys, policies, one mount. Restoring it needs the unseal key,
which is not in Postgres; keep it where the deployment keeps its other root secrets. A dump of the
application's database restored without OpenBao's, or with OpenBao's from before a key existed,
holds ciphertext nothing opens.
