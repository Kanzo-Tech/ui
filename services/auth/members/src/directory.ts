/**
 * One organization's people, as Keycloak keeps them, read and changed through {@link Admin}.
 *
 * **A role is a group.** An application's roles in an organization are the client roles mapped onto
 * the organization's groups (`services/auth/README.md`, *The contract*), so a person's role is the
 * set of roles mapped *directly* on the groups they are in, and changing it moves them between
 * groups. Group names are never read: the group that grants a role is the one whose direct mappings
 * for the application are exactly that role. Zero such groups, or more than one, is the
 * organization's arrangement and not this service's to guess at: `members/role`. What would reverse
 * it: Keycloak granting roles to an organization member directly, without a group.
 *
 * **An invitation's role waits on the organization.** Keycloak's invitation carries no group, so the
 * group the invitee will join is kept as the organization's attribute
 * `kanzo.invitation.<email>` until they accept, when the realm's listener
 * (`mappers/…/InvitedRoleListener.java`) puts them in it and spends the attribute.
 */
import { Problem } from "@kanzo-tech/shared";
import type { Admin } from "./keycloak.ts";

export const INVITATION_PREFIX = "kanzo.invitation.";

/** The attribute that holds the group an address was invited into; addresses compare without case. */
export const invitationAttribute = (email: string) => `${INVITATION_PREFIX}${email.toLowerCase()}`;

/** A person as a caller sees them: never Keycloak's whole representation. */
export interface Person {
  readonly id: string;
  readonly email?: string;
  readonly name?: string;
  readonly username?: string;
  readonly enabled: boolean;
}

export interface Member extends Person {
  /** The application's roles mapped directly on the groups this member is in; empty for none. */
  readonly roles: readonly string[];
}

export interface Invitation {
  readonly id: string;
  readonly email: string;
  readonly firstName?: string;
  readonly lastName?: string;
  /** The role the invitee joins with, or `null` when the invitation was sent without one. */
  readonly role: string | null;
  /** Epoch milliseconds. */
  readonly sentAt?: number;
  /** Epoch milliseconds. */
  readonly expiresAt?: number;
  /** Keycloak's: `PENDING` or `EXPIRED`. */
  readonly status: string;
}

interface UserRep {
  readonly id: string;
  readonly username?: string;
  readonly email?: string;
  readonly firstName?: string;
  readonly lastName?: string;
  readonly enabled?: boolean;
}

interface GroupRep {
  readonly id: string;
  readonly subGroups?: readonly GroupRep[];
}

interface InvitationRep {
  readonly id: string;
  readonly email: string;
  readonly firstName?: string;
  readonly lastName?: string;
  readonly sentDate?: number;
  readonly expiresAt?: number;
  readonly status: string;
}

interface OrganizationRep {
  readonly attributes?: Readonly<Record<string, readonly string[]>>;
  readonly [key: string]: unknown;
}

/** A group that maps at least one of the application's roles, and the ones it maps directly. */
interface RoleGroup {
  readonly id: string;
  readonly roles: readonly string[];
}

/** Keycloak pages at most this many on one call; reading everything is a loop of these. */
const PAGE = 100;

export function person(user: UserRep): Person {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
  return {
    id: user.id,
    ...(user.email ? { email: user.email } : {}),
    ...(name ? { name } : {}),
    ...(user.username ? { username: user.username } : {}),
    enabled: user.enabled ?? true,
  };
}

const e = encodeURIComponent;

/** Every page of a Keycloak listing that takes `first` and `max`. */
async function all<T>(admin: Admin, path: string): Promise<T[]> {
  const out: T[] = [];
  const join = path.includes("?") ? "&" : "?";
  for (let first = 0; ; first += PAGE) {
    const { json } = await admin.call<T[]>("GET", `${path}${join}first=${first}&max=${PAGE}`);
    out.push(...json);
    if (json.length < PAGE) return out;
  }
}

