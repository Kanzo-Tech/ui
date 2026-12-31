# Members

An organization's members, their roles and its invitations, in front of Keycloak's admin API. It
holds the one realm credential that manages users (`kanzo-members`, [`../realm/members.tf`](../realm/members.tf)),
so no application does (keasy #239), and it checks the caller's own token before using it.

The application's web calls it through its forwarder, with the person's access token as the bearer:

```ts
// lib/auth.ts
kanzoAuth(() => ({ …, apis: { "/api/organization": { target: (org) => org && `${MEMBERS_URL}/v1/organizations/${org}` } } }))
```

## Routes

Under `/v1/organizations/{alias}`. The token must name the organization, and carry its id
(`organization[alias].id`). Failures are RFC 9457 problems with the registry's codes
(`packages/shared/problems.bnf`, `members/*`).

| Route | Who | Answer |
|---|---|---|
| `GET /members?search&first&max` | any member | `{ members: [{ id, email, name, username, enabled, roles }], total }` |
| `GET /members/{id}` | any member | one member |
| `PUT /members/{id}/role` `{ role }` | manager | 204 |
| `DELETE /members/{id}` | manager, or the member themselves (leaving) | 204 |
| `GET /invitations` | manager | `{ invitations: [{ id, email, firstName, lastName, role, sentAt, expiresAt, status }] }` |
| `POST /invitations` `{ email, role, firstName?, lastName? }` | manager | 201, the invitation |
| `POST /invitations/{id}/resend` | manager | 200, the invitation — Keycloak replaces it, under a new id |
| `DELETE /invitations/{id}` | manager | 204 |
| `GET /people?email=` | any member | `{ id, email, name, username, enabled, member }`, or 404 `members/unknown` |
| `GET /people?id=…&id=…` | any member | `{ people: [...] }`, unknown ids left out |
| `POST /people` `{ email }` | any member | 200 found, or 201 a new account in no organization, emailed Keycloak's link to finish it |

`id` is the person's `sub`. Times are epoch milliseconds.

- **A role is a group.** `roles` are the application's roles mapped directly on the organization's
  groups the member is in. Setting a role puts the member in the one group whose direct mappings
  are exactly that role, and takes them out of the other groups that map one of the application's
  roles; zero or several such groups is `members/role`. Group names are never read.
- **The last manager stays.** Demoting or removing the only holder of `MEMBERS_MANAGER_ROLE` is
  `members/last-manager`, whoever asks.
- **An invitation carries its role.** Keycloak's does not, so the group waits as the organization's
  attribute `kanzo.invitation.<email>` and the realm's listener
  ([`InvitedRoleListener`](../mappers/src/main/java/tech/kanzo/keycloak/InvitedRoleListener.java))
  puts the person in it when they accept, in the same transaction: their first token has the role.
- **Leaving keeps the account.** Keycloak deletes a *managed* member's account when it leaves; the
  service makes the membership unmanaged first.
- **Finding a person by address** tells any member of any organization whether that address has an
  account. That is the price of turning an address into an id for sharing a graph with an outsider;
  which member may share is the application's decision, since a graph's roles are the application's.

## Running it

`../compose.yaml` runs it as `auth-members`, on the project's default network beside Keycloak, and
needs:

| Variable | |
|---|---|
| `KC_MEMBERS_SECRET` | the `kanzo-members` client's secret; the realm is applied with it too |
| `MEMBERS_APPLICATION` | the client whose tokens it accepts and whose roles it manages |
| `MEMBERS_MANAGER_ROLE` | that application's role that may change the members (keasy's `owner`) |
| `KC_SMTP` | Keycloak's mail, for invitations and account links (`realm/variables.tf`); without it inviting answers `members/refused` |

Development (`../compose.dev.yaml`) publishes it on `:8091`, manages the conformance client's roles
with `high`, and sends Keycloak's mail to Mailpit on `:8025`. `../scripts/verify-members.sh` checks
it on live tokens, invitation accepted included.
