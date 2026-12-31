# ── The members service's credential ─────────────────────────────────────────
#
# One client with a service account and no flow, for ../members: the realm credential that changes an
# organization's members and reads the realm's people. It lives in that service alone, so no
# application holds a realm-wide credential (keasy #239). The service checks the caller's own token
# for the organization, and for its manager role, before it uses this.
#
# Why a credential at all: FGAP v2 has `manage` and `view` on an organization and nothing on its
# members or groups, so a Keycloak token cannot delegate "manage acme's members" to acme's owner.
# What would reverse it: Keycloak adding permissions on an organization's members. Then the owner's
# own token does it, and this client and the service go.
#
# What it holds, and why each, measured on Keycloak 26.8: `view-organizations` and
# `manage-organizations` for the organization's members, groups and invitations; `view-users` for
# listing members (403 without it) and finding a person by address; `manage-users` for creating an
# outside collaborator's account and for group membership.
resource "keycloak_openid_client" "members" {
  realm_id    = keycloak_realm.kanzo.id
  client_id   = "kanzo-members"
  name        = "kanzo-members"
  description = "The platform's members service (services/auth/members). No sign-in: a service account."

  access_type                  = "CONFIDENTIAL"
  service_accounts_enabled     = true
  standard_flow_enabled        = false
  direct_access_grants_enabled = false
  # Its token carries only the roles below (the scope mappings), not every role its account could
  # hold: Keycloak deprecates full scope, and the admin API authorizes on what the token carries.
  full_scope_allowed = false

  # Write-only, so the secret never reaches state; its digest is the version that rotates it.
  client_secret_wo         = var.members_client_secret
  client_secret_wo_version = sha256(var.members_client_secret)
}

data "keycloak_openid_client" "realm_management" {
  realm_id  = keycloak_realm.kanzo.id
  client_id = "realm-management"
}

locals {
  members_roles = toset(["view-organizations", "manage-organizations", "view-users", "manage-users"])
}

data "keycloak_role" "members" {
  for_each = local.members_roles

  realm_id  = keycloak_realm.kanzo.id
  client_id = data.keycloak_openid_client.realm_management.id
  name      = each.value
}

resource "keycloak_generic_role_mapper" "members" {
  for_each = local.members_roles

  realm_id  = keycloak_realm.kanzo.id
  client_id = keycloak_openid_client.members.id
  role_id   = data.keycloak_role.members[each.value].id
}

resource "keycloak_openid_client_service_account_role" "members" {
  for_each = local.members_roles

  realm_id                = keycloak_realm.kanzo.id
  service_account_user_id = keycloak_openid_client.members.service_account_user_id
  client_id               = data.keycloak_openid_client.realm_management.id
  role                    = each.value
}