export interface Directory {
  members(query: { readonly search?: string; readonly first: number; readonly max: number }): Promise<{ members: Member[]; total: number }>;
  /** The member, or `members/unknown` when the id is not one of this organization's. */
  member(id: string): Promise<Member>;
  /** Who holds `role` here, through any group that maps it directly. */
  holders(role: string): Promise<Set<string>>;
  setRole(id: string, role: string): Promise<void>;
  remove(id: string): Promise<void>;
  invitations(): Promise<Invitation[]>;
  invite(invitation: { readonly email: string; readonly role: string; readonly firstName?: string; readonly lastName?: string }): Promise<Invitation>;
  /** Keycloak replaces the invitation with a new one, under a new id: the answer is that one. */
  resend(id: string): Promise<Invitation>;
  revoke(id: string): Promise<void>;
  /** A person of the realm by address — a member here or not — or `members/unknown`. */
  byEmail(email: string): Promise<Person & { readonly member: boolean }>;
  byIds(ids: readonly string[]): Promise<(Person & { readonly member: boolean })[]>;
  /** The person by address, or a new account with no organization and Keycloak's email to finish it. */
  ensure(email: string): Promise<{ readonly person: Person & { readonly member: boolean }; readonly created: boolean }>;
}

/**
 * `organization` is the organization's id, as the caller's token carries it (`organization[alias].id`);
 * `application` the client whose roles are the organization's roles.
 */
