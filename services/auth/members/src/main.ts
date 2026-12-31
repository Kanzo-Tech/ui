/**
 * The members service: an organization's members, their roles and its invitations, under
 * `/v1/organizations/{alias}` (`routes.ts`). Its caller is the application's web, forwarding the
 * browser's request with the person's access token as its bearer (`@kanzo-tech/auth/next`'s
 * forwarder, `apis`); the token is verified against the realm's keys and must have been issued to
 * the application (`MEMBERS_APPLICATION`). Keycloak is asked with the service's own credential
 * (`kanzo-members`, `realm/members.tf`), which is the one realm credential with `manage-users`
 * and lives here alone (keasy #239): no application holds one.
 */
import { createServer } from "node:http";
import { sessionReader } from "@kanzo-tech/auth/server";
import { Problem } from "@kanzo-tech/shared";
import { directory } from "./directory.ts";
import { admin } from "./keycloak.ts";
import { route } from "./routes.ts";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const application = required("MEMBERS_APPLICATION");
const read = sessionReader({
  issuer: required("AUTH_ISSUER"),
  clientId: application,
  ...(process.env.AUTH_JWKS ? { jwks: process.env.AUTH_JWKS } : {}),
});
const realm = admin({
  url: required("KC_URL"),
  realm: process.env.KC_REALM?.trim() || "kanzo",
  clientId: "kanzo-members",
  clientSecret: required("MEMBERS_CLIENT_SECRET"),
});
const manager = required("MEMBERS_MANAGER_ROLE");
const port = Number(process.env.PORT ?? 8091);

/** A request body is a few fields; anything larger is not one this service reads. */
const MAX_BODY = 16 * 1024;

createServer(async (request, response) => {
  const reply = (status: number, body?: unknown, type = "application/json") => {
    response.writeHead(status, body === undefined ? { "cache-control": "no-store" } : { "content-type": type, "cache-control": "no-store" });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const problem = (p: Problem) => reply(p.status ?? 500, p.toJSON(), "application/problem+json");
  const url = new URL(request.url ?? "/", "http://members");
  if (request.method === "GET" && url.pathname === "/health") return reply(200, { status: "UP" });
  try {
    // The forwarder sends the token as its bearer; the reader takes it where the edge puts it.
    const bearer = /^Bearer (.+)$/i.exec(request.headers.authorization ?? "")?.[1];
    const session = await read(new Headers(bearer ? { "x-forwarded-access-token": bearer } : {}));
    if (session === null) return problem(new Problem("session/absent", "no bearer token"));
    const answer = await route({ manager, directory: (organization) => directory(realm, organization, application) }, session, {
      method: request.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      body: async () => {
        let text = "";
        for await (const chunk of request) {
          text += chunk;
          if (text.length > MAX_BODY) throw new Problem("members/body", "the body is too large");
        }
        try {
          return JSON.parse(text);
        } catch {
          throw new Problem("members/body", "the body is not JSON");
        }
      },
    });
    reply(answer.status, answer.body);
  } catch (error) {
    if (error instanceof Problem) return problem(error);
    console.error(error);
    problem(new Problem("members/refused", "the change could not be made", {}, { status: 500 }));
  }
}).listen(port, () => console.log(`members: ${application}'s organizations, managed by ${manager}, on :${port}`));
