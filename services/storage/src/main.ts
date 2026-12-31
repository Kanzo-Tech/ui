/**
 * The storage service. Its caller is an application's server, after its own permission check,
 * forwarding the person's access token as the edge forwarded it to that server
 * (`x-forwarded-access-token`); the token is verified against the realm's keys by
 * `@kanzo-tech/auth/server` and must name a member of the workspace the ask is for. The service is
 * reached only on its own network, which the application's server alone joins (`compose.yaml`).
 *
 * - `POST /v1/credentials` `{ organization, location, access, credential }` →
 *   `{ "storage-credentials": [...] }`, Iceberg REST's `LoadCredentialsResponse`.
 * - `POST /v1/validate` `{ organization, credential }` → 204 when the deployment can act as the
 *   workspace's credential: Unity Catalog's *Validate*.
 * - `GET /v1/identity` → what a workspace's cloud is told to trust (`Identity`).
 *
 * `credential` is the workspace's storage credential, which the application keeps per workspace
 * with its external locations (`vend.ts`): nothing about a workspace is configured here.
 */
import { createServer, type IncomingMessage } from "node:http";
import { sessionReader } from "@kanzo-tech/auth/server";
import { Problem } from "@kanzo-tech/shared";
import { member } from "./caller.ts";
import { cloudOf, type Credential, identity, validate, vend } from "./vend.ts";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const read = sessionReader({
  issuer: required("AUTH_ISSUER"),
  clientId: required("AUTH_CLIENT_ID"),
  ...(process.env.AUTH_JWKS ? { jwks: process.env.AUTH_JWKS } : {}),
});
const port = Number(process.env.PORT ?? 8090);

/** What a role session may be named: `[\w+=,.@-]`, at most 64 characters (STS). */
const sessionName = (id: string) => `kanzo-${id}`.replace(/[^\w+=,.@-]/g, "_").slice(0, 64);

async function json(request: IncomingMessage): Promise<Record<string, unknown>> {
  let body = "";
  for await (const chunk of request) body += chunk;
  try {
    const value: unknown = JSON.parse(body);
    if (value !== null && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {}
  throw new Problem("storage/credential", "the body is a JSON object");
}

/** The workspace's credential, checked to name exactly one cloud and that cloud's fields. */
function credentialOf(body: Record<string, unknown>): Credential {
  cloudOf(body.credential);
  return body.credential as Credential;
}

createServer(async (request, response) => {
  const reply = (status: number, body?: unknown, type = "application/json") => {
    response.writeHead(status, body === undefined ? {} : { "content-type": type });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const problem = (p: Problem) => reply(p.status ?? 500, p.toJSON(), "application/problem+json");
  const route = `${request.method} ${request.url}`;
  if (route === "GET /health") return reply(200, { status: "UP" });
  if (!["POST /v1/credentials", "POST /v1/validate", "GET /v1/identity"].includes(route)) return reply(404, { error: "not found" });
  try {
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) if (typeof value === "string") headers.set(name, value);
    const session = await read(headers);
    if (session === null) return problem(new Problem("session/absent", "no access token was forwarded"));
    if (route === "GET /v1/identity") return reply(200, await identity());
    const body = await json(request);
    if (typeof body.organization !== "string") throw new Problem("organization/denied", "the body names the workspace's organization");
    member(session, body.organization);
    const credential = credentialOf(body);
    const name = sessionName(session.user.id);
    if (route === "POST /v1/validate") {
      await validate(credential, name);
      return reply(204);
    }
    const { location, access } = body;
    if (typeof location !== "string" || (access !== "read" && access !== "write")) {
      return problem(new Problem("storage/path", "the body is { organization, location, access: read | write, credential }", { path: String(location) }));
    }
    reply(200, { "storage-credentials": [await vend(credential, location, access, name)] });
  } catch (error) {
    problem(error instanceof Problem ? error : new Problem("storage/refused", String(error), {}, { cause: error }));
  }
}).listen(port, () => console.log(`storage on :${port}`));