export function directory(admin: Admin, organization: string, application: string): Directory {
  const org = `/organizations/${e(organization)}`;

  async function roleGroups(): Promise<RoleGroup[]> {
    const tree = await all<GroupRep>(admin, `${org}/groups?briefRepresentation=true&populateHierarchy=true`);
    const flat: string[] = [];
    const walk = (groups: readonly GroupRep[]) => groups.forEach((g) => (flat.push(g.id), walk(g.subGroups ?? [])));
    walk(tree);
    const mapped = await Promise.all(
      flat.map(async (id) => {
        const { json } = await admin.call<{ clientMappings?: Record<string, { mappings?: readonly { name: string }[] }> }>(
          "GET",
          `${org}/groups/${e(id)}/role-mappings`,
        );
        return { id, roles: (json.clientMappings?.[application]?.mappings ?? []).map((r) => r.name).sort() };
      }),
    );
    return mapped.filter((g) => g.roles.length > 0);
  }

  /** The one group whose direct mappings are exactly `role`. */
  function grantor(groups: readonly RoleGroup[], role: string): RoleGroup {
    const exact = groups.filter((g) => g.roles.length === 1 && g.roles[0] === role);
    if (exact.length !== 1) {
      throw new Problem("members/role", `${exact.length} of the organization's groups map exactly ${role}`, { role });
    }
    return exact[0]!;
  }

  async function groupMembers(group: string): Promise<string[]> {
    return (await all<UserRep>(admin, `${org}/groups/${e(group)}/members?briefRepresentation=true`)).map((u) => u.id);
  }

  /** member id → the roles of the role groups they are in. */
  async function rolesOf(groups: readonly RoleGroup[]): Promise<Map<string, Set<string>>> {
    const roles = new Map<string, Set<string>>();
    await Promise.all(
      groups.map(async (g) => {
        for (const id of await groupMembers(g.id)) {
          const held = roles.get(id) ?? new Set();
          g.roles.forEach((r) => held.add(r));
          roles.set(id, held);
        }
      }),
    );
    return roles;
  }

  async function isMember(id: string): Promise<boolean> {
    try {
      await admin.call("GET", `${org}/members/${e(id)}`);
      return true;
    } catch (error) {
      if (error instanceof Problem && error.code === "members/unknown") return false;
      throw error;
    }
  }

  async function attributes(change: (attributes: Record<string, readonly string[]>) => void): Promise<void> {
    const { json } = await admin.call<OrganizationRep>("GET", org);
    const next = { ...(json.attributes ?? {}) };
    change(next);
    await admin.call("PUT", org, { ...json, attributes: next });
  }

  /** The newest invitation to an address, with the role it waits on. */
  async function latest(email: string): Promise<Invitation> {
    const [sent, groups, { json: rep }] = await Promise.all([
      all<InvitationRep>(admin, `${org}/invitations?email=${e(email)}`),
      roleGroups(),
      admin.call<OrganizationRep>("GET", org),
    ]);
    const newest = sent.sort((a, b) => (b.sentDate ?? 0) - (a.sentDate ?? 0))[0];
    if (!newest) throw new Problem("members/refused", `the invitation to ${email} was not recorded`);
    return invitation(newest, roleOf(groups, rep, email));
  }

  const self: Directory = {
    async members({ search, first, max }) {
      const query = new URLSearchParams({ briefRepresentation: "true", first: String(first), max: String(max) });
      if (search) query.set("search", search);
      const [{ json: users }, { json: total }, groups] = await Promise.all([
        admin.call<UserRep[]>("GET", `${org}/members?${query}`),
        admin.call<number>("GET", `${org}/members/count`),
        roleGroups(),
      ]);
      const roles = await rolesOf(groups);
      return { members: users.map((u) => ({ ...person(u), roles: [...(roles.get(u.id) ?? [])].sort() })), total };
    },

    async member(id) {
      const { json } = await admin.call<UserRep>("GET", `${org}/members/${e(id)}`);
      const groups = await roleGroups();
      const roles = await rolesOf(groups);
      return { ...person(json), roles: [...(roles.get(id) ?? [])].sort() };
    },

    async holders(role) {
      const groups = (await roleGroups()).filter((g) => g.roles.includes(role));
      const ids = new Set<string>();
      for (const g of groups) for (const id of await groupMembers(g.id)) ids.add(id);
      return ids;
    },

    async setRole(id, role) {
      await admin.call("GET", `${org}/members/${e(id)}`);
      const groups = await roleGroups();
      const target = grantor(groups, role);
      // Joined before the others are left: a failure between the two leaves the person with more
      // than they had for a moment, never with nothing — and never locks the last manager out.
      await admin.call("PUT", `${org}/groups/${e(target.id)}/members/${e(id)}`);
      const memberships = new Set(
        (await all<GroupRep>(admin, `${org}/members/${e(id)}/groups?briefRepresentation=true`)).map((g) => g.id),
      );
      for (const g of groups) {
        if (g.id !== target.id && memberships.has(g.id)) await admin.call("DELETE", `${org}/groups/${e(g.id)}/members/${e(id)}`);
      }
    },

    async remove(id) {
      // Keycloak deletes the account of a MANAGED member when it leaves — one whose account the
      // invitation's registration or the organization's identity provider created. Leaving an
      // organization is not deleting a person, who may be an outside collaborator elsewhere, and a
      // deletion cannot be undone: the membership is made UNMANAGED first, which keeps the account.
      // What would reverse it: a deployment that wants an organization's accounts gone with it.
      const { json } = await admin.call<{ membershipType?: string }>("GET", `${org}/members/${e(id)}`);
      if (json.membershipType === "MANAGED") await admin.call("PUT", `${org}/members/${e(id)}/membership-type`, "UNMANAGED");
      await admin.call("DELETE", `${org}/members/${e(id)}`);
    },

    async invitations() {
      const [list, groups, { json: rep }] = await Promise.all([
        all<InvitationRep>(admin, `${org}/invitations`),
        roleGroups(),
        admin.call<OrganizationRep>("GET", org),
      ]);
      return list.map((i) => invitation(i, roleOf(groups, rep, i.email)));
    },

    async invite({ email, role, firstName, lastName }) {
      const { json: existing } = await admin.call<UserRep[]>(
        "GET",
        `${org}/members?search=${e(email)}&exact=true&briefRepresentation=true`,
      );
      if (existing.some((u) => u.email?.toLowerCase() === email.toLowerCase())) {
        throw new Problem("members/already", `${email} is already a member`);
      }
      const target = grantor(await roleGroups(), role);
      await attributes((a) => void (a[invitationAttribute(email)] = [target.id]));
      const form = new URLSearchParams({ email });
      if (firstName) form.set("firstName", firstName);
      if (lastName) form.set("lastName", lastName);
      try {
        await admin.call("POST", `${org}/members/invite-user`, form);
      } catch (error) {
        await attributes((a) => void delete a[invitationAttribute(email)]);
        throw error;
      }
      return latest(email);
    },

    async resend(id) {
      const { json } = await admin.call<InvitationRep>("GET", `${org}/invitations/${e(id)}`);
      await admin.call("POST", `${org}/invitations/${e(id)}/resend`);
      return latest(json.email);
    },

    async revoke(id) {
      const { json } = await admin.call<InvitationRep>("GET", `${org}/invitations/${e(id)}`);
      await admin.call("DELETE", `${org}/invitations/${e(id)}`);
      await attributes((a) => void delete a[invitationAttribute(json.email)]);
    },

    async byEmail(email) {
      const { json } = await admin.call<UserRep[]>("GET", `/users?email=${e(email)}&exact=true&briefRepresentation=true`);
      const user = json.find((u) => u.email?.toLowerCase() === email.toLowerCase());
      if (!user) throw new Problem("members/unknown", "no account has that address");
      return { ...person(user), member: await isMember(user.id) };
    },

    async byIds(ids) {
      const found = await Promise.all(
        ids.map(async (id) => {
          try {
            const { json } = await admin.call<UserRep>("GET", `/users/${e(id)}`);
            return { ...person(json), member: await isMember(json.id) };
          } catch (error) {
            if (error instanceof Problem && error.code === "members/unknown") return undefined;
            throw error;
          }
        }),
      );
      return found.filter((p) => p !== undefined);
    },

    async ensure(email) {
      try {
        return { person: await self.byEmail(email), created: false };
      } catch (error) {
        if (!(error instanceof Problem && error.code === "members/unknown")) throw error;
      }
      const actions = ["VERIFY_EMAIL", "UPDATE_PASSWORD"];
      const { location } = await admin.call("POST", "/users", { username: email, email, enabled: true, requiredActions: actions });
      const id = location?.split("/").pop();
      if (!id) throw new Problem("members/refused", "the realm created the account and did not say where");
      try {
        await admin.call("PUT", `/users/${e(id)}/execute-actions-email`, actions);
      } catch (error) {
        // An account nobody can finish is worse than none: the next attempt starts clean.
        await admin.call("DELETE", `/users/${e(id)}`);
        throw error;
      }
      return { person: { ...person({ id, email, username: email, enabled: true }), member: false }, created: true };
    },
  };
  return self;
}

/** The role an address was invited with: the one role its pending group maps, or `null`. */
function roleOf(groups: readonly RoleGroup[], rep: OrganizationRep, email: string): string | null {
  const group = rep.attributes?.[invitationAttribute(email)]?.[0];
  const found = groups.find((g) => g.id === group);
  return found && found.roles.length === 1 ? found.roles[0]! : null;
}

function invitation(i: InvitationRep, role: string | null): Invitation {
  return {
    id: i.id,
    email: i.email,
    ...(i.firstName ? { firstName: i.firstName } : {}),
    ...(i.lastName ? { lastName: i.lastName } : {}),
    role,
    // Keycloak counts seconds; the caller gets epoch milliseconds, as `Session.expiresAt` is.
    ...(i.sentDate !== undefined ? { sentAt: i.sentDate * 1000 } : {}),
    ...(i.expiresAt !== undefined ? { expiresAt: i.expiresAt * 1000 } : {}),
    status: i.status,
  };
}
