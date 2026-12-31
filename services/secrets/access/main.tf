# What the application's server may do with OpenBao, and nothing it may not.
#
# Transit holds one key per workspace, `ws-<organization id>`, and one per person, `user-<sub>`.
# The key never leaves OpenBao: the server sends a secret and keeps the ciphertext, in its own row
# of its own database, under that database's isolation. Deleting `ws-<id>` makes every secret of
# that workspace unreadable at once, which is its cryptographic erasure.
resource "vault_mount" "transit" {
  path        = "transit"
  type        = "transit"
  description = "One key per workspace (ws-<id>) and per person (user-<sub>)."
}

# Until a person's token names one workspace (M10), the server is the identity, and its policy
# covers every key of both kinds. A key is made by the first encrypt that names it (`create` on
# encrypt), and erased by setting `deletion_allowed` and deleting it. No export, no backup, no
# read of key material: the key type is not exportable and nothing here asks for it.
#
# What would reverse it: the per-workspace token (M10). Then a second role on a mount that trusts
# Keycloak binds each key to the token's organization, and this policy narrows to what only the
# server does — erasing a workspace — or goes.
resource "vault_policy" "server" {
  name   = "server"
  policy = <<-POLICY
    path "${vault_mount.transit.path}/encrypt/ws-*"   { capabilities = ["create", "update"] }
    path "${vault_mount.transit.path}/decrypt/ws-*"   { capabilities = ["update"] }
    path "${vault_mount.transit.path}/encrypt/user-*" { capabilities = ["create", "update"] }
    path "${vault_mount.transit.path}/decrypt/user-*" { capabilities = ["update"] }
    path "${vault_mount.transit.path}/keys/ws-*"      { capabilities = ["update", "delete"] }
    path "${vault_mount.transit.path}/keys/user-*"    { capabilities = ["update", "delete"] }
  POLICY
}

resource "vault_jwt_auth_backend_role" "server" {
  backend         = "workload"
  role_name       = "server"
  role_type       = "jwt"
  user_claim      = "sub"
  bound_audiences = ["openbao"]
  bound_subject   = var.server_subject
  token_policies  = [vault_policy.server.name]
  token_ttl       = 3600
}
