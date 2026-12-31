/**
 * The members service's routes, under `/v1/organizations/{alias}`, and who may call each.
 *
 * The caller's token is the authority, and it is checked here before Keycloak is asked anything
 * (keasy #239, *Owner checked*): the token must name the organization in the path, and the routes
 * that change who belongs, or with what role, need the deployment's manager role there
 * (`MEMBERS_MANAGER_ROLE`, keasy's `owner`). Reading the members, and finding a person by address,
 * is any member's: an organization's Settings shows its Members page to everyone in it, read-only
 * to a Member (keasy #223, scenario 5), and sharing a graph with someone outside needs their id
 * (keasy #238). Which member may share a graph is the application's decision, not this service's,
 * since the graph's roles live in the application.
 *
 * Finding a person by address answers whether that address has an account in the realm to any
 * member of any organization. That is what turning an address into an id costs; what would reverse
 * it is deciding that the realm's people are not to be found by address, and then only a manager
 * may look.
 *
 * The last manager stays: demoting or removing the only holder of the manager role is refused
 * (`members/last-manager`), whoever asks, so an organization is never left with nobody to manage it.
 */
import { Problem } from "@kanzo-tech/shared";
import type { Directory } from "./directory.ts";

/** What a route reads of the caller's session (`@kanzo-tech/auth/server`'s `Session`). */
export interface Caller {
  readonly user: { readonly id: string };
  readonly organizations: readonly { readonly alias: string; readonly id?: string; readonly roles: readonly string[] }[];
}

export interface Call {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: () => Promise<unknown>;
}

export interface Answer {
  readonly status: number;
  readonly body?: unknown;
}

export interface Routes {
  /** The application's role that may change the members (keasy's `owner`). */
  readonly manager: string;
  /** The organization's directory, by the organization's id. */
  readonly directory: (organization: string) => Directory;
}

const MAX_PAGE = 100;
const MAX_IDS = 100;
/** RFC 5321's limit on a path, and enough to reject what is not an address without judging it. */
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

function body(message: string): Problem {
  return new Problem("members/body", message);
}

function email(value: unknown): string {
  if (typeof value !== "string" || !EMAIL.test(value.trim())) throw body("email must be an address");
  return value.trim();
}

function role(value: unknown): string {
  if (typeof value !== "string" || value === "") throw body("role must be one of the application's roles");
  return value;
}

function optional(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw body(`${name} must be a string`);
  return value.trim() || undefined;
}

function count(value: string | null, fallback: number, ceiling: number): number {
  if (value === null) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw body("first and max are whole numbers");
  return Math.min(n, ceiling);
}

async function object(call: Call): Promise<Record<string, unknown>> {
  const value = await call.body();
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw body("the body is a JSON object");
  return value as Record<string, unknown>;
}

export async function route(routes: Routes, session: Caller, call: Call): Promise<Answer> {
  const match = /^\/v1\/organizations\/([^/]+)(\/.*)?$/.exec(call.path);
  if (!match) return { status: 404 };
  const alias = decodeURIComponent(match[1]!);
  const rest = (match[2] ?? "").split("/").filter(Boolean).map(decodeURIComponent);

  const membership = session.organizations.find((o) => o.alias === alias);
  if (!membership) throw new Problem("organization/denied", `the token names no membership of ${alias}`);
  // The realm's organization mapper adds the id (`addOrganizationId`, realm/token-claims.tf), and an
  // alias can be renamed: the id is what Keycloak's admin API is addressed by.
  if (!membership.id) throw new Problem("members/refused", `the token carries no id for ${alias}`);
  const manager = membership.roles.includes(routes.manager);
  const managers = () => {
    if (!manager) throw new Problem("members/forbidden", `changing ${alias}'s members needs ${routes.manager}`);
  };
  const dir = routes.directory(membership.id);

  /** Refuses a change that would leave nobody holding the manager role. */
  const keepsAManager = async (id: string, next: string | null) => {
    if (next === routes.manager) return;
    const holders = await dir.holders(routes.manager);
    if (holders.has(id) && holders.size === 1) {
      throw new Problem("members/last-manager", `${alias} needs another ${routes.manager} first`);
    }
  };

  const [resource, id, verb, ...extra] = rest;
  if (extra.length > 0) return { status: 404 };

  switch (`${call.method} ${resource ?? ""}${id === undefined ? "" : "/:id"}${verb === undefined ? "" : `/${verb}`}`) {
    case "GET members": {
      const search = call.query.get("search") ?? undefined;
      const first = count(call.query.get("first"), 0, Number.MAX_SAFE_INTEGER);
      const max = count(call.query.get("max"), MAX_PAGE, MAX_PAGE);
      return { status: 200, body: await dir.members({ ...(search ? { search } : {}), first, max }) };
    }
    case "GET members/:id":
      return { status: 200, body: await dir.member(id!) };
    case "PUT members/:id/role": {
      managers();
      const next = role((await object(call))["role"]);
      await keepsAManager(id!, next);
      await dir.setRole(id!, next);
      return { status: 204 };
    }
    case "DELETE members/:id": {
      // Leaving is anyone's; removing somebody else is a manager's.
      if (id !== session.user.id) managers();
      await keepsAManager(id!, null);
      await dir.remove(id!);
      return { status: 204 };
    }
    case "GET invitations":
      managers();
      return { status: 200, body: { invitations: await dir.invitations() } };
    case "POST invitations": {
      managers();
      const b = await object(call);
      const firstName = optional(b["firstName"], "firstName");
      const lastName = optional(b["lastName"], "lastName");
      const sent = await dir.invite({
        email: email(b["email"]),
        role: role(b["role"]),
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
      });
      return { status: 201, body: sent };
    }
    case "POST invitations/:id/resend":
      managers();
      return { status: 200, body: await dir.resend(id!) };
    case "DELETE invitations/:id":
      managers();
      await dir.revoke(id!);
      return { status: 204 };
    case "GET people": {
      const ids = call.query.getAll("id");
      if (ids.length > 0) {
        if (ids.length > MAX_IDS) throw body(`at most ${MAX_IDS} ids`);
        return { status: 200, body: { people: await dir.byIds(ids) } };
      }
      return { status: 200, body: await dir.byEmail(email(call.query.get("email"))) };
    }
    case "POST people": {
      const { person, created } = await dir.ensure(email((await object(call))["email"]));
      return { status: created ? 201 : 200, body: person };
    }
    default:
      return { status: 404 };
  }
}
