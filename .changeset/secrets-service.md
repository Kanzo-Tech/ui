---
---

**Secrets, a new platform service** (`services/secrets`): OpenBao holding one key per workspace (`ws-<organization id>`) and per person (`user-<sub>`) in Transit, never the secrets. The application's server logs in with its workload token (a Kubernetes service account's, projected with `audience: openbao`), seals a secret and keeps the ciphertext in its own database; deleting `ws-<id>` erases that workspace's secrets. It stores its state in an `openbao` database on identity's Postgres and unseals itself on a restart. The contract is its README.

`services/compose.yaml` and `services/compose.dev.yaml` now include it. What a deployment that includes `services/compose.yaml` must now set, with no default: `SECRETS_DB_PASSWORD`, `SECRETS_UNSEAL_KEY` (32 bytes, `openssl rand -base64 32`), `SECRETS_ISSUER` (the workload tokens' issuer, by OIDC discovery), `SECRETS_PROVISION_SUBJECT` and `SECRETS_SERVER_SUBJECT`. Development needs nothing: `secrets/dev/dev.env` has its values, and the server reads `server.jwt` from the `kanzo-secrets-tokens` volume.
