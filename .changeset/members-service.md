---
"@kanzo-tech/auth": minor
"@kanzo-tech/shared": minor
---

**An organization's members, managed from the application** (`services/auth/members`). A new
platform service, `auth-members`, lists an organization's members and their roles, changes a role,
removes a member, sends, resends and revokes invitations with the role the invitee joins with, and
turns an address into a person's id, creating an outside collaborator's account when there is none.
The application's web calls it through its forwarder at `/v1/organizations/{alias}`; only the
holder of the manager role changes anything, and the last one cannot leave. Its routes and answers
are in its README.

What a deployment that includes `services/auth/compose.yaml` must now set: `KC_MEMBERS_SECRET`
(the new `kanzo-members` client's secret), `MEMBERS_APPLICATION` and `MEMBERS_MANAGER_ROLE`, and
`KC_SMTP` for Keycloak to send invitations at all. Compose refuses to start without the first three.

**A mount can let a person who is not a member through** (`kanzoAuth({ apis })`). `members: false`
on a mount forwards an authenticated person whose token does not name the request's organization,
for the API to decide, where the forwarder used to answer `organization/denied`: a graph shared
read-only with someone outside the organization. The token is verified the same either way.

The problem registry gains the `members/*` codes the service answers with.
