import { describe, expect, it, vi } from "vitest";
import { admin } from "./keycloak.ts";

const CONFIG = { url: "http://keycloak:8080/", realm: "kanzo", clientId: "kanzo-members", clientSecret: "s" };

function realm(answer: (url: string, init: RequestInit) => Response) {
  return vi.fn<typeof globalThis.fetch>(async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith("/protocol/openid-connect/token")) return Response.json({ access_token: "t-1", expires_in: 300 });
    return answer(url, init);
  });
}

describe("admin", () => {
  it("asks with the service's own token, fetched once and kept", async () => {
    const send = realm(() => Response.json([{ id: "u-1" }]));
    const kc = admin(CONFIG, send);
    expect((await kc.call("GET", "/organizations/o/members")).json).toEqual([{ id: "u-1" }]);
    await kc.call("GET", "/organizations/o/members");
    const tokens = send.mock.calls.filter(([url]) => String(url).endsWith("/token"));
    expect(tokens).toHaveLength(1);
    expect(String((tokens[0]![1]!.body as URLSearchParams).get("grant_type"))).toBe("client_credentials");
    const [url, init] = send.mock.calls[1]!;
    expect(String(url)).toBe("http://keycloak:8080/admin/realms/kanzo/organizations/o/members");
    expect((init!.headers as Record<string, string>)["authorization"]).toBe("Bearer t-1");
  });

  it("reads the realm's refusals into the registry's codes, without its message", async () => {
    const status = { value: 404 };
    const kc = admin(CONFIG, realm(() => new Response('{"errorMessage":"User ana@acme.test not found"}', { status: status.value })));
    await expect(kc.call("GET", "/users/x")).rejects.toMatchObject({ code: "members/unknown", message: expect.not.stringContaining("ana@") });
    status.value = 409;
    await expect(kc.call("POST", "/users", { email: "a@b.test" })).rejects.toMatchObject({ code: "members/already" });
    status.value = 500;
    await expect(kc.call("POST", "/organizations/o/members/invite-user", new URLSearchParams({ email: "a@b.test" }))).rejects.toMatchObject({
      code: "members/refused",
      data: { status: 500 },
    });
  });

  it("sends a form as a form, JSON as JSON, and hands back where a creation lives", async () => {
    const send = realm(() => new Response(null, { status: 201, headers: { location: "http://keycloak:8080/admin/realms/kanzo/users/u-9" } }));
    const kc = admin(CONFIG, send);
    expect(await kc.call("POST", "/users", { email: "a@b.test" })).toEqual({ json: undefined, location: "http://keycloak:8080/admin/realms/kanzo/users/u-9" });
    expect((send.mock.calls[1]![1]!.headers as Record<string, string>)["content-type"]).toBe("application/json");
    await kc.call("POST", "/x", new URLSearchParams({ email: "a@b.test" }));
    expect(send.mock.calls[2]![1]!.body).toBeInstanceOf(URLSearchParams);
  });

  it("says the realm is unreachable when the connection never opens", async () => {
    const kc = admin(CONFIG, vi.fn<typeof globalThis.fetch>(async () => Promise.reject(new TypeError("fetch failed"))));
    await expect(kc.call("GET", "/users")).rejects.toMatchObject({ code: "idp/unreachable" });
  });
});
