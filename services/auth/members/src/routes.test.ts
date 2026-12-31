import { describe, expect, it, vi } from "vitest";
import type { Directory } from "./directory.ts";
import { route, type Call, type Caller } from "./routes.ts";

/**
 * Who may call what, without a Keycloak: the directory is a stub that records what it was asked.
 * What the directory does against the realm is `scripts/verify-members.sh`'s, on live tokens.
 */

const OWNER: Caller = { user: { id: "u-ana" }, organizations: [{ alias: "acme", id: "org-acme", roles: ["owner", "member"] }] };
const MEMBER: Caller = { user: { id: "u-bruno" }, organizations: [{ alias: "acme", id: "org-acme", roles: ["member"] }] };

function stub(holders: string[] = ["u-ana", "u-eva"]) {
  const dir = {
    members: vi.fn(async () => ({ members: [], total: 0 })),
    member: vi.fn(),
    holders: vi.fn(async () => new Set(holders)),
    setRole: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    invitations: vi.fn(async () => []),
    invite: vi.fn(async (i: { email: string; role: string }) => ({ id: "inv-1", email: i.email, role: i.role, status: "PENDING" })),
    resend: vi.fn(),
    revoke: vi.fn(async () => {}),
    byEmail: vi.fn(async () => ({ id: "u-out", enabled: true, member: false })),
    byIds: vi.fn(async () => []),
    ensure: vi.fn(async () => ({ person: { id: "u-out", enabled: true, member: false }, created: true })),
  } satisfies Directory;
  const directory = vi.fn((_organization: string) => dir as Directory);
  return { dir, routes: { manager: "owner", directory } };
}

function call(method: string, path: string, body?: unknown, query = ""): Call {
  return { method, path: `/v1/organizations/acme${path}`, query: new URLSearchParams(query), body: async () => body };
}

describe("route", () => {
  it("lets any member read the members, through the organization's id from the token", async () => {
    const { routes, dir } = stub();
    expect(await route(routes, MEMBER, call("GET", "/members", undefined, "search=ana&max=500"))).toEqual({ status: 200, body: { members: [], total: 0 } });
    expect(routes.directory).toHaveBeenCalledWith("org-acme");
    expect(dir.members).toHaveBeenCalledWith({ search: "ana", first: 0, max: 100 });
  });

  it("refuses an organization the token does not name, before the realm is asked", async () => {
    const { routes } = stub();
    const elsewhere = { method: "GET", path: "/v1/organizations/globex/members", query: new URLSearchParams(), body: async () => undefined };
    await expect(route(routes, OWNER, elsewhere)).rejects.toMatchObject({ code: "organization/denied" });
    expect(routes.directory).not.toHaveBeenCalled();
  });

  it.each([
    ["PUT", "/members/u-eva/role", { role: "member" }],
    ["DELETE", "/members/u-eva", undefined],
    ["GET", "/invitations", undefined],
    ["POST", "/invitations", { email: "new@acme.test", role: "member" }],
    ["POST", "/invitations/inv-1/resend", undefined],
    ["DELETE", "/invitations/inv-1", undefined],
  ])("keeps %s %s to a manager", async (method, path, body) => {
    const { routes, dir } = stub();
    await expect(route(routes, MEMBER, call(method, path, body))).rejects.toMatchObject({ code: "members/forbidden" });
    expect(dir.setRole).not.toHaveBeenCalled();
    expect(dir.remove).not.toHaveBeenCalled();
    expect(dir.invite).not.toHaveBeenCalled();
  });

  it("lets a manager change a role and invite", async () => {
    const { routes, dir } = stub();
    expect(await route(routes, OWNER, call("PUT", "/members/u-eva/role", { role: "member" }))).toEqual({ status: 204 });
    expect(dir.setRole).toHaveBeenCalledWith("u-eva", "member");
    const sent = await route(routes, OWNER, call("POST", "/invitations", { email: " new@acme.test ", role: "owner", firstName: "" }));
    expect(sent).toMatchObject({ status: 201, body: { email: "new@acme.test", role: "owner" } });
    expect(dir.invite).toHaveBeenCalledWith({ email: "new@acme.test", role: "owner" });
  });

  it("lets anyone leave, and nobody remove the last manager — themselves included", async () => {
    const { routes, dir } = stub(["u-ana"]);
    expect(await route(routes, MEMBER, call("DELETE", "/members/u-bruno"))).toEqual({ status: 204 });
    expect(dir.remove).toHaveBeenCalledWith("u-bruno");
    await expect(route(routes, OWNER, call("DELETE", "/members/u-ana"))).rejects.toMatchObject({ code: "members/last-manager" });
    await expect(route(routes, OWNER, call("PUT", "/members/u-ana/role", { role: "member" }))).rejects.toMatchObject({ code: "members/last-manager" });
    expect(await route(routes, OWNER, call("PUT", "/members/u-ana/role", { role: "owner" }))).toEqual({ status: 204 });
  });

  it("lets a manager step down while another remains", async () => {
    const { routes, dir } = stub(["u-ana", "u-eva"]);
    expect(await route(routes, OWNER, call("PUT", "/members/u-ana/role", { role: "member" }))).toEqual({ status: 204 });
    expect(dir.setRole).toHaveBeenCalledWith("u-ana", "member");
  });

  it("finds a person by address or ids, and creates an outsider's account, for any member", async () => {
    const { routes, dir } = stub();
    expect(await route(routes, MEMBER, call("GET", "/people", undefined, "email=out@else.test"))).toMatchObject({ status: 200, body: { id: "u-out" } });
    expect(await route(routes, MEMBER, call("GET", "/people", undefined, "id=a&id=b"))).toEqual({ status: 200, body: { people: [] } });
    expect(dir.byIds).toHaveBeenCalledWith(["a", "b"]);
    expect(await route(routes, MEMBER, call("POST", "/people", { email: "out@else.test" }))).toMatchObject({ status: 201, body: { id: "u-out" } });
  });

  it.each([
    ["POST", "/people", { email: "not an address" }],
    ["POST", "/people", ["out@else.test"]],
    ["PUT", "/members/u-eva/role", { role: 3 }],
    ["POST", "/invitations", { email: "new@acme.test" }],
  ])("refuses a body %s %s does not read", async (method, path, body) => {
    const { routes } = stub();
    await expect(route(routes, OWNER, call(method, path, body))).rejects.toMatchObject({ code: "members/body" });
  });

  it("answers 404 for a route it does not have", async () => {
    const { routes } = stub();
    expect(await route(routes, OWNER, call("GET", "/groups"))).toEqual({ status: 404 });
    expect(await route(routes, OWNER, call("PATCH", "/members/u-eva"))).toEqual({ status: 404 });
    expect(await route(routes, OWNER, call("GET", "/members/u-eva/role/extra"))).toEqual({ status: 404 });
  });
});
