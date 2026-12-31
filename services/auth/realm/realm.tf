# ONE realm for the whole platform. If each application had its own, the same
# person would be a different user in each, and there would be nothing for an
# organization to mean across applications. Applications are OIDC clients
# (modules/app); the tenants are the organizations.
resource "keycloak_realm" "kanzo" {
  realm        = var.realm
  enabled      = true
  display_name = "Kanzo"

  # The whole tenant model. Without it there is no `organization` client scope,
  # no organization groups, and no `organization` claim.
  organizations_enabled = true

  registration_allowed     = false
  login_with_email_allowed = true

  # Short access tokens because they are bearer credentials that no one can
  # revoke mid-life; the refresh token is the thing with a session behind it.
  access_token_lifespan    = "5m"
  sso_session_idle_timeout = "30m"
  sso_session_max_lifespan = "10h"

  # No refresh token rotation. RFC 9700 §2.2.2: "Refresh tokens for public clients
  # MUST be sender-constrained or use refresh token rotation"; for confidential
  # clients, "refresh tokens ... can only be used by the client for which they
  # were issued". Every application here is CONFIDENTIAL (applications.tf), and
  # its refresh token lives in auth-proxy's store, never in a browser. Rotation
  # with no reuse bought nothing against that and broke sessions: oauth2-proxy
  # renews on the browser request's context (pkg/middleware/stored_session.go),
  # so a navigation that cancels the request leaves Keycloak having rotated the
  # token and the proxy without the new one; its next try was a reuse, and
  # Keycloak revoked the session. The session is still bounded by the idle and
  # absolute lifetimes above, and a sign-out still revokes it.
  # *What would reverse it:* a PUBLIC client in this realm. Keycloak sets
  # rotation for the whole realm only, so that client takes DPoP (sender-
  # constrained, set per client) instead, and this stays off.
  revoke_refresh_token = false

  ssl_required = "external" # `all` would break plain-http localhost development

  # The baseline, set explicitly so the posture does not rest on a default nobody read. The shape
  # is here and the production figures are the deployment's (variables.tf), as for hostnames.
  # Second factor: none is required by the platform. Passkeys below carry user verification, and a
  # deployment that wants OTP for everyone declares it in its own flow; the package asks for none.
  password_policy = var.password_policy

  security_defenses {
    # Temporary lockout, escalating: permanent lockout would let anyone who knows a username lock
    # that person out for good, which is a denial of service handed to a stranger.
    brute_force_detection {
      permanent_lockout                = false
      max_login_failures               = var.max_login_failures
      wait_increment_seconds           = 60
      quick_login_check_milli_seconds  = 1000
      minimum_quick_login_wait_seconds = 60
      max_failure_wait_seconds         = var.lockout_max_wait_seconds
      failure_reset_time_seconds       = 43200
    }
  }

  # Where Keycloak sends its mail from: organization invitations, and the link an outside
  # collaborator's new account is finished with (../members). A deployment's SMTP is its own, like its
  # hostnames; without one, inviting answers `members/refused`. Development points it at Mailpit.
  dynamic "smtp_server" {
    for_each = var.smtp == null ? [] : [var.smtp]
    content {
      host              = smtp_server.value.host
      port              = smtp_server.value.port
      from              = smtp_server.value.from
      from_display_name = smtp_server.value.from_display_name
      starttls          = smtp_server.value.starttls
      ssl               = smtp_server.value.ssl

      dynamic "auth" {
        for_each = smtp_server.value.username == null ? [] : [smtp_server.value]
        content {
          username = auth.value.username
          password = var.smtp_password
        }
      }
    }
  }

  # Passkeys beside the password, never instead of it. The username step offers the
  # passkeys a browser holds for this site as autofill (conditional mediation, the
  # default) and a "Sign in with Passkey" button; a passkey skips the password step.
  # The provider sends every field of the block, so the two Keycloak's passwordless
  # scenario requires are spelled out rather than reset to `not specified`. A person
  # adds one from the account console (Signing in → Passkeys), through the
  # `webauthn-register-passwordless` required action Keycloak enables in every realm.
  web_authn_passwordless_policy {
    passwordless_passkeys_enabled = true
    relying_party_entity_name     = "Kanzo"
    user_verification_requirement = "required"
    discoverable_credential       = "required" # what autofill lists: no username needed
  }
}

# Login events and admin events, kept for `events_retention_seconds`. The listener is Keycloak's
# own log, which a deployment ships wherever it ships its logs; the realm stores what the admin
# console shows and prunes it at the retention.
resource "keycloak_realm_events" "kanzo" {
  realm_id = keycloak_realm.kanzo.id

  events_enabled    = true
  events_expiration = var.events_retention_seconds
  events_listeners  = ["jboss-logging"]

  admin_events_enabled         = true
  admin_events_details_enabled = true
}
